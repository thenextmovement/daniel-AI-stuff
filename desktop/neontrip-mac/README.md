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

## Mac-Updates für Mitarbeitende

Nur die über den Release-Befehl gebaute Mitarbeiterversion prüft automatisch
15 Sekunden nach dem Start und alle vier Stunden. Die Menüprüfung nutzt
denselben Squirrel.Mac-Feed. Die App fordert keinen Neustart an. Nach dem
Gespräch die App über „Telefonie beenden“ schließen und wieder öffnen.
Lokale Pilotversionen benötigen einmalig die signierte Erstinstallation.

1. Vor dem ersten Rollout den geprüften Pilotstand einschließlich Anmeldung
   und Mikrofon sicherstellen. Auf dem Mac mit Node 22+, Xcode und Developer
   ID Application ein Notarprofil über die interaktive Eingabe von
   `xcrun notarytool store-credentials neontrip-notary` einrichten.
   NEONTRIP_TEAM_ID auf die zugehörige Team-ID setzen.
2. Version in package.json und Lockfile pro Veröffentlichung erhöhen.
   `npm ci`, `node --test updates.test.cjs`, dann `npm run release:mac -- arm64`
   für Apple-Chips oder `npm run release:mac -- x64` für Intel ausführen.
3. Nur den Inhalt von dist/release-ARCH/ARCH/ veröffentlichen. Zuerst
   das unveränderliche ZIP unter https://ops.neontrip.de/telefonie/mac/ARCH/
   bereitstellen, dann nach Prüfung von Hash und Gatekeeper releases.json
   atomar ersetzen. ARCH durch arm64 bzw. x64 ersetzen. Der Pfad muss ohne
   Anmeldeumleitung erreichbar sein, das JSON ohne dauerhafte Zwischenspeicherung.
   Keine Zugangsdaten, Profile oder Sitzungen verteilen.
4. Vor Freigabe auf einem Test-Mac mit zwei signierten Versionen den Wechsel
   samt Telefonat, Beenden und erneutem Start testen. Das ZIP entpacken und
   die App in Programme kopieren. Pro Mac ein eigener OPS-Login, Telefonprofil,
   Mikrofon- und Mitteilungsfreigabe. Chrome bleibt parallel verfügbar.
