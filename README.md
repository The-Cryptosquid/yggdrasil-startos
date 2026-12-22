<p align="center">
  <img src="icon.svg" alt="Yggdrasil Logo" width="21%">
</p>

# Yggdrasil on StartOS

> Everything not listed in this document should behave the same as upstream Yggdrasil.
> If a feature, setting, or behavior is not mentioned here, the upstream
> documentation is accurate and fully applicable — see the Documentation section of
> `instructions.md` for links.

This package runs a [Yggdrasil](https://github.com/yggdrasil-network/yggdrasil-go) node on StartOS and is also a StartOS **URL plugin**: it adds an **Add Yggdrasil Address** button to the interface page of every service on the server, and forwards each address the user adds to that service through a firewall that admits only what the user chose.

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

Upstream publishes no container image, so the package builds one: `Dockerfile` compiles `yggdrasil` and `yggdrasilctl` from the upstream release tag (the commit is checked), the way upstream's own `contrib/docker/Dockerfile.multiarch` does, on Alpine with `nftables`, `iproute2`, `socat` and `jq` added. Built for `x86_64` and `aarch64`.

The manifest sets `virtualNetworking`, which gives the service container `/dev/net/tun`; Yggdrasil creates its interface `ygg0` there. Every process runs as root inside the service's own container, which is what configuring that container's network needs.

| Subcontainer               | Kind                                    | Runs                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `firewall`                 | oneshot, first                          | `ygg-firewall`: loads `docker/firewall.nft`, which drops everything arriving on `ygg0` except what the `allow` chain accepts, and never forwards mesh traffic anywhere. In Tor mode (`ygg-firewall tor <os-ip>`) it also fills the `egress` chain: outbound traffic may go only to `lo`, `ygg0`, the server's bridge IP (Tor's proxy), the container's directly attached subnets (other services) and link-local; everything else is rejected |
| `yggdrasil`                | daemon, after `firewall`                | `yggdrasil -useconffile /run/yggdrasil.conf`: the daemon writes the parsed config into its subcontainer with outbound peers resolved for the selected Network Privacy mode (see below)                                                                                                                                                                                                                                                        |
| `service-addresses`        | oneshot, after `yggdrasil`              | `ygg-exports '<json>'`: in one nftables transaction, fills the `trusted` set and the `allow` chain (one rule per service address and port, limited to `@trusted` unless the address is open to anyone); puts each service address on `lo`; removes service addresses no longer in use                                                                                                                                                         |
| `forward-<address>-<port>` | one daemon per service address and port | `socat` listening on `[address]:port`, connecting to the service's address on the StartOS bridge                                                                                                                                                                                                                                                                                                                                              |

The firewall is fail-closed: if `ygg-firewall` fails, Yggdrasil never starts. The forwarders are managed by `Daemons.dynamic`, so adding, removing or changing a service address restarts only `service-addresses` and the forwarders; a change to `yggdrasil.conf` (peering) restarts the whole service.

## Volume and Data Layout

One volume holds everything.

