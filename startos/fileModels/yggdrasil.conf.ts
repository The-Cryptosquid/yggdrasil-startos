import { FileHelper, z } from '@start9labs/start-sdk'
import { sdk } from '../sdk'

/**
 * Yggdrasil's own config file, read with `-useconffile`. JSON is valid HJSON.
 * Keys the package does not name are kept, so a hand-added upstream option
 * survives every write.
 */
const shape = z.looseObject({
  PrivateKey: z.string().optional().catch(undefined),
  Peers: z.array(z.string()).catch([]),
  InterfacePeers: z
    .record(z.string(), z.array(z.string()).nullable())
    .nullish()
    .catch(undefined),
  Listen: z.array(z.string()).catch([]),
  AllowedPublicKeys: z.array(z.string()).catch([]),
})

export type YggdrasilConf = z.infer<typeof shape>

export const yggdrasilConf = FileHelper.json(
  { base: sdk.volumes.main, subpath: './yggdrasil.conf' },
  shape,
)
