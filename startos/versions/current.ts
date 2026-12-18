import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '0.5.15:3',
  releaseNotes: {
    en_US: `Packaging update; Yggdrasil itself stays at 0.5.15.

- Through Tor: Add Public Peers now downloads the public peer list through Tor as well
- Through Tor: peers connect through the Tor service's own proxy address. While Tor is not installed, outbound peers are paused and the public peer list is unavailable, instead of trying a proxy that may not be Tor`,
    es_ES: `Actualización del paquete; Yggdrasil sigue en la versión 0.5.15.

- A través de Tor: Añadir pares públicos ahora también descarga la lista de pares públicos a través de Tor
- A través de Tor: los pares se conectan mediante la dirección del proxy del propio servicio Tor. Mientras Tor no esté instalado, los pares salientes quedan en pausa y la lista de pares públicos no está disponible, en lugar de usar un proxy que podría no ser Tor`,
    de_DE: `Paketaktualisierung; Yggdrasil selbst bleibt bei 0.5.15.

- Über Tor: Öffentliche Peers hinzufügen lädt die Liste der öffentlichen Peers jetzt ebenfalls über Tor herunter
- Über Tor: Peers verbinden sich über die Proxy-Adresse des Tor-Dienstes selbst. Solange Tor nicht installiert ist, werden ausgehende Peers pausiert und die Liste der öffentlichen Peers ist nicht verfügbar, statt einen Proxy zu verwenden, der möglicherweise nicht Tor ist`,
    pl_PL: `Aktualizacja pakietu; sam Yggdrasil pozostaje w wersji 0.5.15.

- Przez Tor: Dodaj publiczne węzły pobiera teraz listę publicznych węzłów również przez Tor
- Przez Tor: węzły łączą się przez adres proxy samej usługi Tor. Dopóki Tor nie jest zainstalowany, połączenia wychodzące są wstrzymane, a lista publicznych węzłów jest niedostępna, zamiast używać proxy, które może nie być Torem`,
    fr_FR: `Mise à jour du paquet ; Yggdrasil reste en version 0.5.15.

- Via Tor : Ajouter des pairs publics télécharge désormais aussi la liste des pairs publics via Tor
- Via Tor : les pairs se connectent via l'adresse du proxy du service Tor lui-même. Tant que Tor n'est pas installé, les pairs sortants sont mis en pause et la liste des pairs publics est indisponible, au lieu d'utiliser un proxy qui pourrait ne pas être Tor`,
  },
  migrations: {
    up: async () => {},
    down: IMPOSSIBLE,
  },
})
