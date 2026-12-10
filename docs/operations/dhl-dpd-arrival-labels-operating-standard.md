# Betriebsstandard — DHL-Eingänge und DPD-Etiketten

Version: 1.3, Acryl-Zusatzpaket als Release-Kandidat ergänzt am 24.09.2026; noch nicht produktiv aktiviert.

Status: verbindliche Safety-Baseline. Produktive EasyDPD-Käufe und Drucke sind nur hinter den dokumentierten Schreib-, Audit-, Idempotenz- und Aktivierungsgates zulässig.

Implementierungsstand 23.07.2026: Der vorgesehene lokale Browserpfad ist die [Existing-Chrome-Bridge](easydpd-existing-chrome-bridge-2026-07-23.md). Sie verwendet ausschließlich einen bereits geöffneten, angemeldeten easyDPD-Auftragstab im normalen Chrome-Profil. Ohne diesen Tab wird kein Auftrag reserviert; ein neues Fenster oder separates Profil wird nicht automatisch geöffnet. Die Live-Freigabe bleibt an die dokumentierten Canary-Gates gebunden.

## Quellen und Entscheidungsgrenze

- Outlook liefert DHL-Express-Zustellmeldungen und die vollständige DHL-Sendungsnummer, aber keine eigenständige Freigabe für einen neuen Labelkauf oder Druck.
- Shopify und die persistierte Ops-Datenbank sind die fachlichen Quellen für Bestellung, Adresse, Hinweise, Fulfillment, vorhandene Sendungen und Idempotenz.
- Trello ist Projektion und deterministischer Eingangskanal. Nur die aktuelle Mitgliedschaft in der exakt freigegebenen Quentin-Liste `Sign SHIPPED (NEON TRIP)` bei aktiviertem Trigger darf einen neuen Fall zur Labelerstellung freigeben, wenn der Kartentitel mit genau einer zusammenhängenden zehnstelligen DHL-Express-Nummer endet. `Create Invoice (With Tracking)` und alle anderen Listen sind keine Druckauslöser, auch nicht zusammen mit einer DHL-Mail. Erst der persistierte Datenbankfall darf nach allen Shopify-, Existing-Label-, Produkt- und Idempotenzprüfungen Kauf und Druck freigeben.
- EasyDPD muss vor jedem zukünftigen Kauf gegen vorhandene Labels abgeglichen werden.
- Die KI darf Fälle lesen, zusammenfassen und zur Prüfung vorschlagen. Nur deterministische Regeln dürfen Kauf, Download und Druck freigeben.

## Voraussetzungen für einen automatisierbaren Standardfall

Alle folgenden Bedingungen müssen gleichzeitig erfüllt sein:

1. Die Karte liegt aktuell in `Sign SHIPPED (NEON TRIP)` auf dem freigegebenen Quentin-Board, der Trigger ist aktiviert und der Titel endet mit genau zehn DHL-Ziffern. Eine DHL-Mail allein genügt nicht; vor diesem Listenstatus wird kein neuer Kauf- oder Druckauftrag angelegt.
2. Genau eine Trello-Karte enthält die vollständige DHL-Nummer. Ein Treffer nur über die letzten vier oder sechs Ziffern ist verboten.
3. Genau eine Shopify-Bestellung ist über die explizite Bestellnummer oder einen eindeutigen, geprüften Abgleich zugeordnet.
4. Shopify enthält entweder keine Notiz, ausschließlich das freigegebene vierzeilige NEONTRIP-Angebotsformat oder eine einzelne interne UUID ohne menschlichen Hinweistext. Zusatzfelder entsprechen exakt dem freigegebenen Schema.
5. Es gibt keinen Hinweis auf Abholung, Ladenlokal, Selbstabholung, Sonderwunsch oder widersprüchliche Versandart.
6. Lieferland, vollständige Lieferadresse, Versandklasse und freigegebenes DPD-Produkt sind eindeutig.
7. Es existiert weder in Shopify noch in der Ops-Datenbank oder bei EasyDPD bereits eine zweite Sendung, die einen erneuten Kauf verbietet.
8. Die vollständige Idempotenzkennung `Shopify-Order-ID + vollständige DHL-Nummer` ist noch nicht verarbeitet.

Der Shopify-Zahlungsstatus ist ausdrücklich nur Audit-Information. `pending`, `authorized`, `partially_paid`, `unknown` oder ein anderer offener Zahlungszustand sind allein kein Stopper: Wenn eine DHL-Eingangsmeldung eindeutig einem ansonsten freigegebenen Standardfall zugeordnet ist, darf die Versandvorbereitung unabhängig vom Zahlungseingang fortgesetzt werden. Alle übrigen Stopper gelten unverändert.

Fehlt eine Bedingung oder widersprechen sich Quellen, ist der Fall manuell.

