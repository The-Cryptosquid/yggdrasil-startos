import { generateKeyPairSync } from 'node:crypto'
import { connect } from 'node:net'
import { socksHostId, socksPort } from 'tor-startos/startos/utils'
import type { Privacy } from './fileModels/store.json'
import type { YggdrasilConf } from './fileModels/yggdrasil.conf'

/** Upstream release built into the image (see UPDATING.md). */
export const yggdrasilVersion = '0.5.16'
export const yggdrasilCommit = 'acedffb4c5edd3bf256a3c299e5e5c167c96acc3'

/** TCP port other Yggdrasil nodes connect to when incoming peering is on. */
export const peerPort = 14242
export const peerHostId = 'peering'

/** Yggdrasil's admin API: loopback inside this service's container only. */
const adminHost = '127.0.0.1'
const adminPort = 9001
export const adminEndpoint = `tcp://${adminHost}:${adminPort}`

/**
 * One request to Yggdrasil's admin API (JSON over TCP; it answers and closes).
 * The package's own code runs in the service container, so loopback reaches it.
 */
export function adminRequest<T>(request: string, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: adminHost, port: adminPort })
    let body = ''
    socket.setTimeout(timeoutMs, () =>
      socket.destroy(new Error('Yggdrasil admin API timed out')),
    )
    socket.on('connect', () => socket.end(JSON.stringify({ request })))
    socket.on('data', (chunk) => (body += chunk))
    socket.on('error', reject)
    socket.on('close', () => {
      try {
        const res = JSON.parse(body)
        if (res.status !== 'success') throw new Error(res.error || 'failed')
        resolve(res.response as T)
      } catch (e) {
        reject(e)
      }
    })
  })
}

export type Peer = {
  remote?: string
  up?: boolean
  inbound?: boolean
  key?: string
  uptime?: number
}

/** The TUN interface the firewall (docker/firewall.nft) is written for. */
export const ifName = 'ygg0'

/** StartOS's own interfaces (its dashboard) carry this package id. */
export const startOsId = 'start-os'

// ---------------------------------------------------------------- keys

/** A new Yggdrasil private key, hex as Yggdrasil writes it: seed + public key. */
export function newPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('ed25519')
  const jwk = privateKey.export({ format: 'jwk' })
  const seed = Buffer.from(jwk.d!, 'base64url')
  const pub = Buffer.from(jwk.x!, 'base64url')
  return Buffer.concat([seed, pub]).toString('hex')
}

export function publicKeyOf(privateKeyHex: string): Buffer {
  const key = Buffer.from(privateKeyHex, 'hex')
  if (key.length !== 64) throw new Error('Invalid Yggdrasil private key')
  return key.subarray(32)
}

/**
 * The node's 16-byte address, as Yggdrasil derives it (src/address/address.go,
 * AddrForKey): prefix 0x02, then the count of leading ones of the inverted
 * key, then the bits after the first zero.
 */
function addressBytes(publicKey: Buffer): Buffer {
  const buf = Buffer.from(publicKey.map((b) => ~b & 0xff))
  const out = Buffer.alloc(16)
  out[0] = 0x02
  let ones = 0
  let done = false
  let bits = 0
  let nBits = 0
  let at = 2
  for (let idx = 0; idx < 8 * buf.length && at < 16; idx++) {
    const bit = (buf[idx >> 3] >> (7 - (idx % 8))) & 1
    if (!done && bit === 1) {
      ones++
      continue
    }
    if (!done) {
      done = true
      continue
    }
    bits = ((bits << 1) | bit) & 0xff
    if (++nBits === 8) {
      out[at++] = bits
      nBits = 0
    }
  }
  out[1] = ones
  return out
}

/** The node's own Yggdrasil address (200::/7 range). */
export function nodeAddress(privateKeyHex: string): string {
  return formatIpv6(addressBytes(publicKeyOf(privateKeyHex)))
}

/** The first 8 bytes of the node's routed /64 (300::/8 range). */
export function subnetPrefix(privateKeyHex: string): Buffer {
  const prefix = addressBytes(publicKeyOf(privateKeyHex)).subarray(0, 8)
  prefix[0] |= 0x01
  return prefix
}

export function nodeSubnet(privateKeyHex: string): string {
  const bytes = Buffer.alloc(16)
  subnetPrefix(privateKeyHex).copy(bytes)
  return `${formatIpv6(bytes)}/64`
}

