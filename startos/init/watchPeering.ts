import { addPublicPeers } from '../actions/addPublicPeers'
import { networkPrivacy } from '../actions/networkPrivacy'
import { storeJson } from '../fileModels/store.json'
import { yggdrasilConf } from '../fileModels/yggdrasil.conf'
import { i18n } from '../i18n'
import { manifest } from '../manifest'
import { sdk } from '../sdk'
import { publicPeersSite } from '../utils'

const privacyTask = `${manifest.id}:${networkPrivacy.id}`
const peeringTask = `${manifest.id}:${addPublicPeers.id}`

/**
 * First the user chooses how the node connects, then is asked for peers: a
 * new node has no peers, so nothing about the server is revealed until then.
 * Each task clears itself once its condition is met, however it was met.
 */
export const watchPeering = sdk.setupOnInit(async (effects) => {
  const chosen = await storeJson.read((s) => s.privacyChosen).const(effects)
  const isolated = await yggdrasilConf
    .read(
      (c) =>
        c.Peers.length === 0 &&
        c.Listen.length === 0 &&
        !Object.values(c.InterfacePeers ?? {}).some((peers) => peers?.length),
    )
    .const(effects)

  if (!chosen) {
    await sdk.action.createOwnTask(effects, networkPrivacy, 'important', {
      reason: i18n(
        'Before this node connects to anyone, choose how it connects: directly (fastest; to hide your home address, first set Gateway on this service’s Outbound Traffic tab to StartTunnel or a VPN), or through Tor (anonymous, slower).',
      ),
    })
  } else {
    await sdk.action.clearTask(effects, privacyTask)
  }

  if (chosen && isolated) {
    await sdk.action.createOwnTask(effects, addPublicPeers, 'important', {
      reason: i18n(
        'Connect this node to the Yggdrasil network. If you don’t know anyone running Yggdrasil, add public peers in your country (listed at ${site}). To use your own peers or only your own devices, use Peering instead.',
        { site: publicPeersSite },
      ),
    })
  } else {
    await sdk.action.clearTask(effects, peeringTask)
  }
})