## Sign-SHIPPED-Soforttrigger und Sign-Arrived-Grenze

- Der Sign-SHIPPED-Trigger setzt den Zustellstatus auf `unknown`; eine Zustell- oder Auslieferungsmeldung ist für Labelkauf und A6-Druck nicht erforderlich.
- Der Titel-Suffix ist nur der Eingang. Vollständige Trello-, Shopify-, Existing-Label-, Produkt-, Ziel- und Notizprüfungen bleiben verpflichtend.
- Das A6-Label wird unverändert mit den letzten sechs Ziffern der vollständigen DHL-Nummer annotiert.
- `Sign Arrived` bleibt strikt getrennt: Die Karte darf erst nach `delivered_today`, bestätigtem Labeldruck und Archivierung aller exakt zugehörigen Outlook-Mails verschoben werden.
- Der Trigger besitzt eine explizite Aktivierung. Maßgeblich ist die aktuelle Listenmitgliedschaft, nicht `dateLastActivity`; wiederholte Läufe bleiben durch bestehende Label- und Idempotenzprüfungen geschützt.
- Bereits behandelte Fälle behalten auch außerhalb von `Sign SHIPPED` den nachgelagerten Zustell- und Mailabgleich. Sie werden ausschließlich als `existing_label` verarbeitet und erlauben keinen erneuten Kauf oder Druck.

## Ziellandregel ab Release dieses Kandidaten (Auftrag 12.10.2026)

Automatischer Labelkauf und Druck bleiben ausschliesslich fuer Deutschland erlaubt. Alle anderen Lieferlaender, einschliesslich Oesterreich, restlicher EU und Schweiz, sowie deren Lieferscheine werden vorerst manuell bearbeitet. Die Regel wird sowohl bei der Vorbereitung als auch unmittelbar vor Kauf-/Druckdispatch anhand der frisch per Shopify-API gelesenen Lieferadresse geprueft. Bestehende Sondergebiets-, Abhol- und Sonderhinweissperren bleiben bestehen; Abschlussquittungen bereits gestarteter Drucke werden weiterhin erfasst. Der HP wird nicht umgestellt.

## Harte Stopper

Ohne Kauf, Download oder Druck in die manuelle Prüfung gehen:

- unvollständige Endziffern, mehr oder weniger als zehn Ziffern am Trello-Titelende oder eine nicht vollständig belegte DHL-Nummer;
- keine, mehrere oder widersprüchliche Trello-/Shopify-Zuordnungen;
- Trello-Listen mit manueller Bedeutung, insbesondere `Problem with Sign`, `Problem mit Schild`, `Manual Review`, `Manuelle Prüfung` oder `Sonderfälle`;
- Shopify-Hinweise wie `Abholer`, `Ladenlokal`, `holt ab`, `Selbstabholung`, `vor Ort` oder sonstiger menschlicher Text außerhalb des Standardformats;
- bereits erfüllte Bestellung, altes Versandtracking, Ersatz-, Reklamations- oder Nachlieferungsfall, solange kein aktuelles und unbenutztes Label für genau diesen Eingang belegt ist;
- vollständig erstattete, stornierte oder abgelaufene Shopify-Bestellung (`refunded`, `voided`, `expired`); diese Zustände sind keine bloß offene Zahlung;
- Schweiz, sonstiges Nicht-EU-Land, fehlendes Land oder bekannte EU-Zoll-/Umsatzsteuer-Sondergebiete;
- alle EU-Lieferlaender ausserhalb Deutschlands, unabhaengig von Adresse, Produktfreigabe oder bereits gedrucktem Lieferschein;
- ein A4-Lieferschein, der nicht ausdrücklich an den separaten HP-Bürodrucker statt an den Brother-Etikettendrucker geroutet ist;
- Express-/Eilanforderung ohne exakt freigegebene Produktzuordnung;
- der Dimmer-Sonderfall `100 pieces single color dimmers` ohne erwartete Shopify-Bestellung;
- jede technische Ungewissheit nach einer externen Schreib- oder Druckgrenze.

Ein offener Shopify-Zahlungsstatus gehört nicht zu den harten Stoppern und darf nicht als Ersatz für eine der oben genannten Sicherheitsprüfungen verwendet werden. Rückabgewickelte oder beendete Bestellungen bleiben davon ausdrücklich ausgenommen.

Die Trello-Listensperre ist ausschließlich ein zusätzlicher Stopper. Ein Wechsel in eine normale Liste ist keine Freigabe, solange Shopify, Datenbank und EasyDPD nicht ebenfalls alle Bedingungen erfüllen.

## Vorhandene und alte Labels