/** The address a service host gets: the node's /64 with `index` as the host part. */
export function serviceAddress(privateKeyHex: string, index: number): string {
  const bytes = Buffer.alloc(16)
  subnetPrefix(privateKeyHex).copy(bytes)
  bytes.writeUInt32BE(index, 12)
  return formatIpv6(bytes)
}

// ---------------------------------------------------------------- IPv6

/** RFC 5952 text form: lowercase, no leading zeros, longest zero run as `::`. */
export function formatIpv6(bytes: Buffer): string {
  const groups: number[] = []
  for (let i = 0; i < 16; i += 2) groups.push(bytes.readUInt16BE(i))
  let bestAt = -1
  let bestLen = 1
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++
      continue
    }
    let j = i
    while (j < 8 && groups[j] === 0) j++
    if (j - i > bestLen) {
      bestAt = i
      bestLen = j - i
    }
    i = j
  }
  const hex = groups.map((g) => g.toString(16))
  if (bestAt === -1) return hex.join(':')
  const head = hex.slice(0, bestAt).join(':')
  const tail = hex.slice(bestAt + bestLen).join(':')
  return `${head}::${tail}`
}

/** 16 bytes, or null if `text` is not a plain IPv6 address. */
export function parseIpv6(text: string): Buffer | null {
  const s = text.trim().toLowerCase()
  if (!/^[0-9a-f:]+$/.test(s) || s.split('::').length > 2) return null
  const [left, right] = s.includes('::') ? s.split('::') : [s, null]
  const part = (p: string) => (p === '' ? [] : p.split(':'))
  const head = part(left)
  const tail = right === null ? [] : part(right)
  const missing = 8 - head.length - tail.length
  if (right === null ? missing !== 0 : missing < 1) return null
  const groups = [
    ...head,
    ...Array(right === null ? 0 : missing).fill('0'),
    ...tail,
  ]
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  const out = Buffer.alloc(16)
  groups.forEach((g, i) => out.writeUInt16BE(parseInt(g, 16), i * 2))
  return out
}

/**
 * A trusted device as the firewall takes it: a node address (200::/8) alone,
 * or a node's routed subnet (300::/8) as a /64. Null if it is neither.
 */
export function normalizeDevice(text: string): string | null {
  const [addr, len, extra] = text.trim().split('/')
  if (extra !== undefined) return null
  const bytes = parseIpv6(addr)
  if (!bytes) return null
  if (bytes[0] === 0x02 && (len === undefined || len === '128')) {
    return formatIpv6(bytes)
  }
  if (bytes[0] === 0x03 && (len === undefined || len === '64')) {
    bytes.fill(0, 8)
    return `${formatIpv6(bytes)}/64`
  }
  return null
}

/** `[addr]` — StartOS shows plugin hostnames as given, so a URL needs brackets. */
export const bracket = (address: string) => `[${address}]`

/**
 * Only the user, or the service that owns an interface, may change its
 * Yggdrasil address. A caller is the id of the service that ran the action;
 * `null` is the user.
 */
export function requireOwner(caller: string | null, packageId?: string | null) {
  if (caller !== null && caller !== packageId) {
    throw new Error(
      `${caller} can only manage its own Yggdrasil addresses, not those of ${packageId ?? 'another service'}`,
    )
  }
}

// ---------------------------------------------------------------- public peers

/** Live list of public peers by country, checked by the public peers monitor. */
export const publicPeersSite = 'https://publicpeers.neilalexander.dev'
const publicPeersJson = `${publicPeersSite}/publicnodes.json`

export type PublicPeer = {
  uri: string
  key: string
  /** Share of recent checks the peer was up, 0–1. */
  reliability: number
  responseMs: number
}

type PublicNodes = Record<
  string,
  Record<
    string,
    { up?: boolean; key?: string; states?: string; response_ms?: number }
  >
>

/** `united-states.md` → `United States` */
export const countryName = (file: string) =>
  file
    .replace(/\.md$/, '')
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')

const protoRank = (uri: string) =>
  uri.startsWith('tls://') || uri.startsWith('sockstls://')
    ? 0
    : uri.startsWith('quic://')
      ? 1
      : 2

