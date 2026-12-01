# Automatische interne Vergabevorbereitung

Stand: 2026-12-01. Lokal implementierter Release-Kandidat; weder veröffentlicht
noch an echten Aufträgen ausgeführt. Live-Basis bei Beginn: Ops
`34d9253ae2b2209395e95a95de9f9a4ae7cb0856`.

## Vertrag

- **Ziel:** Nach einem vollständigen erfolgreichen regulären Completed-Offers-Sync
  höchstens einen geeigneten Auftrag über die bestehende Produktionsprüfung vorbereiten.
  Mitarbeiterinnen öffnen den gespeicherten Prüfstand und entscheiden abschließend.
- **Nachbar:** Datenabgleich, Mismatch-Watchdog, bestehende Entwürfe und Entscheidungen,
  Zahlungsregeln, Dateisicherung und explizite Produktionsfreigabe bleiben erhalten.
  Eine abweichende menschliche Entscheidung braucht weiterhin keine Begründung.
- **Wirkung:** Nur interne `supplier_sales.metadata` werden geschrieben. Für die
  Vorbereitung werden gekaufte Designs, Quentin-Karte, Korrespondenz und Dokumente
  gelesen und über die bereits validierte KI-Auswertung geprüft. Keine Lieferantenzuweisung,
  Kartenänderung, Dateientfernung, Shopify-Tags, Kundenmail oder Produktionsfreigabe.
- **Systeme:** NEONTRIP Sales-Vergabe und eine zusätzliche Verzweigung des bestehenden
  Workflows `xFQTm4E7qw38C9cF`. Keine neue Queue, Tabelle, Migration oder Zeitplan.

## Auswahl und Schutz

`prepare_next_production_review` akzeptiert keine Sale-Auswahl, Menge, Lieferanten-
oder Freigabedaten. Der Server liest Kandidaten über stabile IDs und wählt höchstens
einen: `ready_to_assign`, `paid_confirmed`, Shopify `paid`, Offers-Verknüpfung,
Quentin-Empfehlung, noch kein zugewiesener Lieferant. Bestehende Prüfung/Entwurf,
Vorbereitungsversuch, Übergabe, manuelle Übergabe, angeforderte Änderung, externe
Lieferantentags und abgeschlossenes Fulfillment schließen die automatische Auswahl aus.
Die unveränderten Quellenprüfungen müssen anschließend zusätzlich bestehen.

Vor kostenpflichtiger KI-Arbeit wird der Versuch mit ID und Ablaufzeit per
optimistischer Zeilenversion reserviert. Manuelle und automatische Vorbereitung
verwenden denselben Schutz. Parallele Aufrufe können denselben Auftrag nicht gleichzeitig
neu vorbereiten. Der bestehende Sync erhält diese Metadaten auch bei Konflikten. Auch ältere Metadaten-Schreiber prüfen jetzt immer die gelesene Zeilenversion: Ein zwischen Lesen und Schreiben erstmals reservierter Versuch kann dadurch nicht verloren gehen.

Vor Speicherung werden Besitz des Versuchs, aktuelle Eignung, Bestellhash,
bestehende Review-ID und Übergabestatus erneut geprüft. Die Speicherung verwendet
die aktuelle Zeilenversion. Manuelle Neuvorbereitung gleicht vorhandene Entscheidungen
weiterhin über die bestehende Entwurfsmigration ab.

Ein automatischer Versuch hat ab Reservierung 150 Sekunden Zeitbudget; eine explizite
manuelle Vorbereitung erhält 180 Sekunden. Ablaufzeit und Abbruch verwenden jeweils
dasselbe Budget. Das bestehende Browserlimit wird nicht verlängert. Quellenabrufe einschließlich
Trello, Mail, Bildern und KI sowie die abschließenden Datenbankzugriffe erhalten den
gemeinsamen Abbruch. Die Kandidatensuche und Reservierung haben eigene begrenzte
Lesezeiten. Der bestehende Graph-Tokenabruf behält seine eigenen Zeitlimits. Das ist keine Garantie für eine gesamte HTTP-Laufzeit unter 150 Sekunden:
Auswahl, Reservierung, lokale PDF-Verarbeitung und Fehlerablage kommen hinzu. Der
Workflow beendet einen unbeantworteten Aufruf nach 180 Sekunden ohne Wiederholung.
Die Besitz- und Versionsprüfungen schützen auch bei unklarem Aufrufergebnis.

Bei Fehler bleibt der Zustand sichtbar; ein nicht bestätigter abgelaufener Versuch
wird beim Lesen als unterbrochen angezeigt. Der nächste reguläre Lauf versucht ihn
**nicht** erneut. Mitarbeiterinnen können den Stand laden und bewusst neu vorbereiten.
Auch das Öffnen des Panels wiederholt einen fehlgeschlagenen/unterbrochenen Versuch
nicht automatisch. Die bisherigen Entwürfe bleiben erhalten.