Freigabe 24.11.2026: Ein bereits gedrucktes Label derselben Sendung darf automatisch erneut gedruckt werden. Für einen noch nicht abgearbeiteten Eingang mit genau einem erfolgreichen DPD-Fulfillment wird ausschließlich das dazu passende einzelne EasyDPD-PDF heruntergeladen, geprüft, annotiert und einmal in die vorhandene Druckqueue gestellt. Es erfolgt kein Carrier-Kauf und keine Fehlermail allein wegen des vorhandenen Labels. Erledigte Eingänge werden durch wiederholte Prüfungen nicht erneut gedruckt. Ersatzlieferungen und mehrdeutige/fehlende PDFs bleiben ausgenommen. Diese Freigabe ersetzt für diesen eindeutig belegten Nachdruck die folgende frühere manuelle Freigaberegel.

`existing_label` bedeutet zunächst nur: kein zweites Carrier-Label kaufen.

Ein vorhandenes Tracking allein erlaubt keinen automatischen Download oder Druck. Vor dem manuellen Verwenden muss belegt sein, dass das Label aktuell, für genau diesen DHL-Eingang bestimmt und noch verwendbar ist. Ein bereits für den ursprünglichen Kundenversand benutztes oder zeitlich nicht zuordenbares Label darf niemals für eine Ersatz- oder Nachlieferung wiederverwendet werden. Bei Zweifel bleibt der Fall manuell.

Der geschützte Referenzfall `#NEONT4498` / DHL `2619113486` / DPD `01476817678011` ist ein dokumentierter Einzelfall: Das am selben Tag im EasyDPD-Archiv bestätigte Label wurde geprüft, mit `113486` ergänzt und genau einmal gedruckt. Daraus entsteht keine allgemeine Wiederverwendungsfreigabe.

## Sechs-Ziffern-Regel

- Auf dem finalen A6-Label stehen ausschließlich die letzten sechs Ziffern der vollständigen DHL-Nummer.
- Führende Nullen bleiben erhalten.
- Die vollständige DHL-Nummer bleibt Identität, Abgleichs- und Idempotenzschlüssel.
- Vier Ziffern sind verboten, weil am 20.07.2026 bereits zwei verschiedene DHL-Nummern auf `5500` endeten.
- Vor dem Druck werden A6-Format, Schutzflächen, SHA-256 und die unveränderte Lesbarkeit der vorhandenen Barcodes geprüft.

## Freigegebene Funktionsänderung: Acryl-Zusatzpaket (Release-Kandidat)

Nach gesonderter Freigabe und Veröffentlichung des geprüften Commits gilt diese eng begrenzte Ausnahme zur Ein-Label- und Sechs-Ziffern-Regel:

- Enthält ein **neu geplanter** Shopify-Schildversand den Artikel `Acryl LED-Tischgerät` mit positiver Stückzahl, wird genau ein zusätzliches kostenpflichtiges DPD-Paket **pro Shopify-Bestellung** geplant. Bindestrich/Leerzeichen, Unicode-Dash und Groß-/Kleinschreibung werden normalisiert; Teiltreffer oder andere Artikel lösen nichts aus. Auch mehrere Stück erzeugen nur das eine angeforderte Zusatzpaket.
- Das Zusatzpaket erbt Standard/Express-Produkt und die Preisgrenze von maximal 15 EUR je Label. Es hat eine eigene DPD-Sendungsnummer, eigene Artefakte und einen eigenen CUPS-Drucknachweis.
- Auf seinem A6-Etikett steht anstelle der sechs DHL-Ziffern exakt `Acryl LED-Tischgerät`, nötigenfalls zweizeilig im bestehenden geschützten Aufdruckbereich. Das Hauptlabel bleibt unverändert.
- Die Bridge darf es erst nach bestätigtem Hauptdruck und nur mit passender Build-/Paket-Unterstützung reservieren. Als History-Ausnahme ist ausschließlich genau das persistierte Hauptlabel zulässig. Eine fremde/weitere Sendung, fehlende Zuordnung oder Unsicherheit bleibt gesperrt. Eine Recovery lädt ausschließlich das neue Label herunter, niemals das Hauptlabel erneut.
- Die bestehende Bestell-, Sign-SHIPPED-, EU-Lieferschein-, Notiz- und Versandsperre gilt weiterhin. Alte Bestellungen werden nicht rückwirkend nachgebucht. Outlook-Archivierung und Trello-Abschluss warten auf beide bestätigten Drucke.

Implementierung, Prüfbelege und Release-/Rollback-Reihenfolge: [Acryl-Zusatzpaket](arrival-acryl-second-label-2026-09-24.md).

## Verbindliche Druckertrennung