| Volume | Mount point              | Contents                                                         |
| ------ | ------------------------ | ---------------------------------------------------------------- |
| `main` | `/data` (in `yggdrasil`) | `yggdrasil.conf` (includes the node's private key), `store.json` |

## File Models

The package owns two JSON files on the `main` volume.

**`yggdrasil.conf`**: Yggdrasil's own config (JSON is valid HJSON). Created at install with a new private key. On every init the package re-asserts `IfName: ygg0` (the firewall matches it), `AdminListen: tcp://127.0.0.1:9001`, `MulticastInterfaces: []`, `IfMTU: 65535` and `NodeInfoPrivacy: true`; a hand edit to those reverts. `Peers`, `Listen` and `AllowedPublicKeys` belong to the **Peering** action, which rewrites them. Any other upstream key added by hand survives. `PrivateKey` is never rewritten once set.

**`store.json`**: StartOS-side state.

- `privacy`: `direct` (default) or `tor`, set by **Network Privacy**.
- `privacyChosen`: false until **Network Privacy** first runs; gates **Add Public Peers** and the tasks.
- `addresses`: `packageId/hostId` → host number in the node's `/64`. Never removed, so a service gets the same address back after it is removed and re-added.
- `exports`: each service port on the mesh: package, host, internal port, whether it forwards to the TLS leg, and `access` (`trusted` or `anyone`).
- `trustedDevices`: the addresses (`/128`) and subnets (`/64`) allowed into `trusted` services.

The forward target of an export is never stored: it is resolved live from the service's binding, so a service whose port moves is followed.

## Dependencies

One optional dependency. The plugin itself works with any installed service, and with StartOS's own dashboard.

| Dependency  | When                                          | Requirement                 | Used for                                       |
| ----------- | --------------------------------------------- | --------------------------- | ---------------------------------------------- |
| Tor (`tor`) | only while Network Privacy is **Through Tor** | running, health check `tor` | SOCKS5 proxy for outbound peers and peer lists |

## Network Access and Interfaces

The package exposes one interface, and only while incoming peering is on.

| Interface | Type | Port  | Protocol                      | Purpose                                                     |
| --------- | ---- | ----- | ----------------------------- | ----------------------------------------------------------- |
| `peering` | p2p  | 14242 | TLS (Yggdrasil terminates it) | Incoming Yggdrasil peer connections, `tls://<server>:14242` |

Outbound, the node connects to the peers in `Peers` and `InterfacePeers`, preserving any source interface. **Add Public Peers** fetches the public peer list over HTTPS. Both use the Network Privacy mode (`store.json` `privacy`):

- **Direct** (default): peers are dialled as written, including IPv6 addresses with a zone ID. A `socks://`/`sockstls://` peer pointing at a local proxy (`localhost`, `127.0.0.1`) is left out, since no such proxy exists in the container. Downloads go straight out.
- **Through Tor**: `tls://host:port` becomes `sockstls://<tor-proxy>/host:port` (with `sni=host` added for a hostname, as Yggdrasil otherwise sends the proxy in SNI), `tcp://` becomes `socks://…`, and a local-proxy `socks`/`sockstls` peer (the onion peers) is pointed at Tor's proxy. Peers that cannot use SOCKS (`quic://`, `ws://`, `wss://`, `unix://`) and peers behind any other proxy are left out, never dialled directly. Hostnames are resolved by Tor. The `egress` chain rejects direct internet connections from the daemon. Downloads go through the same proxy (a SOCKS5 CONNECT in Node, then TLS). Without a resolved Tor bridge binding, outbound peers are paused and the public peer list is unavailable. Incoming peering is unaffected: a node connecting to the server's own address sees it.

In either mode a peer whose `?key=` is not 64 hexadecimal characters is left out of the run config. Yggdrasil exits at startup on one. The saved peer stays in its list: correct it with **Peering**, or in `InterfacePeers` for a peer configured there.

Peers left out are logged at start (`Peer paused in <mode> mode`) and listed by **Network Privacy** when it runs. Service addresses live inside the node's own subnet (`300::/8` range), one address per service host: the node's `/64` prefix with the host number as the last 32 bits. Each port of a service answers on its binding's preferred external port (the HTTPS one when forwarding to the TLS leg). These addresses appear on the service's interface page as plugin addresses, `public: true` only when open to anyone.

Yggdrasil drops any packet whose source address does not belong to the sender's key (`src/ipv6rwc/ipv6rwc.go`), so the firewall's source-address match on trusted devices is authentication, not a spoofable filter. ICMPv6 from the mesh is accepted (ping, path MTU); every other unsolicited packet to the node address or to a port that was not added is dropped.

## Installation and First-Run Flow

On install the package generates the node's private key, so the node and subnet addresses exist before first start. Nothing is reachable from the mesh until the user adds a service address, and a new address defaults to trusted devices only. With no peers and no listener the node is isolated, so the package raises tasks to choose Network Privacy and then to add peers (see [Tasks](#tasks)). There are no credentials.

## Actions

Seven actions are user-facing; three are hidden and run from interface pages.

- **Node Info**: read-only, instant, safe to repeat. Shows node address, subnet, public key, and incoming-peering status, computed from the key. Use it when someone asks for the node's key or address.
- **Add Public Peers**: disabled, with a reason, until **Network Privacy** has run once (`privacyChosen`); before that its form downloads nothing and the action refuses to run. Its form states the route the download and the peers will take. When opening the form, and again when it runs, fetches `https://publicpeers.neilalexander.dev/publicnodes.json` (the public peers monitor's live list, by country). Offers the countries with online peers; on run, appends the most reliable online peers of that country to `Peers`: one URI per peer node (by key), `tls://` preferred over `quic://` over `tcp://` (no `quic://` in Tor mode), ranked by the monitor's recent up/down history, then its response time. In Tor mode the form also offers **Tor onion peers**, parsed from `other/tor.md` in `yggdrasil-network/public-peers` on GitHub (the monitor does not track them, so they carry no status and are picked at random); both downloads then go through Tor. Existing peers are kept and duplicates skipped. The service restarts as for **Peering**. Safe to repeat; it adds peers it does not have yet. In Direct mode the fetch comes straight from the server, so the list's host sees the server's IP. If the list cannot be loaded, the form shows that and the action refuses to run.
- **Network Privacy**: sets `privacy` in `store.json` to `direct` or `tor`, sets `privacyChosen`, and restarts the service. Its form opens with the current route: **Through Tor**, or **Direct** with the service's effective outbound gateway as `getOutboundGateway` reports it (a StartOS gateway ID such as `eth0` or `wg0`; StartOS shows its name on the **Outbound Traffic** tab). The form explains the trade-off, including routing Direct mode through StartTunnel or a VPN with the Gateway setting on the service's **Outbound Traffic** tab. The package never selects a gateway: Direct traffic follows that setting, by default the system gateway. Its result counts the peers in use and lists those paused in the new mode, and warns when incoming peering is on in Tor mode. Turning Tor on enables the optional Tor dependency; with Tor missing or stopped the node has no peers, by design.
- **Peering**: rewrites `Peers`, `Listen` (`tls://[::]:14242` when incoming peering is on) and `AllowedPublicKeys` in `yggdrasil.conf`, then the service restarts (a few seconds; peer connections drop and come back). Run it to fix "No peers connected". Safe to repeat.
- **Connected Peers**: read-only, needs the service running (it asks the admin API). Lists up peers, inbound (←) or outbound (→), with key and uptime.
- **Trusted Devices**: replaces the whole trusted list. Takes effect within seconds without restarting Yggdrasil (the forwarders restart briefly). Rejects anything that is not a `200::/8` address or a `300::/8` `/64`. Safe to repeat.
- **Exposed Services**: read-only audit of every service address: where it answers and who can reach it. An export whose service binding is missing or disabled is listed as paused.

Hidden, not user-facing: **Add Yggdrasil Address** (`add-address`, the plugin's table action on interface pages), **Remove Yggdrasil Address** (`remove-address`) and **Change Access** (`set-access`), the row actions on each Yggdrasil address. A service may run them only for its own interfaces. `anyone` access is refused for StartOS's own dashboard (`start-os`), and the package refuses to put its own interfaces on the mesh.

## Tasks

Two tasks, in sequence, both `important` (the service starts and runs without them; a new node has no peers, so it connects to nobody meanwhile). Both are evaluated by `init/watchPeering.ts` on every init and whenever `store.json` or `yggdrasil.conf` changes.

| Task                          | Points at                                                                        | Raised while                                                                 | Cleared when                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Choose how this node connects | **Network Privacy**                                                              | `privacyChosen` is false (from install until **Network Privacy** first runs) | **Network Privacy** runs once, whichever mode is picked                                                |
| Connect to the network        | **Add Public Peers** (its text names **Peering** for users with their own peers) | `privacyChosen` is true and `Peers` and `Listen` are both empty              | `Peers` or `Listen` becomes non-empty, by any action or a hand edit; returns if both are emptied again |

The peering task is held back until the privacy choice is made, so the user is never sent to a download before choosing how it travels.

## Health Checks

Two checks report on the node, both with the default grace period; forwarders have no visible check.

- **Yggdrasil Node**: a `getself` request to Yggdrasil's admin API on `127.0.0.1:9001` inside the service container. Failing after start means the daemon exited: check the logs for a config error (a malformed peer address in a hand edit) or a tun error (`/dev/net/tun` missing means `virtualNetworking` was not granted).
- **Peers**: counts up peers from a `getpeers` request to the same API. "No peers connected" means none of the configured peers is reachable (in Tor mode the message points at the Tor service first): they may be down, blocked by an outbound firewall, or the list may be empty. Run **Add Public Peers** again to add others, and remove dead ones in **Peering**.

If the service never starts and the `firewall` oneshot failed, nftables could not be loaded in the container; that is deliberate fail-closed behavior, and the log of `firewall` names the cause.

## Backups and Restore

The `main` volume is copied wholesale (`ofVolumes`). It holds the private key, so a restored node keeps its node address, subnet and every service address, plus peering, trusted devices and exports. Nothing needs re-entering. Devices that peer with this node by address reconnect on their own.

## Limitations and Differences

What works differently from a Yggdrasil node installed directly on a machine.

1. TCP only. Service addresses forward TCP; UDP services do not work over the mesh.
2. Multicast peer discovery is off: the service's container is on the StartOS bridge, not the LAN, so it would find nothing.
3. Only the node itself and the services the user adds are on the mesh. Other services on the server cannot originate connections over Yggdrasil.
4. Forwarding to a service's TLS leg presents the certificate StartOS issued for the service's own names, which never matches a Yggdrasil address.
5. The forwarders do not pass the client's Yggdrasil address to the service: the service sees the connection coming from this package on the StartOS bridge.
6. `GroupPassword` and the other advanced upstream options have no action; a hand edit to `yggdrasil.conf` takes effect at the next restart.

---

## Quick Reference for AI Consumers

```yaml
package_id: 'yggdrasil'
image: 'built from upstream source (Dockerfile)'
architectures: ['x86_64', 'aarch64']
subcontainers:
  ['firewall', 'yggdrasil', 'service-addresses', 'forward-<address>-<port>']
volumes:
  main: '/data'
file_models: ['yggdrasil.conf', 'store.json']
startos_managed_env_vars: []
dependencies:
  [
    'tor (optional: only while Network Privacy is Through Tor; running, health check tor)',
  ]
interfaces:
  peering:
    { type: 'p2p', port: 14242, protocol: 'tls', when: 'incoming peering on' }
actions:
  [
    'add-public-peers',
    'node-info',
    'peering',
    'network-privacy',
    'connected-peers',
    'trusted-devices',
    'exposed-services',
  ]
hidden_actions: ['add-address', 'remove-address', 'set-access']
tasks:
  - { action: network-privacy, severity: important }
  - { action: add-public-peers, severity: important }
health_checks: ['yggdrasil', 'peers']
plugins: ['url-v0']
```
