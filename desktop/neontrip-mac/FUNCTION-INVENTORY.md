# OPS-Telefonie: Funktionsinventar für den Mac-Piloten

Stand: 11.12.2026. Dieses Inventar beschreibt den vorhandenen OPS-Code, den die
Electron-App über dieselbe geschützte Origin lädt. Es ist kein Nachweis, dass
alle Funktionen bereits mit echtem Audio abgenommen sind.

## Bereits im gemeinsamen OPS-Frontend enthalten

| Bereich | Aktueller Nachweis |
|---|---|
| Persönliche Telefonanmeldung | `phone-account.tsx`; persönliche Verbindung oder einmaliger Einrichtungscode, Geräteabmeldung, persönliche Anzeige und optionale Handy-Erreichbarkeit über `/api/ops/voice-phone`. |
| Eingehende Anrufe | `pilot-incoming.tsx`, `public/ops-incoming-sw.js`; Empfangsschalter, Push-/Polling-Anzeige, warme Melodie, Lautstärke/Stumm/Hörprobe, Annehmen, Ignorieren/Ablehnen und lokale Ausblendung. |
| Atomare Annahme | `src/app/api/ops/voice-phone/pilot/route.ts`; serverseitiger Claim mit Mitarbeiter-/Gerätebindung und bestehender Konkurrenzsperre. Die App führt keine eigene Annahmelogik ein. |
| Eingangszuordnung | `IncomingCustomer` in `pilot-incoming.tsx`; optionale Kundensuche und Zuordnung nach Annahme, Mehrdeutigkeiten bleiben auswählbar. |
| Ausgehende Telefonie | `pilot-phone.tsx`; Mikrofonfreigabe, SIP.js über den bestehenden OPS-Gateway, Aufbau, Freiton, Gesprächsdauer, Stummschaltung über den vorhandenen Telefonweg und Auflegen. |
| Freies Wählen | `phone-central.tsx`, `pilot-phone.tsx`; vollständige Telefonnummer normalisieren/prüfen, optionaler Kunde, serverseitig getrennte freie Anrufphase. |
| Kunden-/Vorgangsansicht | `phone-central.tsx`; paginierte Kundensuche, Auswahl, Kundenkontext, Vorgangsauswahl bei mehreren Treffern, Nummernauswahl und Links. |
| Gesprächsbegleitung | `live-call-copilot.tsx`, `call-notes.tsx`, `phone-transcript-panel.tsx`; bestehende Gesprächsnotizen, Transkript-/Aufzeichnungsfunktionen und serverseitige Berechtigungsprüfungen bleiben im OPS-Frontend. |
| Nach Gespräch | `post-call-review.tsx`, `voice-history-panel.tsx`, `voice-assisted-summary.ts`; Ergebnis-/Nachgesprächsbereich, Historie und vorhandene serverseitige Speicherung. |
| Weitere Telefoniepanels | `placetel-call-button.tsx`, `phone-ai-calls-panel.tsx`, `phone-transfer-panel.tsx`, `phone-mobile-setup.tsx`; vorhandene Placetel-/KI-/Weitergabe-/Mobilpfade werden nicht durch die Shell kopiert oder neu verdrahtet. |
| Einstellungen | `ringtone-controls.tsx`, `phone-account.tsx`; gerätebezogene Klang-/Lautstärkeeinstellung wird von gemeinsamem Konto- und Kundenzustand getrennt gehalten. |

## App-spezifische Ergänzung

- `main.cjs` lädt ausschließlich `https://ops.neontrip.de` (plus den
  Cloudflare-Access-Team-Suffix für den Login) und nutzt eine eigene persistente
  Electron-Session. Chrome-Cookies oder Secrets werden nicht kopiert.
- Schließen blendet das Fenster aus. Der Renderer und damit die bestehende
  Telefonieverbindung bleiben aktiv, bis im Menü `Telefonie beenden` gewählt
  wird oder das Betriebssystem die App tatsächlich beendet.
- Die Electron-Shell gibt dem Remote-Renderer nur eine schreibgeschützte
  Plattformkennung. Sie öffnet keine Datenbank, keinen Provider-Adminzugang und
  keine MCP-Verbindung.

## Noch nicht durch diesen Build bewiesen

Echtes Zwei-Wege-Audio, AirPods-/Mikrofonwechsel, Schlaf-/Aufwachverhalten,
Chrome-und-App-Konkurrenzannahme, bidirektionale Live-Aktualisierung in zwei
geöffneten Oberflächen, Gerätewiderruf während eines Gesprächs sowie
Signierung/Notarisierung müssen mit Rahim und ausschließlich dessen eigener
Nummer bzw. synthetischen Testfällen geprüft werden. Der Build allein ist kein
Funktionsgleichheits- oder Audioqualitätsnachweis.