- A6-/4x6-Versandetiketten gehen ausschließlich an `Brother_QL_1110NWB` (`shipping-a6`).
- Preisfreie A4-Lieferscheine gehen ausschließlich an `HP_Color_LaserJet_Pro_MFP_3302` (`shipping-a4-delivery-note`, Medium `A4`).
- Beide Drucker werden pro Auftrag ausdrücklich ausgewählt; der Systemstandarddrucker darf nie die Zuordnung bestimmen.
- Sind beide logischen Schlüssel identisch, fehlt eine Queue oder ist A4 nicht bestätigt, bleibt der EU-Fall ohne Labelkauf in manueller Prüfung.
- Eine Änderung der physischen Zuordnung erfordert erneut einen beaufsichtigten Zwei-Drucker-Test.

## Manueller Klärungsweg

1. Fall ohne Carrier- oder Druckseiteneffekt sperren.
2. Eine idempotente interne Prüfmeldung an `info@neontrip.de` erstellen. Sie nennt DHL-Nummer, Grund, Trello-Link und – wenn eindeutig vorhanden – den vertrauenswürdigen Shopify-Admin-Link. Es geht keine Nachricht an Kunden.
3. Ein Mensch entscheidet getrennt über Zuordnung, Ersatz-/Nachlieferung, neues Label, vorhandenes aktuelles Label oder Abschluss ohne Versand.
4. Vor einem manuellen Druck Labelherkunft, Nutzbarkeit, Sechs-Ziffern-Zusatz und PDF-/Barcode-QA dokumentieren.
5. Ein unsicherer CUPS-Status wird physisch und in der CUPS-Historie geprüft. Es gibt keinen automatischen Nachdruck.

## Audit, Wiederholung und Rollback

- Jeder Lauf protokolliert Fallstatus, Gründe, vollständige Idempotenzkennung, Artefakt-Prüfsummen und externe Job-IDs.
- Wiederholte Läufe müssen dieselben Entscheidungen und Schlüssel erzeugen und dürfen keine zweite Prüfmail, keinen zweiten Kauf und keinen zweiten Druck erzeugen.
- Operativer Rollback: `arrival_label_trello_trigger_settings.enabled=false` setzen, n8n-Workflows deaktivieren, beide Print-Worker stoppen, `ARRIVAL_LABEL_WRITES_ENABLED=false` setzen und den vorher freigegebenen Ops-Commit wiederherstellen.
- Auditdaten werden beim Rollback bewahrt. Unsichere Käufe oder Druckjobs werden nicht automatisch storniert, wiederholt oder gelöscht.

Der konkrete manuelle Batch vom 20.07.2026 ist in [dhl-dpd-arrival-labels-manual-batch-2026-07-20.md](dhl-dpd-arrival-labels-manual-batch-2026-07-20.md) festgehalten.

## Aktualisierung vom 07.10.2026: frische Shopify-Prüfung und Tischgerät-Aufdruck

Release-Kandidat, noch nicht produktiv: Vor `dispatching` für jeden Browserkauf und jeden A6-/A4-Druck wird die zugehörige Bestellung anhand ihrer unveränderlichen Shopify-ID direkt aus `galaxybuzzdk.myshopify.com` gelesen. Eine nicht vollständig belegte Antwort erlaubt keinen Dispatch. Menschliche Sonderhinweise und Abholung werden mit der bestehenden Shopify-Regel geprüft; erlaubte Angebotsmetadaten und interne UUIDs bleiben erlaubt. Ein Acryl-Tischgerät als Artikel allein ist kein Sperrgrund.

Eine neue Sperre hält den reservierten Auftrag und den Fall atomar auf `manual_review`, protokolliert `shopify_dispatch_held` einmal pro Auftrag und verändert keine vorhandenen Kauf-/Druckbelege. Die private Leo-Kontrolle kann den neuen Zustand erkennen; dieser Patch sendet selbst keine E-Mail oder WhatsApp-Nachricht. Der bisherige Worker darf die belegte Shopify-Sperre quittieren und seinen lokalen Auftragsslot freigeben, ohne die Datenbanksperre zurückzusetzen. Nach bereits erfolgtem Dispatch bleiben Abschlussquittungen unverändert verarbeitbar. Der Zeitpunkt der Shopify-Abfrage und der externe Kauf/Druck sind keine gemeinsame Transaktion; spätere Änderungen benötigen weiterhin eine manuelle Behandlung.

Beim Acryl-Zusatzpaket wird die bestehende zweite, gesondert zugeordnete DPD-Buchung beibehalten. Hauptlabel: sechs DHL-Endziffern. Zusatzlabel: dieselben sechs Ziffern gefolgt von `(Tischgerät)`, bei schmaler Druckfläche zweizeilig. Alte Labels werden nicht nachträglich erneut gebucht oder gedruckt.

