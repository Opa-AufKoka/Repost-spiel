# Wer hat repostet?

Partyspiel fürs Handy: Jeder Spieler gibt seinen Instagram-Namen an, die App holt zufällige Reposts aus dem öffentlichen Profil, und alle raten, wer ein Reel repostet hat. Mit Punkten, Rangliste und Trinkspiel-Modus.

Der Server hat keine Abhängigkeiten, du brauchst nur Node.js 18 oder neuer.

## 1. API-Key besorgen

Die Reposts kommen von einem Drittanbieter (inoffiziell, Instagram bietet dafür keine Schnittstelle).

- SocialCrawl (socialcrawl.dev): Registrieren, Key im Dashboard kopieren. Neue Accounts bekommen 100 Gratis-Credits ohne Kreditkarte. Pro Spieler und Spiel wird 1 Credit verbraucht. Wiederholte Abrufe desselben Profils sind für 1 Stunde im Server zwischengespeichert.

Den Key niemals in den Code oder in Chats schreiben, nur als Umgebungsvariable.

## 2. Lokal testen

```
SOCIALCRAWL_API_KEY=dein_key node server.js
```

Dann http://localhost:3000 öffnen. Für Mitspieler im selben WLAN: `http://<IP-deines-Rechners>:3000`.

## 3. Online stellen (damit alle von überall mitspielen)

Bei einem Hoster wie Render, Railway oder Fly.io ein neues Node-Projekt (Web Service) aus diesem Ordner anlegen:

- Start-Befehl: `node server.js`
- Umgebungsvariable: `SOCIALCRAWL_API_KEY` = dein Key

Die Spielstände liegen im Arbeitsspeicher. Startet der Server neu (oder schläft er bei kostenlosen Tarifen ein), sind laufende Spiele weg.

## Einstellungen (Umgebungsvariablen)

| Name | Bedeutung | Standard |
| --- | --- | --- |
| SOCIALCRAWL_API_KEY | Dein Key | leer, dann nur manuelle Links |
| REELS_PER_PLAYER | Reels pro Spieler pro Runde | 5 |
| MAX_FETCHES_PER_DAY | Schutz vor hohen Kosten | 200 |
| PORT | Port | 3000 |

## Hinweise

- Profile der Mitspieler müssen öffentlich sein, und alle müssen einverstanden sein.
- Das Auslesen der Reposts-Liste ist von Instagram nicht vorgesehen und kann jederzeit nicht mehr funktionieren. Als Ausweg können Spieler Reel-Links manuell hinzufügen.
- Die Antwortfelder des Anbieters sind nur teilweise dokumentiert. Der Server liest URL oder Shortcode des Beitrags. Falls bei dir keine Reels ankommen, rufe einmal `https://www.socialcrawl.dev/v1/instagram/profile/reposts?handle=NAME` mit deinem Key auf und prüfe die Feldnamen in `itemUrl()` in `server.js`.
