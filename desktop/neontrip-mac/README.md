# NEONTRIP Telefonie – Mac-Pilot

Diese Electron-App öffnet die bestehende, geschützte OPS-Telefonie unter
`https://ops.neontrip.de/ops/voice-copilot?desktop=1`. Sie legt keine eigene
Datenbank und keinen eigenen Telefonie-Server an. Anmeldung, Telefonprofil,
Anrufannahme, SIP/WebRTC, Kundenansicht, Notizen und Einstellungen bleiben im
bestehenden OPS-Backend und verwenden dieselben persönlichen Berechtigungen wie
Chrome.

## Entwicklungsstart

```bash
npm ci
npm start
```

Die App verwendet eine eigene persistente Electron-Session. Dadurch bleibt die
persönliche OPS-Anmeldung zwischen Starts erhalten, ohne Chrome-Cookies zu
kopieren. Die App fragt keine Passwörter oder Telefonie-Secrets selbst ab.

`npm run dev` erlaubt nur im Entwicklungsmodus die lokale Variable
`NEONTRIP_OPS_URL` für eine isolierte Vorschau. Die Produktions-App lädt immer
die feste OPS-Origin und akzeptiert nur diese Origin sowie den
Cloudflare-Access-Team-Domain-Suffix für die persönliche Anmeldung.

## Fenster- und Telefonielebenszyklus

Das rote Fenster-Schließen blendet das Hauptfenster nur aus; die Seite und damit
die Telefonieverbindung bleiben im Hintergrund aktiv. Das Menüleisten-/Tray-Menü
`Telefonie beenden` beendet die App ausdrücklich und trennt damit den Empfang auf
diesem Mac. Eine zweite App-Instanz fokussiert die laufende Instanz.

Netzverlust und Aufwachen werden im OPS-Frontend über dessen Status- und
Reconnect-Logik behandelt. Der Shell-Status meldet zusätzlich Lade- und
Verbindungsfehler. Eine Erreichbarkeit bei ausgeschaltetem Mac oder im
Ruhezustand wird nicht zugesagt.

## Mac-Paket

```bash
npm run build:mac:dir
npm run build:mac:dmg
```

`dir` ist ein lokaler, unsignierter Prüf-Build. Ein DMG für den persönlichen
Pilot muss auf einem macOS-Buildhost mit der richtigen Apple-Developer-ID
signiert und anschließend notarisiert werden. Ohne Zertifikat/Apple-Team wird
kein Mitarbeiter-Rollout und kein produktionsreifes signiertes Paket behauptet.
Gatekeeper wird nicht umgangen.

Die App aktiviert weder Provider-Routing noch neue Datenbankrechte. Echte
Gesprächs- und Synchronisationstests werden ausschließlich mit Rahims eigener
Telefonnummer und synthetischen Testfällen durchgeführt; Kunden werden nicht
angerufen.