Geprüft: 132 betroffene Node-Tests; TypeScript ohne Fehler; isolierte PostgreSQL-16-Fixture mit realen Arrival-Migrationen und zwei vollständigen, simulierten Kauf-/CUPS-Ketten, deduplizierten Sperren und Schutz vor Rücksetzen nach Dispatch. Zwei synthetische, klar als TEST gekennzeichnete A6-PDFs über den bestehenden CUPS-Adapter auf Rahims Brother gesendet; CUPS-Abschlussbelege `Brother_QL_1110NWB-88` und `Brother_QL_1110NWB-89`, 07.10.2026 14:14 Europe/Berlin. Kein Carrier-Kauf, kein Kundenauftrag und keine zentrale Produktivqueue für diese Druckprobe geändert. Papierqualität nicht vor Ort bestätigt; kein Nachweis einer Installation auf Daniels Gerät oder einer automatischen Fallback-Umschaltung.

Release-Reihenfolge: In-flight Browser-/Druckjobs prüfen; bei laufendem Dispatch das Schema-/App-Fenster verschieben. Zwei neue Migrationen und exakt freigegebenen App-Commit zusammen bereitstellen; der neue Zusatzaufdruck muss zur SQL-Artefaktprüfung passen. Danach App-Commit/Gesundheit und einen freigegebenen Canary prüfen. Vorhandene n8n-Trigger bleiben durch diesen Patch unverändert; die geplante zusätzliche Drei-Listen-/Deutschland-/Zollfreigabe ist kein Bestandteil dieses Releases.

## Leo carrier release candidate — 2026-10-07

The optional `ARRIVAL_LABEL_CARRIER_RELEASE_ENABLED=true` rollout switches new-case release from Sign SHIPPED membership to carrier evidence. Default is off; do not enable before carrier access, end-to-end shadow comparison, and worker readiness are verified. This is not a completed Leo rollout.

The candidate resolves a ten-digit DHL Express waybill from title or Tracking number custom field and rejects disagreement. It enrolls new trackings from Sign Approved, Only Super Urgent and Prepare Shipping, with Create Invoice catch-up for cards moved between discovery runs. Existing tracking/card associations continue after moves. Multiple card matches and changed associations do not grant release.

Release requires a recent successful check plus explicit physical Germany movement and German customs completion, using individual carrier event text/location rather than the broad shipment-normalized status. A later hold/customs/return event blocks release. The same carrier evidence is checked again before browser purchase and print dispatch; fresh Shopify checks and existing idempotent queues remain in place. No registration or queue write in non-persisting dry-run.

The existing n8n 17TRACK time gate was separately changed to 09:00, 11:00, 13:00 and 15:00 Europe/Berlin. It still has its existing batch limits, registration scope and notifier. 191 historical registrations reported insufficient quota; no top-up performed. Reconcile current eligible shipments before buying quota or replaying old rejections. Webhook route exists, but current provider delivery and immediate label-trigger integration are not verified. API data and webhook authentication need live verification before rollout.

Device priority/fallback, private Kai error-outbox integration, scoped Leo API access and Daniel/Fabienne device acceptance remain open. Existing local scheduler and printers are not deactivated or replaced by this candidate. Do not identify unit tests as a real carrier purchase/print test.

Candidate follow-up: before carrier-gated purchase or print dispatch, re-read the live Quentin board and require the same unique card/tracking association and a known non-manual list. Changed/conflicting tracking, a duplicate card, archived/missing card, foreign board or unavailable list evidence blocks dispatch. This uses the existing Trello reader and remains behind the carrier-release flag. Two regression tests failed before the fix; all 41 carrier/dispatch tests and TypeScript passed afterward. No production activation.

## First parcel of a multi-DHL card — 2026-10-19 candidate

Rahim approved the first DHL number in the Tracking custom field as the sole automatic outgoing parcel; all remaining parcels stay manual. The first number must have its own current Germany/customs release. Title numbers must belong to the field list, and duplicate card associations still block release.

Before creating the first purchase plan, persist the complete ordered list in `arrival_label_first_parcels`. Once pinned, reordering, replacing or removing numbers blocks dispatch rather than selecting another parcel. Existing purchase, label or print evidence on the card requires manual reconciliation. Database locking binds the card to one purchase case, including concurrent retries. Multi-parcel cards do not automatically create an acrylic-table-device second label; single-parcel behavior is unchanged.

The main label contains its six DHL suffix digits plus `Paket 1 von N`, on two lines inside the existing protected layout. Artifact registration requires this exact QA text. Both projection enqueue and the live Trello writer keep the shared card open for manual parcels. No historical queue is reset or replayed.

Candidate verification: focused TypeScript/PDF tests and disposable, network-isolated PostgreSQL tests using the real migrations cover concurrency, immutable selection, historical evidence, exact overlay registration, open partial cards and unchanged single-card acrylic behavior. This is not a real purchase or physical print acceptance.

Deployment requires exact-commit approval. Check for in-flight purchases/prints and defer the schema/application switch if needed; apply `20261019160000_arrival_first_parcel.sql` before the matching application and align the pinned DHL worker. Preserve the immutable selection and purchase evidence on rollback; disable new preparation/dispatch before reverting software. No n8n workflow activation change is part of this candidate. Existing private alert paths and digest limits remain unchanged.


