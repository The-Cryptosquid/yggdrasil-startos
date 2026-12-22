import type { T } from '@start9labs/start-sdk'
import { storeJson, writeStore } from '../fileModels/store.json'
import { yggdrasilConf } from '../fileModels/yggdrasil.conf'
import { i18n } from '../i18n'
import { sdk } from '../sdk'
import { runtimePeers, torSocks } from '../utils'

const { InputSpec, Value } = sdk

/** How peer connections and downloads leave the server right now. */
export async function currentRoute(effects: T.Effects) {
  const privacy = (await storeJson.read((s) => s.privacy).once()) ?? 'direct'
  if (privacy === 'tor') return i18n('Through Tor')
  try {
    const gateway = await sdk.getOutboundGateway(effects).once()
    return i18n(
      'Direct, through StartOS gateway “${gateway}” (named on this service’s Outbound Traffic tab)',
      { gateway },
    )
  } catch {
    return i18n('Direct, through this service’s StartOS outbound gateway')
  }
}

const inputSpec = InputSpec.of({
  privacy: Value.dynamicSelect(async ({ effects }) => ({
    name: i18n('How this node reaches its peers'),
    description: `${i18n('Right now: ${route}.', { route: await currentRoute(effects) })} ${i18n(
      'Direct (fastest): peers see this server’s internet address. To hide your home address, set the Gateway on this service’s Outbound Traffic tab in StartOS to StartTunnel or a VPN: peers then see the tunnel’s address, at nearly full speed, but the tunnel provider knows who you are. Through Tor (anonymous, slower): every peer connection goes through the Tor service, so no peer, and no one watching your connection, learns where this server is. Expect noticeably slower mesh traffic, and some peers refuse Tor. QUIC and WebSocket peers cannot go through Tor and are paused. Requires the Tor service.',
    )}`,
    default: 'direct',
    values: {
      direct: i18n('Direct (fastest)'),
      tor: i18n('Through Tor (anonymous, slower)'),
    },
  })),
})

export const networkPrivacy = sdk.Action.withInput(
  'network-privacy',

  async () => ({
    name: i18n('Network Privacy'),
    description: i18n(
      'Choose between the fastest connection and hiding this server’s internet address from your peers by connecting through Tor',
    ),
    warning: null,
    allowedStatuses: 'any',
    group: i18n('Network'),
    visibility: 'enabled',
  }),

  inputSpec,

  async () => ({
    privacy: (await storeJson.read((s) => s.privacy).once()) ?? 'direct',
  }),

  async ({ effects, input }) => {
    const privacy = input.privacy === 'tor' ? 'tor' : 'direct'
    await writeStore(effects, { privacy, privacyChosen: true })
    const conf = await yggdrasilConf.read().once()
    const proxy =
      privacy === 'tor'
        ? await sdk.host.getBridgeAddress(effects, torSocks).once()
        : null
    const { dial, skipped } = runtimePeers(
      conf ?? { Peers: [] },
      privacy,
      proxy,
    )
    const peerCount =
      dial.Peers.length + Object.values(dial.InterfacePeers).flat().length
    const incoming = (conf?.Listen.length ?? 0) > 0
    const notes =
      privacy === 'tor'
        ? [
            i18n(
              'Every peer connection now goes through Tor, and this node makes no direct internet connections. Install and start the Tor service if it is not running: until it is, the node has no peers.',
            ),
            ...(incoming
              ? [
                  i18n(
                    'Incoming peering is on: nodes that connect to this server’s own address still see it. Turn it off in Peering, or share only an onion address for the peering interface.',
                  ),
                ]
              : []),
          ]
        : [i18n('Peers connect directly, at full speed.')]
    return {
      version: '1',
      title:
        privacy === 'tor'
          ? i18n('Connecting Through Tor')
          : i18n('Connecting Directly'),
      message: notes.join(' '),
      result: {
        type: 'group',
        value: [
          {
            type: 'single' as const,
            name: i18n('Route'),
            description: null,
            value: await currentRoute(effects),
            masked: false,
            copyable: false,
            qr: false,
            launchable: false,
          },
          {
            type: 'single' as const,
            name: i18n('Peers in use'),
            description: null,
            value: String(peerCount),
            masked: false,
            copyable: false,
            qr: false,
            launchable: false,
          },
          ...skipped.map((p) => ({
            type: 'single' as const,
            name: i18n('Paused in this mode'),
            description: null,
            value: p,
            masked: false,
            copyable: true,
            qr: false,
            launchable: false,
          })),
        ],
      },
    }
  },
)
