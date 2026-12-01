# Vollständiger aktiver Shopify-Abgleich

Stand 2026-12-01: lokal vorbereitet, **nicht veröffentlicht**. NEONTRIP; keine anderen Geschäftsbereiche geändert.

## Befund und Vertrag

Die lesende Produktionsprüfung fand 39 offene verknüpfte Sales. Der bestehende Zehn-Minuten-Sync mit `limit=20` wählte zuerst eine bereits zugeordnete Zeile mit nicht synchronisiertem Tagstatus, danach 19 offene Zeilen. Durch `updated_at.desc` erneuerte er dieselben Kandidaten; 20 offene Zeilen kamen nicht mehr zum Zuge. Alle 20 waren vorhanden, zehn bezahlt und zehn unbezahlt. Ihr direkt geprüfter Zahlungs- und Positionsstand war noch korrekt; der Aktualisierungsweg war trotzdem unvollständig.

- **Ziel:** `sync_completed_offers` prüft alle aktuell ermittelten verknüpften offenen Shopify-Sales und die bisher berechtigten zugeordneten Kandidaten. Der Offers-Feed-Wert begrenzt dort nur die Leseseitengröße, nicht die Gesamtzahl.
- **Nachbar:** Unverknüpfter Referenzabgleich, 90-Tage-Import, Offers-Feed-Limit, Storno-/Ersatzregeln, Supplier-/Zahlungsentscheidungen und Entwurfsrevisionen bleiben erhalten. Die separate Aktion `sync_shopify_supplier_tags` behält ihre bisherige begrenzte Auswahl.
- **Wirkung:** Nur der bestehende Shopify-zu-Ops-Merge aktualisiert Zeile und Positionen. Keine neue Sales-Anlage durch diesen Teilpfad, Shopify-Mutation, Nachricht oder Produktionsfreigabe.
- **Dateien:** `src/lib/ops/supplier-sales.ts`, bestehende Tests in `tests/quotes/supplier-sales.test.ts`, dieses Dokument und der Handoff-Einstieg. Kein Schema, neuer Dienst oder zusätzlicher Workflow.

## Umsetzung

Die vollständige Runde liest beide bestehenden Kandidatengruppen vor dem ersten Merge mit `id.asc` und anschließend `id > letzter Cursor`. Auch eine kürzere Antwortseite gilt noch nicht als vollständiger Abschluss; erst die leere Folgeseite beendet den Scan. Jede Seite ist auf den vorhandenen Wert (maximal 100) begrenzt. Ein 25-Sekunden-Lesetimeout pro Gruppe, nicht fortschreitende IDs oder doppelte Kandidaten über Gruppengrenzen brechen die Ermittlung erkennbar ab, bevor dieser Teilpfad schreibt.

Danach werden die Kandidaten nacheinander mit dem unveränderten `id + updated_at`-Vergleich aktualisiert. Eine Mitarbeiteränderung während der Shopify-Abfrage führt zu einem Konflikt; keine blinde Wiederholung mit altem Inhalt. Ein einzelner fehlgeschlagener Datensatz verhindert nicht die Prüfung der weiteren Kandidaten. Eine fehlende oder ungültige Order sowie ein leeres Shopify-Ergebnis sind konkrete Fehler, kein stiller Erfolg; diese Fehlerkennzeichnung gilt auch im separaten Tag-Sync.

Die Antwort `sources.activeShopifyRows` ergänzt `candidates`, `remaining` und `truncated`. `checked` zählt tatsächlich begonnene Kandidaten; `upserted` erfolgreiche Merges, `failed` die gemeldeten Fehler einschließlich unvollständiger Verarbeitung. Bei gescheiterter Kandidatenermittlung sind Gesamtzahlen unbekannt (technisch 0), **`truncated=true` und der Fehler sind maßgeblich**, nicht eine angenommene leere Liste.

## Laufzeitgrenze und verbleibende Grenzen

Die aktuelle produktive Workflow-Version `bcdd0785-7beb-440c-b060-4d6f6f7b9304` wurde vor Umsetzung erneut gelesen: aktiv, HTTP-Timeout **180 Sekunden**, keine HTTP-Wiederholung. Das Repository-Draft-Artefakt enthält einen anderen historischen Timeout und wurde nicht als Live-Konfiguration verwendet oder verändert.