## Ersatzsendungen auf derselben Karte — Kandidat 27.10.2026

Nutzerpräzisierung: Die Erstpaketregel gilt pro gemeinsamer Versandrunde. Eine später verschickte Ersatzsendung darf ein eigenes Label erhalten, auch wenn dieselbe Trello-Karte und Shopify-Bestellung bereits verwendet wurden. Vorhandene DPD-Labels allein sperren eine neue DHL-Eingangssendung nicht; bereits bearbeitete identische DHL-Nummern bleiben geschützt.

Der Kandidat liest den vollständigen Trello-Verlauf. Er verlangt den damaligen Trackingfeldstand bei `Sign Arrived` und danach ausschließlich angehängte neue Nummern. Zusätzlich müssen die DHL-Abholung und sämtliche Ereignisse der neuen Sendung nach der vorherigen Ankunft liegen; frische deutsche Zollfreigabe bleibt notwendig. Fehlende, widersprüchliche oder nicht abrufbare Belege erlauben keinen Kauf. Nur die konkrete Problem-Liste wird für diese geprüfte Ersatzrunde freigegeben, andere manuelle Sperren bleiben bestehen.

`20261027160000_arrival_replacement_rounds.sql` erhält alte Pins unverändert und bindet jede Runde an ihren eigenen ersten Trackingwert und Kaufvorgang. Auch eine Ersatzrunde mit mehreren Paketen erhält nur das erste automatische Label. Das Overlay zählt nur Pakete dieser Runde. Zusätzliche Acrylpakete und automatische Ganzkartenverschiebung bleiben bei Karten mit mehreren historischen DHL-Nummern manuell. Vor jedem Kauf-/Druckdispatch wird die Ersatzrunde erneut geprüft, auch wenn die allgemeine Carrier-Freigabe später deaktiviert wurde; die dauerhafte Pin-Zuordnung ist maßgeblich.

EasyDPD muss vorhandene Historie unmittelbar vor dem Kauf unverändert bestätigen und anschließend genau das neue Label zuordnen. CUPS-Erfolg erfordert den richtigen Auftrag in der richtigen Queue, abgeschlossenen Zustand und mindestens ein Blatt; dies belegt weiterhin keinen sichtbaren Papierauswurf. Unbestätigte Ausführung darf nicht als physischer Druck behauptet oder blind wiederholt werden.

Noch nicht ausgerollt. Vor Installation die bekannten manuell erledigten Fälle als erledigt bewahren; keinen historischen Kauf/Druck zurücksetzen. Die separat überprüfte manuelle Erledigungsmarkierung für die bisher unregistrierte Ersatzsendung muss vor dem neuen Scheduler erfolgen. Migration vor dem passenden Anwendungscode anwenden und den eigenständig versiegelten DHL-Worker ebenfalls aktualisieren. Exakte Commit-Freigabe und anschließende technische Kontrolle sind erforderlich. Der lokale Monitor-Patch meldet fehlende Labelvorgänge und nicht lesbare Ersatzhistorie über die bestehende Sammelmail an `support@neontrip.de`, mit unverändertem Tageslimit; dies ist keine behauptete neue Testmailzustellung.

## 05.11.2026 – Shopify-Inhaltsprüfung auf eindeutige Paketarbeit begrenzt

Rahims ausdrückliche Vorgabe ersetzt die bisherigen pauschalen Shopify-Inhaltssperren: Für diese Inhaltsprüfung werden ausschließlich Shopify `note` (Notes) und `customAttributes` (Additional details, Feldname und Wert) ausgewertet. Nur ein eindeutiger Hinweis auf Öffnen/Auspacken oder beizulegende/bereits im Paket liegende Gegenstände hält den Fall an. Links, Referenzen, Kalkulations-/Liefermetadaten, unbekannte Felder, gewöhnliche Notizen und Abholwörter allein sind keine Inhalts-Sperrgründe. Verneinte oder bedingte Öffnungsanweisungen begründen keine eindeutige Pflicht zur Paketarbeit. Digitale Angebots-/E-Mail-Anhänge sind keine Paketbeilage.

Die gemeinsame Prüfung gilt sowohl in der Fallentscheidung als auch beim frischen Shopify-Abruf unmittelbar vor Kauf und Druck. Rückabgewickelte/beendete Zahlungszustände, sichere Bestellzuordnung, Lieferland/Adresse, eindeutige unterstützte Versandart, konfigurierte Produkte, Carrierfreigabe und die vorhandenen Kauf-/Druck-Duplikatsperren bleiben eigenständige Prüfungen. Offene Zahlung allein bleibt entsprechend der bestehenden Regel ohne Sperre. Die Versandbezeichnung `Expressversand` wird wie die bereits unterstützte gleichnamige Artikelbezeichnung als Express 12 erkannt.