/** Yggdrasil's own list of peers reachable only as Tor onion services. */
const torPeersMd =
  'https://raw.githubusercontent.com/yggdrasil-network/public-peers/master/other/tor.md'
/** The dropdown key for {@link torPeersMd}'s peers. */
export const onionPeers = 'tor-onion'

async function getText(url: string, proxy: string | null) {
  if (proxy) return getViaTor(url, proxy)
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}

/**
 * Online public peers per country file, best first, one address per peer
 * node (a node often lists the same server under several protocols). Only
 * protocols that work in the chosen mode are offered: through Tor that is
 * TLS and TCP, plus the onion peers under {@link onionPeers}, whose status the
 * monitor does not track. With a proxy, every download goes through Tor.
 */
export async function fetchPublicPeers(
  proxy: string | null,
): Promise<Record<string, PublicPeer[]>> {
  const usable = proxy ? /^(tls|tcp):\/\// : /^(tls|quic|tcp):\/\//
  const nodes = JSON.parse(await getText(publicPeersJson, proxy)) as PublicNodes
  const out: Record<string, PublicPeer[]> = {}
  for (const [country, peers] of Object.entries(nodes)) {
    const byKey = new Map<string, PublicPeer>()
    for (const [uri, p] of Object.entries(peers ?? {})) {
      if (!p?.up || !p.key || !usable.test(uri)) continue
      const states = p.states ?? ''
      const peer = {
        uri,
        key: p.key,
        reliability: states.length
          ? [...states].filter((c) => c === '*').length / states.length
          : 0,
        responseMs: p.response_ms ?? Infinity,
      }
      const seen = byKey.get(p.key)
      if (!seen || protoRank(uri) < protoRank(seen.uri)) byKey.set(p.key, peer)
    }
    const list = [...byKey.values()].sort(
      (a, b) =>
        b.reliability - a.reliability ||
        protoRank(a.uri) - protoRank(b.uri) ||
        a.responseMs - b.responseMs,
    )
    if (list.length) out[country] = list
  }
  if (proxy) {
    const md = await getText(torPeersMd, proxy).catch(() => '')
    const onion = [
      ...new Set(
        md.match(
          /socks(?:tls)?:\/\/localhost:9050\/[a-z2-7]{56}\.onion:\d+/g,
        ) ?? [],
      ),
    ].map((uri) => ({ uri, key: '', reliability: NaN, responseMs: Infinity }))
    if (onion.length) out[onionPeers] = onion
  }
  return out
}

// ------------------------------------------------------------------ Tor mode

export const torSocks = {
  packageId: 'tor',
  hostId: socksHostId,
  internalPort: socksPort,
}

const isLocalProxy = (host: string) =>
  /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
const isIpHost = (hostname: string) =>
  /^[\d.]+$/.test(hostname) || hostname.startsWith('[')