## Workflow-Kandidat und Veröffentlichung

Die geheimnisfreie Datei
`workflows/supplier-production-review-auto-preparation.patch.json` basiert auf der
gelesenen aktiven Version `bcdd0785-7beb-440c-b060-4d6f6f7b9304`.
Sie ergänzt drei Knoten hinter dem bestehenden Sync:

1. Nur `ok=true`, `status=synced`, `failed=0` und explizit vollständiger aktiver
   Shopify-Abgleich lassen die Vorbereitung starten.
2. Separater API-Aufruf für einen serverseitig bestimmten Kandidaten, ohne Retry.
3. Ein fachlicher Vorbereitungsfehler macht den Lauf sichtbar fehlerhaft; ein grüner
   HTTP-Status allein gilt nicht als Erfolg.

Die vorhandene Watchdog-Verbindung bleibt bestehen. Konfiguration, Geheimnisse,
Trigger, Aktivierung und alle bisherigen Knoten werden nicht verändert.

Erst nach Freigabe des exakten sauberen Commits und dieses Workflow-Umfangs:
Ops über `codex-predeploy ops` und `codex-safe-push-main` veröffentlichen und Deployment
prüfen. Danach Workflow vollständig neu lesen, aktive Version und bestehende
Verbindung mit der Patch-Voraussetzung vergleichen. Bei Drift stoppen und neu prüfen.
Vollständigen Zustand für Rückweg sicher erfassen, niemals Konfigurationsgeheimnisse
in Protokolle/Repository schreiben. Unmittelbar vor Änderung Version nochmals prüfen;
nachher vollständigen Diff auf ausschließlich drei neue Knoten und deren Verbindungen
prüfen. Keine Workflow-Kopie, kein zusätzlicher Trigger, keine manuelle Ausführung.

## Betriebsnachweis und Rückweg

Drei aufeinanderfolgende natürliche Läufe prüfen. Pro Lauf dokumentieren:
aktive Ops-/Workflow-Version, einzelne Trigger-Ausführung, vollständigen konfliktfreien
Sync, höchstens eine Vorbereitung und ihr fachliches Ergebnis. Datenbankseitig
Versuchs-ID, gespeicherte Review-ID, Quellenbezug und Blocker abgleichen. Bereits
vorhandene Entwürfe dürfen weder ersetzt noch bestätigt werden; bei unveränderten
Quellen dürfen Zahlung, Lieferant, Vergabestatus und Übergaben unverändert bleiben.
Kein Assignment Attempt, Kundenversand oder Trello-Schreibvorgang darf aus der
Vorbereitungsverzweigung entstehen. `idle` oder `skipped` belegt keinen vorbereiteten
Auftrag; mindestens ein tatsächlich gespeicherter geeigneter Prüfstand ist erforderlich.
Quellenfehler getrennt benennen und nicht als erfolgreiche Vorbereitung zählen.

Rückweg: zuerst nur die neue Verzweigung auf den gesicherten vorherigen Workflowstand
zurücknehmen; regulärer Sync und Watchdog bleiben aktiv. Bei Codefehler gezielten
Revert über das normale exakte Commit-Release-Gate. Interne Reviews/Versuchsmarker
nicht löschen; unsichere Versuche bleiben bewusst manuell prüfbar. Vor einem
Code-Revert laufende Vorbereitungen abklingen lassen. Keine irreversiblen
Produktions-/Kommunikationswirkungen sind Teil dieser Erweiterung.

## Quellenlücke außerhalb dieses ersten Schritts

Die lesende Bestandsprüfung vom 01.12. ergab fünf bezahlte Offers-Kandidaten ohne
Prüfstand. Das ist Auswahl-Eignung, kein Beleg, dass sämtliche externen Quellen bereits
lesbar sind oder die Vorbereitung bestehen wird. Shopify-only-Aufträge bleiben
ausgeschlossen: mehrere Neon-Bestellungen enthalten lediglich dasselbe generische
Checkout-Bild. Ein Bild-URL allein belegt dort kein gekauftes Design. Tischaufsteller
und Ausleger besitzen andere Konfigurator-Referenzen; deren tatsächliche Designbindung
muss vor einer gesonderten Erweiterung anhand der jeweiligen Quelle belegt werden.
Liefertermine oder Designzuordnungen werden nicht erfunden.

## Kleine Reparaturen aus der Gegenprüfung (01.12.2026)

