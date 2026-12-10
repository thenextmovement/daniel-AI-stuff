# Sales-Vergabe Agent Handoff

Stand: 2026-07-21, verifiziert gegen Ops `origin/main` auf Commit `d3e14db4e1da447cf18ec0d328c63827f81bd9f1`.

## Evidenzstatus

- `[verifiziert]`: durch Datei, Test, Git-Historie oder einen ausdrücklich genannten Read-only-Check belegt.
- `[aus Git/Code abgeleitet]`: Schlussfolgerung aus vorhandenem Code; kein Beleg für den aktuellen Produktionszustand.
- `[nur aus Thread erinnert]`: im alten Arbeitschat berichtet, aber in dieser Übergabe nicht unabhängig bestätigt.
- `[offen]`: ungeklärt oder mit widersprüchlicher Evidenz.

## Aktueller Befund

- `[lokal repariert; Veröffentlichung offen, 2026-12-04]` Manuelle Übernahme akzeptiert die exakte Shopify-Konfigurator-Kennung für einen einzelnen aktuellen Artikel. Abweichende Request-IDs, Bestell-/Positions-IDs und Mehrfachartikel bleiben geschützt. [Vertrag und Nachweis](./PRODUCTION-REVIEW.md#konfigurator-kennung-bei-manueller-übernahme--04122026).

- `[lokal implementiert; Veröffentlichung offen, 2026-12-03]` Konfigurator-Aufträge einschließlich des am 04.12. belegten Artikelnamens „NEONTRIP Konfiguration“ übertragen keine Platzhalter als Approved Design. Reguläre Legacy-Uploads setzen ein gekauftes Design als Cover und lesen es zurück; bestehende geprüfte Cover-Auswahl bleibt erhalten. [Umfang und Nachweis](./PRODUCTION-REVIEW.md#konfigurator-platzhalter-und-titelbild--03122026).

- `[lokal implementiert und geprüft, Veröffentlichung offen, 2026-12-03]` Gewählte priorisierte Produktion/Lieferung aus dem angenommenen Angebots-Snapshot wird jetzt als Express mit unveränderten Liefertagen erkannt; Filter/Zähler und Vorauswahl neuer Reviews sind konsistent. Standard, abgewählte Positionen und bestehende gespeicherte Entwürfe bleiben erhalten. [Umfang und Nachweis](./REVIEW-CLARITY.md#priorisierte-produktion-als-express-erkennen--03122026).

- `[lokale Vorschau, Veröffentlichung ausdrücklich untersagt, 2026-12-03]` Kleine Folgekorrekturen: nächste Aufgabe vor dem Vergleich; ausdrücklich OFFEN-markierte Notizabsätze zuerst, vollständiger Originaltext aufklappbar, freie Notizen weiterhin sichtbar; Zeichnungsauswahl und Korrekturhinweis verständlicher. Keine geänderte Speicher-/Freigabelogik. [Vertrag und Grenzen](./REVIEW-CLARITY.md#kleine-verständlichkeitskorrekturen-vom-03122026).

- `[lokale Vorschau, Veröffentlichung ausdrücklich untersagt, 2026-12-03]` Folgeprüfung aus Mitarbeitersicht: vollständige Prüfnote sichtbar, keine doppelte Hinweise-Liste, direkter Sprung zum vorhandenen Lieferdatum, einzelne Dateiauswahlen nach einer Öffnung erreichbar und vollständiger Produktionstext/Dateistand/Produktionsliste in der Abschlussprüfung. Bestehende Speicher- und Freigabefunktionen unverändert. [Vertrag und Nachweis](./REVIEW-CLARITY.md#bedienbare-folge-vorschau-vom-03122026).

- `[lokale Vorschau, Veröffentlichung nicht beauftragt, 2026-12-02]` Weiter vereinfachte Anordnung: Bestellung/aktuelle Zeichnung direkt vergleichen; Produktionsangaben, Dateien und vollständige Prüfnote/Belege gruppiert. Notiz bleibt ausdrücklich angekündigt; keine automatische Zusammenfassung oder Entscheidung. [Umfang und Erhaltungsvertrag](./REVIEW-CLARITY.md#gruppierte-lokale-vorschau-vom-02122026).

- `[lokal implementiert; Veröffentlichung offen, 2026-12-02]` Minimalfix: vorhandene Prüfhinweise und vollständige interne Notiz direkt unter der Bestellung; aktuelle Zeichnung vor sonstigen Dateientscheidungen; eindeutige Bezeichnung der Pflichtliste. Speicher-/Freigabevertrag unverändert. [Umfang, Prüfung und Rückweg](./REVIEW-CLARITY.md#prüfhinweise-vor-dateiverwaltung--minimalfix-vom-02122026).

- `[lokal implementiert; Veröffentlichung offen, 2026-12-02]` Bestätigtes englisches Kartenschema: Update-Stichpunkte vor Additional Information und vollständigen Produktionsdaten. Inline-Sonderhinweise (z.B. doppelseitig), vorhandene Entscheidungen und manuelle Texte bleiben geschützt. [Vertrag und Rückweg](./PRODUCTION-REVIEW.md#englischer-produktionstext-reihenfolge-und-erhalt-2026-12-02).

- `[lokale Vorschau, Veröffentlichung nicht freigegeben, 2026-12-01]` Nach Mitarbeiterfeedback zum komplexen Prüfstand: gekaufte Ausführung und zu prüfende Zeichnung vorn; weitere PDFs, Bildsammlung und Produktionskartentext zunächst eingeklappt. Offene Fragen und unklare Zeichnungszuordnung bleiben sichtbar. Historische Kartenhinweise bleiben gebündelt. Nur offene Kartenentscheidungen können gemeinsam gesetzt werden; frühere Entscheidungen und manueller Textabgleich bleiben erhalten. [Umfang, Prüfung und Grenzen](./REVIEW-CLARITY.md).

- `[lokal repariert und geprüft; Veröffentlichung offen, 2026-12-01]` Die Gegenprüfung des Auto-Vorbereitungs-Kandidaten fand Regressionen bei Entwurfsvergleich, AB-Ergebnisablage und manuellem Zeitbudget sowie zwei ausdrücklich nachfreigegebene Trello-Ergebnisablagen. Diese sind im bestehenden Pfad korrigiert; Konfliktschutz und Provider-Idempotenz bleiben bestehen. Details und Nachweise: [Automatische Vorbereitung](./AUTO-PREPARATION.md). Der erste Kandidat darf nicht unverändert veröffentlicht werden; nur der neue geprüfte saubere Commit nach exakter Freigabe. Kein aktueller Betriebsnachweis für diese Erweiterung.

- `[lokal implementiert; Veröffentlichung offen, 2026-12-01]` Automatische interne Vorbereitung höchstens eines bezahlten Offers-/Quentin-Auftrags nach vollständigem regulärem Sync. Bestehende Entwürfe bleiben erhalten; Fehler werden sichtbar und nicht automatisch wiederholt; Menschen geben abschließend frei. [Vertrag, Workflow-Patch, Nachweise und Rückweg](./AUTO-PREPARATION.md).

- `[lokal implementiert; Veröffentlichung offen, 2026-12-01]` Der bestehende Completed-Offers-Sync erfasst verknüpfte offene Shopify-Sales vollständig über stabile IDs, bevor er sie nacheinander aktualisiert. Der bisherige Feed-/Batch-Wert begrenzt diese Runde nicht mehr auf die zuletzt geänderten Zeilen. Laufzeit-, Vollständigkeits- und Konfliktnachweis: [gezielter Sync-Fix](./ACTIVE-SYNC-COVERAGE.md). Keine neue Queue, Workflow- oder Datenbankänderung und keine automatische Produktionsfreigabe.

- [lokal implementiert; Veröffentlichung offen, 2026-11-12] KI-vorbereitete Quentin-Vergabe mit Mailvolltext-Abgleich, bestätigter Vorschau, privater Dateisicherung, Cover und abschließender Listenbewegung: [Vertrag, Betrieb und Nachweise](./PRODUCTION-REVIEW.md).
- `[lokal implementiert; Veröffentlichung offen, 2026-10-27]` Bei Leuchtschild-Positionen ohne gewähltes Wandmontageset zeigt die Kundenauswahl einen gelben Hinweis „Montage und Bohrungen mit dem Kunden klären“. Gewählte Drahtseil-/Deckenabhängesets ergänzen die Rückfrage, ob ausschließlich obere Bohrungen gewünscht sind. Grundlage sind die vorhandenen gekauften Positionen und normalisierten Auswahlmerkmale; abgewählte oder mengenlose Optionen zählen nicht. Reine Zubehör-/Lieferbestellungen erhalten keinen Hinweis. Der Hinweis setzt keine Bohrungsvorgabe, Vergabesperre oder persistente Bestätigung und löst keine Kundenkommunikation aus.
- `[lokal implementiert; Veröffentlichung offen, 2026-10-22]` Institutionsdomains erhalten eine abgeleitete Kennzeichnung für die bewusste Vergabe vor Zahlung. Bekannte Domains und unbestätigte Muster bleiben getrennt; Zahlung und Vergabefreigabe werden nicht automatisch geändert. Vertrag, Quellen und Tests: [Öffentliche Einrichtungen](./PUBLIC-INSTITUTIONS.md).
- `[verifiziert]` Die Sales-Vergabe ist im aktuellen Code keine reine Shopify-Liste. Angenommene Angebote werden direkt als `offer.completed` an die Ops-API übertragen; ein Offers-Pull und ein Shopify-Import dienen als Wiederherstellung beziehungsweise Fallback.
- `[verifiziert]` Die operative Vergabe und ihre Idempotenz werden in den Supabase-Tabellen `supplier_sales`, `supplier_sale_items`, `supplier_sale_events`, `supplier_assignment_attempts` und `supplier_payment_reminders` geführt. Trello ist nur Projektion.
- `[verifiziert]` Bezahlte offene Sales werden zuerst, unbezahlte Bestandskunden mit früher nachgewiesener Zahlung direkt danach und übrige aktive Sales anschließend sortiert.
- `[verifiziert]` Das offene 24-Stunden-Änderungsfenster blockiert die Vergabe nicht. Eine tatsächlich angeforderte und noch nicht quittierte Änderung blockiert sie serverseitig.
- `[verifiziert]` Die Standard-Tags lauten exakt `Quentin (noch bezahlen)` und `Saeid (schon bezahlt)`. Vorhandene Supplier-Tags und abgeschlossene Fulfillment-Status werden beim Shopify-Abgleich aus der aktiven Liste entfernt.
- `[verifiziert]` Kundenauswahl, Menge, Größe, Breite, Höhe, Farbe, Zuschnitt, Rückseite, Montage und Outdoor-Merkmale können aus dem gespeicherten `offer_snapshot` in der UI angezeigt werden, sofern die Quelldaten sie enthalten.
- `[im Repository verifiziert; Produktion offen]` Der Completed-Offers-Sync blockiert eine nachweislich unplausible historische Shopify-Order vor dem Merge, speichert einen datenschutzarmen Guard-Marker und liefert den internen Watchdog-Alarm pro Kandidat genau einmal. Der Sale bleibt unverknüpft und seine Angebotsdaten bleiben erhalten.
- `[verifiziert]` Fokussierte Tests, vollständige Quote-Test-Suite, TypeScript-Prüfung und Produktions-Build sind am Verifikationsstand grün. Der vorhandene UI-Smoke-Test ist wegen eines nicht deterministischen Filterwechsels rot; Details stehen in [VERIFICATION.md](./VERIFICATION.md).
- `[offen]` Der aktuelle produktive n8n-Aktivierungszustand, aktuelle Coolify-Variablen und ein echter End-to-End-Lauf mit Kundenmail und Trello-Projektion wurden in dieser Read-only-Übergabe nicht bestätigt.
- `[verifiziert]` Im Repository besteht ein Schema-/Code-Widerspruch bei neueren `supplier_sale_events.event_type`-Werten. Das kann Audit-Ereignisse unbemerkt verwerfen und ist vor weiterer Funktionsarbeit zu beheben.

## Einstieg

1. `[verifiziert]` Architektur, Datenflüsse und Einstiegspunkte: [SYSTEM-MAP.md](./SYSTEM-MAP.md)
2. `[verifiziert]` Festgelegte Geschäfts- und Architekturentscheidungen: [DECISIONS.md](./DECISIONS.md)
3. `[verifiziert]` Diagnose, Tests, Deploy-Gates und Rollback: [OPERATIONS.md](./OPERATIONS.md)
4. `[verifiziert]` Priorisierte Fehler, Risiken und offene Punkte: [KNOWN-ISSUES.md](./KNOWN-ISSUES.md)
5. `[verifiziert]` Reproduzierbare Belege und Testergebnisse: [VERIFICATION.md](./VERIFICATION.md)
6. `[verifiziert]` Maschinenlesbares Agentenmanifest: [agent.json](./agent.json)
7. Nativer Social-Studio-Bereich: [Oberfläche, Speicherung und Umstieg](../../operations/social-studio-navigation.md). Veröffentlichung und Laufzeitstatus anhand des dort beschriebenen Release-Gates prüfen.

## Nicht verhandelbare Grenzen

- `[verifiziert]` Neue Ops-Arbeit beginnt mit `codex-new-worktree ops <topic>`, nicht im alten Main-Checkout `/Users/danielklesse/Desktop/neontrip-ops-coolify`.
- `[verifiziert]` Vor jedem Ops-Deploy ist `codex-predeploy ops` Pflicht; deployt werden darf nur der dort ausgegebene Commit.
- `[verifiziert]` Ein Push auf `main` kann über `.github/workflows/deploy-coolify.yml` Produktion verändern und benötigt deshalb eine ausdrückliche Freigabe.
- `[verifiziert]` Keine produktiven n8n-, Supabase-, Shopify-, Trello-, Coolify- oder E-Mail-Mutationen ohne Backup, Diff, Rollback und explizite Zustimmung.
- `[verifiziert]` Keine Secrets lesen, protokollieren, dokumentieren oder committen. Nur Variablennamen dürfen in Runbooks stehen.
- `[verifiziert]` Keine ungeprüfte Kundenkommunikation; UI-Aktionen mit E-Mail- oder Produktionswirkung müssen bestätigt, validiert und idempotent sein.
- `[verifiziert]` Trello ist niemals Source of Truth.

## Scope dieser Übergabe

- `[verifiziert]` Dokumentiert sind Sales-Vergabe-UI, API und Domänenlogik, Offer-Annahme, Completed-Offers-/Shopify-Abgleich, Zahlungs- und Bestandskundenlogik, Supplier-Zuweisung, PDF/E-Mail-Pfade, Trello-Projektionen, statische n8n-Entwürfe, Tests, Migrationen und relevante Git-Historie.
- `[verifiziert]` Es wurden keine produktiven Daten, Secret-Werte oder personenbezogenen Live-Datensätze in dieses Paket übernommen.
- `[offen]` Behauptungen aus dem alten Chat, die nur über eingeloggte Produktionsoberflächen oder externe Systeme prüfbar wären, bleiben ausdrücklich als nicht verifiziert markiert.

## Versand: Hausnummern im Zusatzfeld (10.12.2026)

Lokal vorbereiteter, noch nicht veröffentlichter Kandidat: Im bestehenden Label-Claim werden eindeutige deutsche Hausnummern aus `address2` vor Browser-Start in die Bestell-Lieferstraße übernommen, mit privatem Vorab-Audit und bestätigtem Shopify-Readback. Keine Kundenstamm-/Rechnungsänderung und keine Wiederaufnahme alter Kaufversuche. Umfang, Tests und Rückweg: [Betriebsstandard](../../operations/dhl-dpd-arrival-labels-operating-standard.md#reparaturkandidat-10122026-hausnummer-im-adresszusatz).