const scopedIpv6Authority =
  /^([a-z][\da-z+.-]*:\/\/(?:[^/?#@]*@)?\[[\da-f:.]+)%25((?:[^%/?#[\]]|%[0-7][\da-f])+)(?=\])/i

// WHATWG URL rejects IPv6 zone IDs accepted by Yggdrasil.
function directPeerParseView(peer: string): string {
  return peer.replace(
    scopedIpv6Authority,
    (scoped, prefix: string, zone: string) => {
      const zoneChars = decodeURIComponent(zone.replace(/%(?:20|25)/g, ''))
      return /^[-\w.~!$&'()*+,;=:<>"\u0080-\uffff]*$/.test(zoneChars)
        ? prefix
        : scoped
    },
  )
}

function peerDialUrl(
  peer: string,
  privacy: Privacy,
  proxy: string | null,
): string | null {
  let u: URL
  try {
    u = new URL(privacy === 'direct' ? directPeerParseView(peer) : peer)
  } catch {
    return null
  }
  if (!u.searchParams.getAll('key').every((k) => /^[0-9a-f]{64}$/i.test(k))) {
    return null
  }
  const scheme = u.protocol.replace(/:$/, '')
  if (privacy === 'direct') {
    return scheme.startsWith('socks') && isLocalProxy(u.host) ? null : peer
  }
  if (proxy === null) return null

  switch (scheme) {
    case 'tcp':
      return `socks://${proxy}/${u.host}${u.search}`
    case 'tls': {
      // Yggdrasil defaults TLS SNI to the proxy hostname.
      const q = new URLSearchParams(u.search)
      if (!q.has('sni') && !isIpHost(u.hostname)) q.set('sni', u.hostname)
      const qs = q.toString()
      return `sockstls://${proxy}/${u.host}${qs ? `?${qs}` : ''}`
    }
    case 'socks':
    case 'sockstls': {
      if (!isLocalProxy(u.host)) return null
      const target = `${u.pathname.replace(/^\/+/, '')}${u.search}`
      return `${scheme}://${proxy}/${target}`
    }
    default:
      return null
  }
}

/**
 * Outbound peer lists for startup and the saved addresses left out.
 * A malformed pin pauses the whole peer; Yggdrasil treats it as fatal.
 * Direct mode preserves IPv6 zone IDs on peer addresses.
 * Tor mode omits any peer it cannot dial through the resolved Tor proxy.
 */
export function runtimePeers(
  saved: Pick<YggdrasilConf, 'Peers' | 'InterfacePeers'>,
  privacy: Privacy,
  proxy: string | null,
) {
  const skipped: string[] = []
  const route = (peers: string[]) => {
    const addresses: string[] = []
    for (const peer of peers) {
      const address = peerDialUrl(peer, privacy, proxy)
      if (address === null) skipped.push(peer)
      else addresses.push(address)
    }
    return addresses
  }
  const dial = {
    Peers: route(saved.Peers),
    InterfacePeers: Object.fromEntries(
      Object.entries(saved.InterfacePeers ?? {}).map(
        ([name, peers]) => [name, route(peers ?? [])] as const,
      ),
    ),
  }
  return { dial, skipped }
}

/**
 * HTTPS GET of a public URL through Tor's SOCKS5 proxy. The hostname is
 * resolved by Tor, never locally.
 */
export async function getViaTor(
  url: string,
  proxy: string,
  timeoutMs = 60000,
): Promise<string> {
  const net = await import('node:net')
  const tls = await import('node:tls')
  const https = await import('node:https')
  const { hostname, port } = new URL(url)
  const destPort = Number(port || 443)
  const [proxyHost, proxyPort] = [
    proxy.slice(0, proxy.lastIndexOf(':')),
    Number(proxy.slice(proxy.lastIndexOf(':') + 1)),
  ]
  const tunnel = () =>
    new Promise<import('node:net').Socket>((resolve, reject) => {
      const sock = net.connect(proxyPort, proxyHost)
      sock.setTimeout(timeoutMs, () => sock.destroy(new Error('Tor timed out')))
      sock.once('error', reject)
      let stage = 0
      let buf = Buffer.alloc(0)
      sock.on('connect', () => sock.write(Buffer.from([5, 1, 0])))
      sock.on('data', function onData(chunk) {
        buf = Buffer.concat([buf, chunk])
        if (stage === 0 && buf.length >= 2) {
          if (buf[0] !== 5 || buf[1] !== 0)
            return sock.destroy(new Error('Tor proxy refused'))
          buf = buf.subarray(2)
          stage = 1
          const host = Buffer.from(hostname)
          sock.write(
            Buffer.concat([
              Buffer.from([5, 1, 0, 3, host.length]),
              host,
              Buffer.from([destPort >> 8, destPort & 255]),
            ]),
          )
        }
        if (stage === 1 && buf.length >= 2) {
          if (buf[1] !== 0)
            return sock.destroy(
              new Error(`Tor could not connect to ${hostname} (${buf[1]})`),
            )
          const need = buf[3] === 1 ? 10 : buf[3] === 4 ? 22 : 7 + (buf[4] ?? 0)
          if (buf.length < need) return
          sock.off('data', onData)
          sock.removeListener('error', reject)
          sock.setTimeout(0)
          resolve(sock)
        }
      })
    })
  const socket = await tunnel()
  return new Promise<string>((resolve, reject) => {
    const req = https.get(
      url,
      {
        // Node's `agent: false` bypasses this SOCKS socket.
        createConnection: () => tls.connect({ socket, servername: hostname }),
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new Error(`${url}: HTTP ${res.statusCode}`))
        }
        const parts: Buffer[] = []
        res.on('data', (c: Buffer) => parts.push(c))
        res.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
        res.on('error', reject)
      },
    )
    req.on('timeout', () => req.destroy(new Error('Tor timed out')))
    req.on('error', reject)
  })
}
