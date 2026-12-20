import type { T } from '@start9labs/start-sdk'
import { storeJson } from '../fileModels/store.json'
import { yggdrasilConf } from '../fileModels/yggdrasil.conf'
import { currentRoute } from './networkPrivacy'
import { i18n } from '../i18n'
import { sdk } from '../sdk'
import {
  countryName,
  fetchPublicPeers,
  onionPeers,
  publicPeersSite,
  torSocks,
} from '../utils'

const { InputSpec, Value } = sdk

const unavailable = 'unavailable'

class TorUnavailable extends Error {}
const notChosen = 'choose-privacy-first'

/** Null only in Direct mode. */
async function proxyFor(effects: T.Effects) {
  const privacy = (await storeJson.read((s) => s.privacy).once()) ?? 'direct'
  if (privacy !== 'tor') return null
  const proxy = await sdk.host.getBridgeAddress(effects, torSocks).once()
  if (proxy === null)
    throw new TorUnavailable(
      i18n('Install and start Tor to load the public peers list through it'),
    )
  return proxy
}

const inputSpec = InputSpec.of({
  country: Value.dynamicSelect(async ({ effects }) => {
    const values: Record<string, string> = {}
    const chosen = await storeJson.read((s) => s.privacyChosen).once()
    if (!chosen) values[notChosen] = i18n('Choose Network Privacy first')
    else
      try {
        const peers = await fetchPublicPeers(await proxyFor(effects))
        if (peers[onionPeers]) {
          values[onionPeers] = i18n(
            'Tor onion peers (most anonymous, ${n} listed)',
            { n: peers[onionPeers].length },
          )
        }
        for (const country of Object.keys(peers).sort()) {
          if (country === onionPeers) continue
          values[country] = i18n('${country} (${n} online)', {
            country: countryName(country),
            n: peers[country].length,
          })
        }
      } catch (e) {
        if (e instanceof TorUnavailable) values[unavailable] = e.message
        else console.warn(`Public peers list unavailable: ${String(e)}`)
      }
    if (!Object.keys(values).length) {
      values[unavailable] = i18n('Could not load the public peers list')
    }
    return {
      name: i18n('Country'),
      description: `${i18n('This list, and the peers you add, are reached: ${route}.', { route: await currentRoute(effects) })} ${i18n(
        'Choose the country this server is in, or the nearest one listed. All your mesh traffic travels through your peers, so nearby peers make for a faster connection. With Network Privacy set to Through Tor, Tor onion peers are also offered: they never learn even a Tor exit address.',
      )}`,
      default: Object.keys(values)[0],
      values,
    }
  }),
  count: Value.number({
    name: i18n('How many peers'),
    description: i18n(
      'Two or three is plenty. The most reliable online peers in that country are added.',
    ),
    required: true,
    default: 3,
    min: 1,
    max: 6,
    integer: true,
    step: 1,
    units: null,
    placeholder: null,
  }),
})

export const addPublicPeers = sdk.Action.withInput(
  'add-public-peers',

  async ({ effects }) => ({
    name: i18n('Add Public Peers'),
    description: i18n(
      'Connect this node to the Yggdrasil network through public peers in your country, picked from the live public peers list',
    ),
    warning: null,
    allowedStatuses: 'any',
    group: i18n('Network'),
    // Nothing is downloaded before the user has chosen how it travels.
    visibility: (await storeJson.read((s) => s.privacyChosen).const(effects))
      ? 'enabled'
      : {
          disabled: i18n(
            'Run Network Privacy first, so you choose how this server connects before anything is downloaded',
          ),
        },
  }),

  inputSpec,

  async () => null,

  async ({ effects, input }) => {
    if (
      input.country === notChosen ||
      !(await storeJson.read((s) => s.privacyChosen).once())
    ) {
      throw new Error(
        i18n(
          'Run Network Privacy first, so you choose how this server connects before anything is downloaded',
        ),
      )
    }
    const proxy = await proxyFor(effects)
    if (input.country === unavailable) {
      throw new Error(
        i18n(
          'The public peers list could not be loaded. Try again later, or copy peer addresses from ${site} into the Peering action.',
          { site: publicPeersSite },
        ),
      )
    }
    const all = await fetchPublicPeers(proxy)
    let peers = all[input.country] ?? []
    if (!peers.length) {
      throw new Error(
        i18n('No public peers in that country are online right now'),
      )
    }
    // No status for onion peers: spread users across them.
    if (input.country === onionPeers) {
      peers = [...peers].sort(() => Math.random() - 0.5)
    }
    const conf = await yggdrasilConf.read().once()
    if (!conf) throw new Error(i18n('Yggdrasil has no config yet'))
    const current = conf.Peers
    const added = peers
      .filter((p) => !current.includes(p.uri))
      .slice(0, input.count)
    // Whole-file write, keeping the user's own peers.
    await yggdrasilConf.write(effects, {
      ...conf,
      Peers: [...current, ...added.map((p) => p.uri)],
    })
    return {
      version: '1',
      title: i18n('Public Peers Added'),
      message: added.length
        ? i18n(
            'Yggdrasil restarts and connects to these peers. Check Connected Peers in a minute. To remove one, edit the list in Peering.',
          )
        : i18n('This node already uses those peers.'),
      result: {
        type: 'group',
        value: added.map((p) => ({
          type: 'single' as const,
          name: p.uri,
          description: Number.isNaN(p.reliability)
            ? i18n('Tor onion peer')
            : i18n('${percent}% reliable recently', {
                percent: Math.round(p.reliability * 100),
              }),
          value: p.key || p.uri,
          masked: false,
          copyable: true,
          qr: false,
          launchable: false,
        })),
      },
    }
  },
)