Der konkrete DHL-Fall 2243866656 / #NEONT4806 enthält nur sechs Checkout-Metadaten und eine leere Note. Die Regression verwendet diese Metadaten zusammen mit der tatsächlichen Versandbezeichnung `Expressversand` und erwartet einen Express-12-Labelplan. Tests lösen weder einen echten Kauf noch einen Druck aus. Produktivstatus und tatsächliche Fallverarbeitung werden getrennt im Hermes-Betriebsprotokoll festgehalten.

## Reparaturkandidat 10.12.2026: Zollstatus und Konfigurator-Zuordnung

- **Ziel:** Die exakte allgemeine DHL-Meldung „Customs clearance status updated. Note - The Customs clearance process may start while the shipment is in transit to the destination.“ wird nach nachgewiesener deutscher Zollfreigabe durch einen strikt späteren sauberen deutschen Sortier-/Zustelldepot- oder Kurier-Scan aufgelöst. Eine gleichzeitige Abfahrt allein genügt weiterhin nicht. Reale Holds, zusätzliche/unbekannte Zollanweisungen, ungeprüfte Zusatzdetails, veraltete oder widersprüchliche Ereignisse bleiben gesperrt.
- **Ziel:** Ein einzelner gültiger `[SHOPIFY-CONFIGURATOR:<orderId>:<lineItemId>]`-Marker bindet die Karte an exakt diese Shopify-Bestellung und eine vorhandene Position mit positiver Menge. Er verhindert den Rückfall auf mehrdeutige Kundennamen. Fehlende, mehrfache, ungültige oder widersprechende Kennungen bleiben gesperrt; Namensmatching ohne Marker und der bestehende Trello-ID-/Bestellnummernpfad bleiben erhalten.
- **Nachbar:** Zahlungs-/Fulfillment-/Sonderfall-, Länder-, Echtzeit-Dispatch- und Doppelkaufgates bleiben bestehen. Keine Jobs zurücksetzen oder unklare Käufe wiederholen. Keine Änderungen an Workflow, Schema, Diensten, Intervall, Browser-Bridge oder Drucker-Routing.
- **Wirkung:** Erst nach Veröffentlichung des exakt freigegebenen Commits darf der bestehende Scheduler neu zulässige Fälle aufnehmen. Sechsstelliger Waybill-Aufdruck, A6-/Barcode-QA und CUPS-Bestätigung bleiben Pflicht. Lokale Tests sind kein Kauf- oder Drucknachweis.
- **Konkrete angeforderte Fälle:** DHL 2262384272 → #NEONT4891 / 384272; 1123677052 → #NEONT4889 / 677052; 2262381833 → #NEONT4895 / 381833. Vor Veröffentlichung in der Datenbank kein Kaufjob dieser drei Waybills; der letzte Fall war wegen zweier namensgleicher Bestellungen blockiert. Aktuellen Stand vor Ausführung erneut prüfen. Keine Kundendaten in diese Akte übernehmen.
- **Prüfung:** Regressionen für gleichzeitige Zollmeldung/Abfahrt und spätere Depotankunft, unsortierte Ereignisse, echte Holds und Zusatztexte; exakte Bestell-/Positionskennung gegen alte erstattete Bestellung, fehlende Position, widersprechende Karte/Titel und unveränderte Terminal-Zahlungssperre. Shopify-API-Abbildung erhält die Positions-ID.
- **Release/Rückweg:** Lokaler Kandidat; Veröffentlichung und drei tatsächliche Drucke noch offen. Exakte Commit-Freigabe, `codex-predeploy ops`, danach ausschließlich `codex-safe-push-main`. Nach Veröffentlichung vorhandene Kauf-/Druckjobs und CUPS je Waybill abgleichen. Code-Rücknahme durch gezielten Revert mit erneutem Release-Gate; bereits gekaufte Labels niemals durch Datenbank-Reset zurücknehmen.

### Verifikation des lokalen Reparaturkandidaten

Am 10.12.2026: gezielte Domain-/Carrier-/Client-Regressionen grün; vollständige `NODE_OPTIONS=--test-reporter=tap npm run test:quotes`: 2.116 bestanden, 2 übersprungen, 0 Fehler. Der erste Lauf mit Node-24-Standardreporter scheiterte ausschließlich am bestehenden QC-Kindtest-Ausgabeformat; der TAP-Lauf prüfte dieselbe Suite erfolgreich. `npx tsc --noEmit`, `npm run build` und `git diff --check` erfolgreich. Kein UI-Pfad geändert; der historische nicht deterministische Sales-UI-Smoke wurde für diese Backend-Reparatur nicht gestartet. Verbleibender Nachweis: exakten Commit veröffentlichen und alle drei angeforderten Käufe/Drucke im installierten Pfad bis zu den terminalen Druckbelegen verfolgen. Bei neuem Fehler nach Dispatch keinen automatischen Wiederholungskauf erzwingen.