Die erste Kandidatenprüfung fand drei Regressionen; die damalige Freigabeempfehlung
wurde zurückgenommen. Die Reparatur bleibt in den bestehenden Domänen-/UI-Pfaden:

- Ein laufender, fehlgeschlagener oder unterbrochener Vorbereitungsversuch verdeckt
  nicht mehr den Vergleich eines neueren gespeicherten Entwurfs mit eigenen Änderungen.
  Beide Entscheidungen bleiben möglich; Fehlerhinweis und Freigabesperre bleiben erhalten.
- Das bekannte Ergebnis einer AB-Mail wird vor der Sale-Projektion als bestehendes
  Ergebnisereignis abgelegt. Nur das Receipt-Feld wird mit aktuellen Metadaten zusammengeführt.
  Höchstens drei lokale Versionsversuche; der Versand wird niemals wiederholt. Ein nicht
  bestätigtes Ereignis wird bei Fehler nicht als sicher protokolliert bezeichnet.
- Manuelle Vorbereitung erhält die genannten 180 statt 150 Sekunden. Besitzer-,
  Bestell- und Versionsschutz bleiben auch bei Ablauf oder Übernahme unverändert.
- Nach zusätzlicher ausdrücklicher Freigabe wurden die beiden ebenfalls reproduzierten
  Ergebnisablage-Konflikte nach Design-Upload und Trello-Beschreibung genauso begrenzt
  korrigiert: nur jeweilige Ergebnisfelder auf aktuelle Metadaten ergänzen. Provideraktion
  nicht wiederholen. Eine inzwischen geänderte Kartenverknüpfung stoppt die Speicherung;
  sie wird nicht durch die alte Karte überschrieben. Bei drei Konflikten bleibt ein Fehler
  sichtbar. Ein späterer bewusster Neuversuch prüft vorhandenen Anhang/Beschreibung wie bisher.

Keine allgemeine Abschaltung von Konfliktprüfungen, keine neue Queue und kein erneuter
Versand bei unklarem Ergebnis. Die Workflow-Patchdatei bleibt unverändert und unappliziert.

## Lokaler Nachweis

Tests decken Erfolg, parallelen Start, KI-Fehler, zwischenzeitliche Vergabeänderung,
Ablaufzeit und übernehmenden anderen Versuch ab. Ausschlussfälle, API-Zugriffsgrenzen,
Erhalt der Metadaten im bestehenden 44-Zeilen-Sync-Test und Workflow-Gates sind
abgedeckt. Der vorhandene Headless-UI-Smoke prüft zusätzlich laufende/fehlgeschlagene
Vorbereitung ohne automatische Wiederholung und den bewussten manuellen Neustart;
alle API-Schreibwirkungen sind dabei gemockt. Konkrete Ergebnisse im Release-Bericht,
Betriebsnachweis erst nach Veröffentlichung über natürliche Läufe.

Ergebnis auf der nachgezogenen Main-Basis
`cbd4bdc333ce44b88f63de669bbb6dd8d23c403d`: vollständige Quote-Suite
1.986 Tests, davon 1.984 bestanden und zwei bestehende Skips; keine Fehler.
Deployment-Vertrag 8/8, Ops-Katalog 8/8, TypeScript und Produktions-Build bestanden.
Headless-UI-Smoke mit gemockten Schreibaufrufen bestanden, keine Konsolenfehler und
kein horizontaler Überlauf bei 390 px. Die Metadaten-Konflikte wurden zuerst rot
reproduziert und danach erfolgreich mitgeprüft. Die 151 Domänentests umfassen einmalige
und anhaltende Konflikte, unbekannte Ereignisablage, Kartenwechsel sowie manuelle
152-Sekunden-Vorbereitung gegenüber automatischem Abbruch und abgelaufenem/fremdem
Besitz. Der UI-Smoke prüft zusätzlich beide Entwurfsentscheidungen bei allen drei
problematischen Vorbereitungszuständen. Der Katalog wurde ausschließlich
für den geänderten Supplier-Sales-Vertrag und die geprüften Quellenfingerprints
aktualisiert. Noch keine Aussage über erfolgreiche echte KI-Vorbereitung im Betrieb.

Kritische Gegenprüfung: die erste Reservierung muss auch gegen bereits laufende
ältere Metadaten-Schreiber geschützt sein; der anfängliche Schutz nur bei bereits
vorhandenem Marker reichte nicht und wurde entsprechend korrigiert. Die Automatik
wurde bewusst auf belegte Offers-Quellen begrenzt. Die offene Shopify-Designbindung
wird nicht durch ein generisches Vorschaubild ersetzt. Laufzeit und externe Quellen
werden erst durch natürliche Läufe nach dem gesonderten Release-Gate belegt.
