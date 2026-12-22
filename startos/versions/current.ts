import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '0.5.16:1',
  releaseNotes: {
    en_US: `Updated Yggdrasil to 0.5.16.

- Fixed: a peer tied to a network interface (\`InterfacePeers\`) with a \`?key=\` of the wrong length no longer stops the node from starting
- Network Privacy now also applies to peers tied to a network interface
- Lower memory use
- More reliable routing: broken paths recover, and link priorities are respected when several links reach the same peer
- Peers count as connected only once the connection is fully established
- A peer whose address contains a key (\`?key=\`) of the wrong length is no longer used. If one of your peers stays disconnected, check its address in Peering

[Full release notes](https://github.com/yggdrasil-network/yggdrasil-go/releases/tag/v0.5.16)`,
    es_ES: `Yggdrasil actualizado a la versión 0.5.16.

- Corregido: un par vinculado a una interfaz de red (\`InterfacePeers\`) con una \`?key=\` de longitud incorrecta ya no impide que el nodo se inicie
- La Privacidad de red ahora también se aplica a los pares vinculados a una interfaz de red
- Menor uso de memoria
- Enrutamiento más fiable: las rutas rotas se recuperan y se respetan las prioridades cuando varios enlaces llegan al mismo par
- Los pares solo cuentan como conectados cuando la conexión está completamente establecida
- Un par cuya dirección contiene una clave (\`?key=\`) de longitud incorrecta ya no se usa. Si uno de tus pares sigue desconectado, revisa su dirección en Emparejamiento

[Notas de la versión completas](https://github.com/yggdrasil-network/yggdrasil-go/releases/tag/v0.5.16)`,
    de_DE: `Yggdrasil auf 0.5.16 aktualisiert.

- Behoben: Ein an eine Netzwerkschnittstelle gebundener Peer (\`InterfacePeers\`) mit einem \`?key=\` falscher Länge verhindert nicht mehr den Start des Knotens
- Netzwerk-Privatsphäre gilt jetzt auch für Peers, die an eine Netzwerkschnittstelle gebunden sind
- Geringerer Speicherverbrauch
- Zuverlässigeres Routing: Unterbrochene Pfade erholen sich, und Prioritäten werden beachtet, wenn mehrere Verbindungen zum selben Peer führen
- Peers gelten erst als verbunden, wenn die Verbindung vollständig aufgebaut ist
- Ein Peer, dessen Adresse einen Schlüssel (\`?key=\`) mit falscher Länge enthält, wird nicht mehr verwendet. Bleibt einer deiner Peers getrennt, prüfe seine Adresse unter Peering

[Vollständige Versionshinweise](https://github.com/yggdrasil-network/yggdrasil-go/releases/tag/v0.5.16)`,
    pl_PL: `Zaktualizowano Yggdrasil do wersji 0.5.16.

- Naprawiono: węzeł przypisany do interfejsu sieciowego (\`InterfacePeers\`) z kluczem \`?key=\` o niewłaściwej długości nie blokuje już uruchomienia usługi
- Prywatność sieci obejmuje teraz także węzły przypisane do interfejsu sieciowego
- Mniejsze zużycie pamięci
- Bardziej niezawodny routing: przerwane ścieżki są przywracane, a priorytety są respektowane, gdy do tego samego węzła prowadzi kilka łączy
- Węzły są liczone jako połączone dopiero po pełnym nawiązaniu połączenia
- Węzeł, którego adres zawiera klucz (\`?key=\`) o niewłaściwej długości, nie jest już używany. Jeśli któryś z węzłów pozostaje rozłączony, sprawdź jego adres w akcji Peering

[Pełne informacje o wydaniu](https://github.com/yggdrasil-network/yggdrasil-go/releases/tag/v0.5.16)`,
    fr_FR: `Yggdrasil mis à jour vers la version 0.5.16.

- Corrigé : un pair lié à une interface réseau (\`InterfacePeers\`) avec une \`?key=\` de mauvaise longueur n'empêche plus le nœud de démarrer
- Confidentialité réseau s'applique désormais aussi aux pairs liés à une interface réseau
- Consommation de mémoire réduite
- Routage plus fiable : les chemins rompus se rétablissent et les priorités sont respectées lorsque plusieurs liens mènent au même pair
- Les pairs ne sont comptés comme connectés qu'une fois la connexion entièrement établie
- Un pair dont l'adresse contient une clé (\`?key=\`) de mauvaise longueur n'est plus utilisé. Si l'un de vos pairs reste déconnecté, vérifiez son adresse dans Appairage

[Notes de version complètes](https://github.com/yggdrasil-network/yggdrasil-go/releases/tag/v0.5.16)`,
  },
  migrations: {
    up: async () => {},
    down: IMPOSSIBLE,
  },
})