## Reparaturkandidat 10.12.2026: Hausnummer im Adresszusatz

**Ziel:** Vor Übergabe eines frisch reservierten Kaufauftrags an den EasyDPD-Browser wird die aktuelle NEONTRIP-Shopify-Lieferadresse gelesen. Ist die deutsche Straße nummernlos und enthält `address2` ausschließlich eine positive Hausnummer (bis fünf Ziffern, optional ein Buchstabe), wird genau diese Nummer an `address1` angehängt und `address2` geleert. Beispiel: `Musterstraße` / `8` → `Musterstraße 8` / leer. Der Browser öffnet die Bestellung erst nach bestätigtem Rücklesen. So gelangt die Hausnummer nicht mehr in das EasyDPD-Firmenfeld.

**Nachbar:** Straßen mit vorhandenen Ziffern, tatsächliche Zusätze wie `Hinterhaus`, `Wohnung 8`, Bereiche/Brüche und mehrdeutige Angaben sowie Nicht-DE-Adressen werden nicht umgeschrieben. Firma, Empfänger, PLZ, Ort und übrige Adressfelder bleiben erhalten. Postfach-/Packstation-/Postfilialadressen werden nicht normalisiert. Stornierte, rückabgewickelte, erledigte oder durch vorhandene Paketbehandlungs-/Ländergates gesperrte Bestellungen dürfen keine Korrektur auslösen. Nachdrucke und fortgeschrittene Kaufjobs bleiben ohne Adressschreibzugriff; Dry-run und unautorisierte Claims bleiben schreibfrei.

**Wirkung und Umfang:** Nur die zwei Felder der konkreten Shopify-Bestell-Lieferadresse ändern sich; kein Kundenstamm, keine Rechnungsadresse, keine Mail, kein zusätzliches Label. Der vorhandene Claim/Lease-, Preis-, Dispatch-, Idempotenz-, A6-/Waybill- und Druckbestätigungspfad bleibt bestehen. Vor dem Schreibversuch sichert das vorhandene private Fall-Audit die alte/neue Aufteilung; der Eintrag beschreibt den Korrekturversuch, nicht allein dessen Erfolg. Ein Mutationstimeout führt zuerst zu einem Readback statt einem zweiten Schreibversuch. Ohne bestätigte Korrektur erhält der Browser keine Auftrags-URL; die vorhandene begrenzte Vorabfehler-Behandlung übernimmt. Keine automatische Wiederaufnahme von `manual_review` nach einem Kaufversuch.

**Prüfung:** Reale Feldaufteilung aus #NEONT4895 als anonymisierte Regression; Hausnummern mit Buchstaben; unveränderte vollständige Straßen und Adresszusätze; API-Reihenfolge Claim → Read → Audit → genau eine Mutation → Readback → Browser-Übergabe; normale Adressen ohne Mutation; Nachdruck/fortgeschrittener Job ohne Adressschreiben; Mutationstimeout nach Speicherung ohne Doppelmutation; API-/Auditfehler, Storno, Erstattung, Paketbehandlung und abweichender Readback ohne Browser-Übergabe. Tests verwenden nur gemockte Provider und erzeugen keine Käufe oder Drucke.

**Release/Rückweg:** Lokaler Kandidat, noch nicht veröffentlicht. Der exakte saubere Commit benötigt Freigabe und `codex-predeploy ops` vor `codex-safe-push-main`. Nach Veröffentlichung zuerst aktive SHA und bei einem passenden regulären Auftrag bestätigte Quelladresse/Job/PDF-Aufdruck/CUPS prüfen; keine Testbestellung oder Wiederholung alter Käufe erzeugen. Code-Rücknahme durch gezielten Revert mit demselben Release-Gate. Eine bereits korrigierte Feldaufteilung bleibt sachlich dieselbe Lieferadresse; falls eine Datenrücknahme nötig wird, nur vor einem Kauf und nach Abgleich mit neueren Kundeneingaben aus dem privaten Fall-Audit zurücknehmen. Kein automatischer Daten- oder Kauf-Reset.

Lokale Verifikation des Kandidaten: 2.123 Tests bestanden, 2 übersprungen (vollständige Quote-Suite mit TAP-Reporter); gezielte Claim-/Adress-/Dispatch-Regressionen, TypeScript und Produktionsbuild erfolgreich. Kein UI-Pfad geändert; der historische nicht deterministische Sales-UI-Smoke wurde für diese Backend-Reparatur nicht gestartet. Kein produktiver Kauf oder Testdruck ausgelöst.
