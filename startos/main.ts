import { Daemons } from '@start9labs/start-sdk'
import { firewallSpec, liveExports } from './exports'
import { yggdrasilConf } from './fileModels/yggdrasil.conf'
import { i18n } from './i18n'
import { manifest } from './manifest'
import { sdk } from './sdk'
import { storeJson } from './fileModels/store.json'
import { adminRequest, Peer, runtimePeers, torSocks } from './utils'

const runConfPath = '/run/yggdrasil.conf'

const mounts = () =>
  sdk.Mounts.of().mountVolume({
    volume: sdk.volumes.main,
    subpath: null,
    mountpoint: '/data',
    readonly: false,
  })

export const main = sdk.setupMain(async ({ effects }) => {
  console.info(i18n('Starting Yggdrasil'))

  // Yggdrasil reads its config only at start, so a change to it (peering)
  // restarts the service.
  const conf = await yggdrasilConf.read().const(effects)
  if (!conf?.PrivateKey)
    throw new Error(i18n('Yggdrasil has no private key yet'))
  const privacy =
    (await storeJson.read((s) => s.privacy).const(effects)) ?? 'direct'
  const osIp = await sdk.getOsIp(effects)
  const proxy =
    privacy === 'tor'
      ? await sdk.host.getBridgeAddress(effects, torSocks).const()
      : null
  const { dial, skipped } = runtimePeers(conf, privacy, proxy)
  for (const p of skipped) console.warn(`Peer paused in ${privacy} mode: ${p}`)
  // Routing and startup must share a config snapshot.
  const runConf = JSON.stringify({ ...conf, ...dial }, null, 2)

  // The reconciler restarts only what changed. Adding or removing a service
  // address touches the firewall rules and the forwarders, not Yggdrasil.
  return sdk.Daemons.dynamic(effects, async ({ effects }) => {
    const { exports, trusted } = await liveExports(effects, 'const')

    let daemons: Daemons<typeof manifest, string> = sdk.Daemons.of(effects)
      // Fail closed: if the firewall cannot be installed, Yggdrasil never
      // starts, so the node is never on the mesh unprotected.
      .addOneshot('firewall', {
        subcontainer: sdk.SubContainer.of(
          effects,
          { imageId: 'yggdrasil' },
          sdk.Mounts.of(),
          'firewall',
        ),
        exec: {
          command:
            privacy === 'tor'
              ? ['ygg-firewall', 'tor', osIp]
              : ['ygg-firewall'],
          user: 'root',
        },
        requires: [],
      })
      .addDaemon('yggdrasil', {
        subcontainer: sdk.SubContainer.of(
          effects,
          { imageId: 'yggdrasil' },
          mounts(),
          'yggdrasil',
        ),
        exec: {
          fn: async (subcontainer) => {
            await subcontainer.writeFile(runConfPath, runConf, { mode: 0o600 })
            return {
              command: ['yggdrasil', '-useconffile', runConfPath],
              user: 'root',
            }
          },
        },
        ready: {
          display: i18n('Yggdrasil Node'),
          fn: () =>
            adminRequest('getself').then(
              () => ({
                result: 'success' as const,
                message: i18n('The node is running'),
              }),
              () => ({
                result: 'starting' as const,
                message: i18n('The node is not running'),
              }),
            ),
        },
        requires: ['firewall'],
      })
      .addHealthCheck('peers', {
        ready: {
          display: i18n('Peers'),
          fn: async () => {
            const up = await adminRequest<{ peers?: Peer[] }>('getpeers').then(
              (r) => (r.peers ?? []).filter((p) => p.up).length,
              () => null,
            )
            if (up === null)
              return {
                result: 'failure',
                message: i18n('Could not read peers'),
              }
            if (up === 0)
              return {
                result: 'failure',
                message:
                  privacy === 'tor'
                    ? i18n(
                        'No peers connected. Peers connect through Tor: make sure the Tor service is running, or add peers that accept Tor.',
                      )
                    : i18n(
                        'No peers connected. Add peers with the Peering action.',
                      ),
              }
            return {
              result: 'success',
              message: i18n('${n} peer(s) connected', { n: up }),
            }
          },
        },
        requires: ['yggdrasil'],
      })
      // The trusted set and allow rules for exactly the addresses below, and
      // those addresses on the loopback interface for the forwarders to bind.
      .addOneshot('service-addresses', {
        subcontainer: sdk.SubContainer.of(
          effects,
          { imageId: 'yggdrasil' },
          sdk.Mounts.of(),
          'service-addresses',
        ),
        exec: {
          command: ['ygg-exports', firewallSpec(exports, trusted)],
          user: 'root',
        },
        requires: ['yggdrasil'],
      })

    for (const x of exports) {
      const name = `forward-${x.address.replaceAll(':', '-')}-${x.port}`
      daemons = daemons.addDaemon(name as never, {
        subcontainer: sdk.SubContainer.of(
          effects,
          { imageId: 'yggdrasil' },
          sdk.Mounts.of(),
          name,
        ),
        exec: {
          command: [
            'socat',
            `TCP6-LISTEN:${x.port},bind=[${x.address}],reuseaddr,fork,max-children=128`,
            `TCP:${x.target}`,
          ],
          user: 'root',
        },
        ready: {
          display: null,
          fn: () =>
            sdk.healthCheck.checkPortListening(effects, x.port, {
              successMessage: '',
              errorMessage: `${x.export.packageId}: ${x.address} port ${x.port}`,
            }),
        },
        requires: ['service-addresses'],
      })
    }
    return daemons
  })
})
