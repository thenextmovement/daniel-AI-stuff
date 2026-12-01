# Verständliche Prüfoberfläche — lokale Vorschau

Stand 01.12.2026. Nur lokal vorbereitet; keine Veröffentlichung dieser UI-Änderung.
Auslöser war ein realer Prüfstand mit einem gekauften Schild, fünf historischen
Karten-Textblöcken und 21 einzeln sichtbaren Dateien. Die bisherige Funktionsprüfung
hat die Überlastung bei diesem komplexen Fall nicht ausreichend erfasst.

## Vertrag

- Ziel: gekaufte Ausführung zuerst zeigen, zusätzliche Kartenhinweise zusammenfassen,
  Zeichnungsabweichungen sichtbar halten und Datei-Historie zugänglich bündeln.
- Nachbar: Speicherung, Revisionskonflikte, manuelle Textänderungen, Datei-/Coverwahl,
  Zahlungsprüfung und explizite Endfreigabe bleiben erhalten.
- Wirkung: nur vorhandene Entwurfsentscheidungen. Die gemeinsame Kartenentscheidung
  betrifft ausschließlich unentschiedene, eindeutig aus der Karte stammende
  preserve-card-instructions-Blöcke. Vorherige Entscheidungen bleiben bestehen.
  Manuell bearbeiteter Text bleibt erhalten und verlangt anschließend denselben
  expliziten Abgleich wie nach einer Einzelentscheidung. Keine neue Analyse oder
  automatische Verwerfung alter Angaben, keine Provideraktion durch Auswahl.
- Umfang: bestehendes production-review.tsx, vorhandener UI-Smoke, diese Dokumentation.
  API, Datenmodell, Analyse und Workflow bleiben unverändert.

Die fünf Sicherheitsblöcke werden als ein bedienbarer Prüfpunkt gezählt, ohne
serverseitige Einzelprüfungen zu entfernen. Die Einzelentscheidungen, Originale,
PDF-Begründungen, Bilddateien und Fehlernavigation bleiben aufklappbar verfügbar.
Das Einklappen erteilt keine Freigabe und ändert keinen gespeicherten Entwurf.

## Prüfung und Grenze

Der bestehende Headless-Smoke prüft weiter sämtliche bisherigen Szenarien und
zusätzlich einen komplexen historischen Prüfstand: sichtbare Bestellgrundlage,
gebündelte Historie, auffindbare Einzeldateien, Erhalt bereits getroffener Auswahl,
Speicherung/Neuladen und keine Freigabe durch Sammelentscheidung. Ein manueller
Kartentext wird nicht überschrieben; der Textabgleich bleibt erforderlich.
Desktop und 390-px-Ansicht wurden mit einer lokalen Kopie des gemeldeten Prüfstands
angesehen. Echte Mitarbeiterentwürfe wurden dabei nicht verändert; die lokale
Testkopie und Kundeninhalte werden nicht ins Repository übernommen.

Diese Vorschau verbessert die Bedienung. Sie beweist nicht automatisch, welche
älteren Hinweise inhaltlich veraltet sind, und bestätigt keine KI-PDF-Abweichung.
Eine weitere automatische Einordnung benötigt einen gesonderten fachlichen Nachweis.
Vor Veröffentlichung gelten weiterhin passende Checks und exakte Commit-Freigabe.