Ab zwei Minuten seit Start von `sync_completed_offers` beginnt dieser Teilpfad keinen weiteren Datensatz. Ein bereits begonnener Merge wird zu Ende geführt; danach meldet die Antwort Restzahl und `truncated=true` als Fehler/Teilergebnis. Das lässt Abstand zum 180-Sekunden-Aufruf, ist **keine harte Gesamtlaufzeitgarantie**: vorgelagerte Arbeit, ein laufender Schreibvorgang oder die unveränderte Prüfung unverknüpfter Zeilen können länger dauern. Kein Produktionsschreibvorgang wird wegen dieser Grenze mitten in der Positionsersetzung abgebrochen.

Das Zeitbudget ist ein erkennbarer Stopp, **keine dauerhafte Umlaufposition**. Tritt es im realen Bestand auf, ist die Abnahme nicht bestanden; die Verarbeitung muss anhand des konkreten Laufzeitbefunds neu bewertet werden. Es wird keine vollständige Abdeckung behauptet und keine Queue oder neue Persistenz improvisiert. Neue Kandidaten nach der Ermittlung bzw. Zustandswechsel während der Prüfung werden beim nächsten natürlichen Lauf erfasst. Eine über mehrere Aufrufe konsistente Datenbanktransaktion wird nicht behauptet.

Die vorhandene getrennte DELETE-/INSERT-Positionsersetzung bleibt eine bekannte Grenze. Dieser Fix erweitert keine Retry-Semantik und löst keine Migration aus. Bei einem Positionsschreibfehler wird der Datensatz nicht als erfolgreich gezählt; kanonischer Zeilen-/Positionsabgleich gehört zur Live-Abnahme.

## Verifikation und Veröffentlichung

Gezielte lokale Regression: 44 Kandidaten trotz `limit=20`, Antwortseiten mit höchstens sieben Zeilen, vollständige Ermittlung vor Änderungen der Sortierzeitstempel, keine doppelten IDs. Separate Gegenfälle: gleichzeitig geänderter Mitarbeiterentwurf, nicht gefundene Shopify-Order, Zeitbudget, nicht fortschreitende Seite, Fehler beim Lesen einer späteren Seite. Keine externen Schreibziele in diesen Tests; Bestand/Positionen und ausgeschlossene Aufträge werden geprüft. Vorhandene Storno-, Ersatzimport-, Zahlungs- und separate Tag-Sync-Tests bleiben verbindlich.

Lokale Verifikation am 2026-12-01 abgeschlossen: fokussierte Auswahl 13/13 bestanden; vollständige Quote-Suite 1.959 bestanden, 2 übersprungen, 0 fehlgeschlagen; Deployment-Tests 8/8 bestanden; Produktionsbuild, Typprüfung und Diff-Prüfung bestanden. Die neue Regression scheitert mit der unveränderten Baseline in allen fünf Testszenarien und besteht mit der Reparatur. Die Baseline wurde ausschließlich lokal für diesen Nachweis eingesetzt und anschließend vollständig wiederhergestellt.

Kein UI-Verhalten geändert; der datenbezogene Vertrag wird an den bestehenden API-/Domänentests geprüft, kein künstlicher produktiver UI-Schreibtest. Vor Veröffentlichung exakten sauberen Commit freigeben lassen und `codex-predeploy ops`/`codex-safe-push-main` verwenden. Der Nutzerauftrag zur Vorbereitung ist keine Freigabe einer noch unbekannten Commit-SHA. Natürliche Läufe des neuen Codes sind erst nach Veröffentlichung prüfbar und noch nicht belegt.

Nach genehmigter Veröffentlichung drei natürliche Termine prüfen: ein Start, vollständiger Scan ohne Rest, `synced` und 0 Fehler; anschließend vorher/nachher ermittelte Kandidaten-IDs und erhaltene Entwurfsstände kanonisch abgleichen. Für den heutigen Bestand 39 offene plus ein berechtigter bereits zugeordneter Kandidat; die tatsächliche Abnahme passt die Erwartung an belegte natürliche Geschäftsänderungen an. Keine manuellen Importe oder Auftragsfreigaben als Test.

Rückweg: gezielter Revert dieses Commits über dieselben Release-Gates; keine Entwürfe, Aufträge oder Positionen zurücksetzen. Der Rückweg stellt auch die bekannte begrenzte Auswahl wieder her. Die bereits separat reparierte n8n-Zeitgeberregistrierung bleibt unverändert. Spätere automatische KI-Vorbereitung und Freigabe-UI sind nicht Bestandteil dieses Commits.
