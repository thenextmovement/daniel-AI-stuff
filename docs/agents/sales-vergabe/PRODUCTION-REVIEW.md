# KI-vorbereitete Produktionsvergabe

Zuletzt am 2026-11-17 produktiv verifiziert: `1d19264cfa6c5f088b858a368f04cc59d706749b`,
einschließlich UPDATE NEW SIZE; neue interne Prüfentwürfe für Amazon und Kinderarztpraxis,
keine Produktionsfreigabe.
NEONTRIP, Quentin-Board 62bae9b97705e7419ed64593.
Veröffentlichung benötigt die exakte saubere Commit-SHA. Ältere Abschnitte dokumentieren
den damaligen Prüf-/Veröffentlichungsstand.

## Zuverlässiges Speichern und konkrete Fehlerhilfe (2026-11-25, Kandidat)

**Ziel:** Entscheidungen, Dateien, Cover, Produktionsliste, Kartentext, Zusatztext
und Liefertermin bleiben nach Schließen und Neuladen erhalten. Unvollständige
Entwürfe dürfen gespeichert werden; erst die Produktionsfreigabe verlangt vollständige
und gültige Angaben. Der Speicherstatus erscheint erst nach Serverbestätigung.

Der vorhandene Ops-Endpunkt speichert über `save_production_review_draft` in
`supplier_sales.metadata.production_review_draft`. Keine neue Tabelle, Queue oder
Anbindung. Entwurfsrevision und `updated_at` schützen vor stillen Überschreibungen.
Ein verlorener Speicherbeleg kann idempotent wiederholt werden; gleiche Inhalte
werden unabhängig von JSONB-Schlüsselreihenfolge verglichen. Bestehende Metadatenwriter
erhalten das Feld. Eine begonnene Übergabe friert ihren freigegebenen Stand ein.

Die UI speichert Entscheidungen sofort und Texte kurz verzögert, arbeitet
Speicherungen nacheinander ab und wartet beim Schließen auf die Bestätigung.
Speicherfehler erhalten die lokale Auswahl und bieten eine konkrete Wiederholung.
Bei zwei abweichenden Mitarbeiterständen werden beide sichtbar; die Mitarbeiterin
wählt ausdrücklich den gespeicherten oder ihren lokalen Stand. Keine automatische
Zusammenführung. Ungespeicherte Arbeit wird vor Navigation gewarnt; Filter und
Listenaktualisierungen behalten offene Prüfungen, bis sie bewusst geschlossen werden.
Änderungen an Zusatztext, Lieferdatum oder Zahlungsentscheidung schließen sie nicht.

Neue Vorbereitungen übernehmen nur eindeutig gleiche Produkt-/Feld-/Wert- und
Belegkombinationen. Modellgenerierte IDs sind keine Identität. Dateientscheidungen
brauchen dieselbe Identität und unveränderte Kartenquelle beziehungsweise denselben
PDF-Hash. Nicht übernommene Entscheidungen bleiben zum Abgleich lesbar. Manueller
Kartentext bleibt erhalten und verlangt bei neuen Quellen eine Bestätigung.

Validierung liefert `code`, `recoveryAction` und feldbezogene `problems`.
Ein veralteter Review wird vor unbekannten Auswahl-IDs erkannt. Längenfehler nennen
Feld, tatsächliche Länge und Grenze, mit Zeichenzähler und Sprung zum Feld.
Technische Fehler können nicht mehr durch die Gruppierung von Dateientscheidungen
als „0 Entscheidungen offen“ verdeckt werden. Diagnoseprotokolle enthalten nur
Aktions-/Auftrags-/Review-Bezug, Fehlercode und betroffene Feldnamen.

**Nachbar:** Menschliche Entscheidungen ohne Pflichtbegründung, Zahlungsstatus,
Produkt-/Bildidentität, Stückzahl, UPDATE NEW SIZE und bestehende Handoff-Idempotenz
bleiben erhalten. Eine reine Metadatenaktualisierung während längerer Quellenlesevorgänge
verlangt keinen vollständigen KI-Neustart: vor dem atomaren Claim werden Auftrag,
Review, Entwurfsrevision und Übergabe erneut gelesen und fachlich verglichen.
Alte freigegebene Auswahl-Hashes bleiben nach JSONB-Rücklesen wiederholbar.

**Wirkung:** Speichern schreibt ausschließlich den internen Arbeitsentwurf. Keine
Produktionsfreigabe, Shopify-/Trello-Änderung, Dateioperation oder Nachricht.
Die Produktionsfreigabe verwendet weiterhin die vorhandene Reservierung,
Quellprüfung, private Dateisicherung und abschließende verifizierte Listenbewegung.
Ein unklarer Übergabestand muss zuerst zurückgelesen werden.

### Ergänzende Reparatur des Shopify-Ersatzimports

Bei einer Ersatzbestellung zu einem bereits verknüpften Angebot wurde bisher der
gesamte Beschreibungstext als Zusatzpositionsmerkmal durchsucht. Dadurch konnte
„Inklusive: Montageschablone“ ein tatsächlich bestelltes 3D-Schild als Nichtproduktion
einstufen und den gesamten Ersatzauftrag überspringen. Der bestehende Fallback
klassifiziert hierfür jetzt nur Positionsbezeichnung und strukturierte Kategorie.
Reine Versand-/Aufpreisrechnungen bleiben ausgeschlossen. Die stornierte ursprüngliche
Bestellung bleibt erhalten; der Ersatz wird separat mit bestehender Änderungsprüfung
angelegt. Ein Replay legt keinen zweiten Sale an. Keine Angebotsannahme wird erfunden.

Abgeschlossene Shopify-Entwurfsbestellungen sind grundsätzlich importierbar. Ohne
angenommenen Offers-Designstand bleibt der vorhandene manuelle Vergabeweg bestehen;
dieser Kandidat erweitert nicht die KI-Prüfung um eine neue Bestellquelle.

**Verifikation:** Regressionen prüfen Speicherung und Rücklesen, verlorene Antworten,
JSONB-Reihenfolge, konkurrierende Revisionen, unveränderte versus geänderte Belege,
stale Claims, alte abgeschlossene Übergaben, Ops-Sitzungsgrenze und Ersatzimport mit
Replay. Der bestehende UI-Smoke prüft Schließen/Neuladen, Zusatztext, Feldgrenzen,
Speicherfehler, konkurrierende Auswahl und getrennte Zahlungsbestätigung. Zusätzlich
wurden gespeicherte echte Amazon-/Praxis-Fälle lokal mit ausschließlich abgefangenen
Schreibzugriffen bedient. Keine echte Produktionsfreigabe oder produktive Entwurfsänderung.
Der Live-Importnachweis und die produktive Speicherprüfung stehen bis zum freigegebenen
Livegang aus. Rollback folgt dem bestehenden Release-Gate; gespeicherte Entwürfe oder
bereits ausgeführte Übergaben werden dabei nicht gelöscht oder erneut ausgelöst.

## Menschliche Entscheidung und verständlicher Freigabestand (2026-11-20, noch nicht veröffentlicht)

**Ziel:** Die KI informiert; die Mitarbeiterin entscheidet ausdrücklich. Allgemeine
KI-Rückfragen, Produkttext- und Mailzuordnungen sowie abweichende Prioritäten
verlangen keine schriftliche Begründung mehr. `Selbst geprüft – so lassen` und
`KI-Rückfrage selbst geprüft – erledigt` speichern eine ausdrückliche Entscheidung
im vorhandenen Entwurf. Notizen und Textkorrekturen bleiben optional. PDF-Dateien
können ausdrücklich als selbst geprüft behalten werden; ein Größen-Update lässt
sich im Entwurf wieder zurücknehmen. Diese Regel ersetzt die älteren Anforderungen
an Pflichtnotizen in diesem Dokument.

Der Status zählt die noch fehlenden Entscheidungen und zeigt deren Gründe. Erledigte
Fragen sind grün; die ursprüngliche KI-Zusammenfassung bleibt als eingeklappte
Historie sichtbar. Die unbezahlte Freigabe braucht eine Bestätigung direkt im Panel
anstelle eines Browserdialogs. Eine neue Vorbereitung setzt diese Bestätigung zurück.

**Ursache des verdeckten Fehlers:** `runSaleAction` fing den konkreten API-Fehler ab
und gab `null` zurück; das Prüfpanel zeigte daraufhin nur eine allgemeine Meldung.
Der Fehler wird jetzt an das Panel übergeben und zusammen mit dem nächsten Schritt
angezeigt. Nach einem Freigabeversuch wird der kanonische Handoff zurückgelesen.
Bei unklarem Rücklesestand bleibt ein weiterer Versuch gesperrt, bis `Stand laden`
das Ergebnis klärt. Das reine Laden desselben noch nicht freigegebenen Entwurfs
behält die lokale Auswahl. Ein veralteter Entwurf verlangt `Neu vorbereiten`.

**Nachbar/Wirkung:** Aktuelle Quellen, exakte Auftrags-/Kartenidentität, gültige
Entscheidungen, geschützte Dateien, bestätigte Produktionsmaße, Zahlungsentscheidung,
Backup vor Entfernen und der bestehende idempotente Handoff bleiben verbindlich.
Keine neue Tabelle, KI-Abfrage, Provider-Anbindung oder Produktionsaktion entsteht.
Geänderte Dateien sind auf das Prüfpanel, dessen Fehlerweitergabe, die bestehende
Validierung/Textgenerierung, ihre Tests und diese Dokumentation begrenzt.

**Nachweis:** 60 fokussierte Tests und die vollständige Node-22-Suite mit 1896
bestandenen Tests/2 Plattform-Skips; Build, anschließende Typprüfung und 8
Deployment-Tests sind ebenfalls erfolgreich. Der bestehende UI-Smoke prüft Entscheidungen
ohne Pflichttext, konkrete API-Fehler, ausgefallenes Rücklesen, erhaltene Auswahl,
gesperrte Wiederholung, Inline-Zahlungsbestätigung und mobile Breite.
Zusätzlich wurden die unveränderten aktuellen Prüfentwürfe von Amazon (#NEONT4857)
und Kinderarztpraxis (#NEONT4856) lokal bedient. Beide erreichen ohne Freitext den
freigabebereiten Zustand; ein lokal simulierter Fehler zeigt Grund und nächsten
Schritt. Alle API-Schreibzugriffe dieser Vorschau wurden lokal abgefangen.
Die abschließende produktive Leseprüfung bestätigt bei beiden null Vergabeversuche,
keinen Handoff und unveränderte Prüfentwurf-IDs. Der konkrete historische API-Grund
aus dem Screenshot ist nicht gespeichert und deshalb nicht nachweisbar.

## Stückzahl und gemeinsamer Versand (2026-11-20, noch nicht veröffentlicht)

**Ziel:** Ab zwei bestellten Schildern enthält der erzeugte Titel direkt nach der
Bestellreferenz die Gesamtstückzahl, zum Beispiel `2 PCS - Two Pieces` oder
`4 PCS - Four Pieces`. Ob mehrere Exemplare desselben Designs oder unterschiedliche
Designs bestellt sind, spielt dabei keine Rolle: Es werden ausschließlich die
bereits zugeordneten Mengen in `review.products` addiert. Zubehör und Versand zählen
nicht mit. Die Berechnung ist deterministisch und benötigt keine neue KI-Abfrage.

Die Beschreibung beginnt weiterhin mit einem vorhandenen `UPDATE NEW SIZE`-Block.
Im anschließenden beziehungsweise sonst obersten `CHECK INFO`-Block steht zuerst
`Two Pieces Shipped Together`, `Three Pieces Shipped Together` usw. Bestehende
Hinweise und die einzelnen Produktmengen bleiben erhalten. Ein einzelnes Schild
erhält keinen Mehrstück-Hinweis. Wiederholtes Rendern erzeugt keine Duplikate.

**Nachbar:** KEY KUNDE, Größen-Updates, Kundenauswahl/Bilder, Zubehör, Request-ID,
Priorität, manuell bearbeitete Vorschauen und Freigabeentscheidungen bleiben in
ihren bestehenden Pfaden. Die manuelle Übernahme einer bereits vergebenen Karte
schreibt weiterhin keine Trello-Texte. Bestehende Karten werden nicht rückwirkend
bearbeitet.

**Wirkung:** Die bestehende Produktionsvorschau zeigt die Ergänzung; erst die
ausdrückliche Freigabe verwendet diese Texte im vorhandenen Trello-Handoff.
Fokussierte Tests prüfen gleiche und unterschiedliche Designs, summierte Mengen,
Zubehör-Ausschluss, unveränderte Einzelschilder, Größen-Updates und die Übergabe
der exakten Texte an den ausschließlich gemockten Handoff.

## Englische Produkttext-Zuordnungsfrage (2026-11-17, noch nicht veröffentlicht)

Ziel: Die beobachteten Amazon-Fragen „which text belongs to which product“ und
„Which product uses the text …“ sollen dieselbe vorhandene Designbestätigung
anbieten wie deutsche Fragen. Ursache war die nur deutsche Produkterkennung
in designMappingQuestions; außerdem fehlte das englische Fragewort.
Der bestehende Filter erkennt nun zusätzlich product/products und which.
Weder Prompt noch Modell, Datenbankschema oder Produktionsablauf werden geändert.

Die Mitarbeiterin vergleicht weiterhin Produktnummer, Größe und gekauftes Bild
und klickt „Nach gekauften Designs produzieren“. Die bestehende Funktion
dokumentiert die Bildnamen und Bestellmaße und verwirft eine abweichende Zuordnung
aus der Mail-Reihenfolge; sie übernimmt keine erfundene Textänderung.
Es wird keine Entscheidung automatisch gesetzt und kein Titel oder Produkt verändert.

Nachbar: Nur questionOnly-Fragen bei mehreren Produkten ohne offene Threadbindung
sind geeignet. Konkrete Korrekturen sowie Fragen zu Lieferschein, Adresse, Versand,
Montage, Kabel, Farbe und Größe bleiben außerhalb der Sammelbestätigung.
Wirkung: vorhandene lokale Approval-Entscheidung; confirmed bleibt false,
Dateiauswahl und separate Produktions-/Zahlungsbestätigung bleiben erhalten.
Betroffen sind nur supplier-sale-review.ts, die bestehenden Tests und diese Doku.

Verifikation vor Livegang: Der Regressionstest schlug mit dem unveränderten
Live-Code für die echte Amazon-Formulierung fehl und besteht nach der Korrektur.
57 fokussierte Tests, 1839 Gesamttests bestanden (2 bestehende Plattform-Skips),
8 Deployment-Tests, Produktionsbuild und anschließende Typprüfung erfolgreich.
Lokaler Replay und echte UI mit den am 17.11. um 12:19/12:22 Uhr produktiv
vorbereiteten, aktuell zurückgelesenen Entwürfen: Amazon 4 → 3 Designbestätigung
→ 2 Größen-Update → 1 Lieferschein → 0 Bildauswahl. Keine zusätzliche Freitextfrage;
UPDATE NEW SIZE und gekaufte Produkt-/Bildzuordnung bleiben korrekt.
Kinderarztpraxis unverändert 4 → 1 durch bestehende Rückplatten-/PDF-/Bildbestätigungen;
Nina Nachname2.pdf mit Rückplatten-/Indoor-Widerspruch bleibt offen.
Montageschablone, Vormontage und hinterer Kabelabgang bleiben erhalten.
Keine neuen produktiven Entwürfe oder KI-Aufrufe für diesen lokalen Test.
Alle API-Schreibaktionen der Vorschau werden abgefangen; kein Auftrag freigegeben.

## Klare Empfehlung für aktuelle abweichende Zeichnungen (2026-11-17, vor Livegang)

### Ergänzung: bestätigtes UPDATE NEW SIZE (2026-11-17, noch nicht veröffentlicht)

Ziel: Bei einer reinen, belegten Maßabweichung kann die Mitarbeiterin die gültigen
Produktionsmaße bestätigen und mit eindeutigem Größen-Update weiterarbeiten.
Die vorhandene cm-Prüfung liefert den PDF-Befund. Die Maßwerte kommen weiterhin
aus der Bestellung und ausdrücklich übernommenen, bereits validierten Änderungen;
PDF-Reihenfolge und PDF-Zahlen werden niemals automatisch Produkten zugewiesen.

Der Button „Maße bestätigen und Update vorbereiten“ setzt eine Entscheidung im
bestehenden Approval, behält die benannte PDF als Referenz und rendert gemeinsam:
UPDATE NEW SIZE im Titel, den Update-Block ganz oben und die passenden Produktmaße.
Der englische Block weist den Supplier ausdrücklich an, nach diesen Maßen zu
produzieren und abweichende Maße der benannten Zeichnung zu ignorieren. Andere
Spezifikationen bleiben bestehen. CHECK INFO, KEY KUNDE, Zubehör, Request-ID und
genau eine Bestellreferenz bleiben erhalten. Eine akzeptierte Größenänderung im
bestehenden Konfliktabgleich erhält ebenfalls automatisch den Größen-Update-Block.

Nur aktuelle, vollständig gelesene, belegte und hashgebundene Zeichnungen mit
genau dem deterministischen Größenbefund bekommen diesen Shortcut. Gemischte,
unvollständige oder freie KI-Befunde sowie Rückplatte/Indoor/Farbe bleiben im
vorhandenen manuellen Ablauf. Weitere offene Mail- und Produktentscheidungen
werden durch die Größenbestätigung nicht erledigt.

Die neue Entscheidung nutzt den vorhandenen decisions-Vertrag, gebunden an
Dokument-ID, Dateihash, Produkt-ID und die gerade gewählten Maßwerte. Ändert sich
ein Maß, ist eine neue Bestätigung nötig. Dieselbe serverseitige Freigabeprüfung
weist veraltete Bestätigungen, eine entfernte Referenzdatei und widersprüchliche
Titel/Beschreibungen zurück. Der generierte Produktionsblock muss erhalten bleiben.
Manuell bearbeitete Texte werden nicht überschrieben; die Mitarbeiterin kann die
automatische Vorschau ausdrücklich wiederherstellen. Das Bestätigen setzt keine
Produktionsfreigabe.

Nachbar: Zahlungsentscheidung, Rückplatte/Indoor, Mailzuordnung, Dateisicherung,
Cover und Listenwahl bleiben unverändert. Wirkung: ausschließlich lokaler
Approval/Vorschautext bis zur bestehenden separaten Produktionsfreigabe.
Keine Migration, neue Anbindung, KI-Anfrage oder Änderung des KI-Ausgabeformats.
Betroffene Dateien: supplier-sale-review.ts, production-review.tsx, bestehende
supplier-production-review.test.ts und diese Dokumentation.

Verifiziert mit den am 17. November aus Ops gelesenen, heute gespeicherten
Prüfentwürfen (keine neuen produktiven KI-Aufrufe): Amazon bestätigt 180 × 46 und
180 × 42 cm, hält die PDF und zeigt den Update-Block. 4 → 3 Schritte durch
Größenbestätigung, danach 3 → 2 → 1 durch Lieferschein/Bildauswahl. Die bekannte
englische Produktzuordnungsfrage bleibt offen und wurde nicht mit diesem Auftrag
repariert. Praxis bleibt bei Rückplatte/Indoor ohne Größen-Shortcut; unverändert
4 → 1 nach ihren bestehenden Bestätigungen. Beide Freigabeknöpfe bleiben gesperrt.
Browser: manuelle Textänderung erhalten, Inkonsistenz blockiert, ausdrückliche
Wiederherstellung funktioniert, Wiederöffnen setzt lokale Entscheidungen zurück,
keine Konsolenfehler. Produktions-API-Schreibzugriffe in der lokalen Vorschau
gesperrt. Keine echten Aufträge freigegeben.

Gezielte Tests: 56 erfolgreich, darunter explizite Bestätigung, mehrere Produkte,
unvollständige/gemischte Dokumente, bestätigte Mailgröße, veraltete Entscheidungen,
manuelle Widersprüche sowie Übergabe mit simulierten Providern. Gesamtsuite vor
Main-Abgleich: 1837 bestanden, 2 bestehende Plattform-Skips; acht Deployment-Tests,
Typprüfung und Build erfolgreich. Ein bestehender verschachtelter QC-Test benötigt
unter lokalem Node den TAP-Reporter; mit NODE_OPTIONS=--test-reporter=tap grün.
Nach konfliktfreiem Abgleich mit origin/main 7682043f (nur zusätzliche Telefonie):
1838 Tests bestanden, zwei bestehende Plattform-Skips, acht Deployment-Tests,
Build und anschließende Typprüfung erfolgreich. Eigene Änderung laut range-diff
unverändert. Datenbank-Abschlusslesung: beide echten Fälle weiterhin unzugeordnet,
ohne Produktionshandoff und mit null Vergabeversuchen; gespeicherte Prüfentwürfe
und Zahlungsstände unverändert. Veröffentlichung weiterhin offen.

Rollback: gezielter Revert dieses Commits über die bestehenden Release-Gates.
Vorhandene gespeicherte Größen-Update-Approvals müssen vor einem späteren
Produktionsversuch erneut vorbereitet werden; keine Kunden- oder Kartendaten
automatisch zurücksetzen.

Ziel: Die Mitarbeiterin sieht zur verbleibenden PDF-Prüfung direkt die Empfehlung,
die exakten Abweichungen, die gekauften Sollwerte und den nächsten Arbeitsschritt.
Die bestehende belegte KI-Auswertung wird dafür dargestellt; kein weiterer
Modellaufruf, keine neue Ausgabestruktur und keine neue Datenbankpersistenz.

Vollständig gelesene, mit Belegen und Dateihash gebundene aktuelle technische
Zeichnungen mit offenen Abweichungen erhalten die Empfehlung „Bestellwerte
beibehalten, Zeichnung korrigieren lassen“. Produktnummer, Bildname und Sollwerte
stammen unverändert aus den angenommenen Produkten, nicht aus der PDF-Reihenfolge.
Die PDF bleibt bis zur Korrektur erhalten; das bloße Behalten ist keine technische
Freigabe. Anschließend muss die korrigierte Datei geprüft und der Entwurf neu
vorbereitet werden. Relevante Mailkonflikte oder ungeklärte Threads ändern die
Empfehlung zu „Kundenänderung klären, dann Zeichnung korrigieren lassen“.
Unvollständig gelesene, unbekannte, ungebundene oder ersetzte Dateien bleiben im
bisherigen manuellen bzw. belegten Sammelvorschlag.

Nachbar: Dateiauswahl, Freigabesystem, Modellvalidierung, echte Maßabweichungen,
akzeptierte Produkte/Bilder, Lieferschein, Montageschablone und Zahlung unverändert.
Wirkung: ausschließlich die lokale Darstellung; Lesen einer Empfehlung quittiert
keinen Prüfpunkt und ändert weder Kartentext noch Dateientscheidung. Erlaubte Dateien:
bestehender Review-Helper, Produktionsreview-UI, zugehörige Tests und diese Doku.

Verifikation: Die beiden am 17. November erneut aus der produktiven Datenbank
gelesenen realen Entwürfe wurden mit der neuen Darstellung lokal bedient. Amazon
zeigt 46,09/42,53 cm aus der PDF neben bestellten 46/42 cm; die Praxis zeigt
Loose Letters/Outdoor neben weißer rechteckiger Rückplatte/Indoor. Bestehende
Bestätigungen führen weiterhin von vier Schritten zu einer offenen PDF-Prüfung;
keine Dateiauswahl oder Freigabe wird durch das Anzeigen der Empfehlung gesetzt.
Lieferschein, Vormontage, Kabelhinweis und Montageschablone bleiben erhalten.
Keine Browser-Konsolenfehler; nach Wiederöffnen sind Testentscheidungen zurückgesetzt.

Die Modell- und Dokumentlesepfade sind unverändert. Getestet wurden die gespeicherten,
produktiven KI-Auswertungen, keine neu erzeugten Mail-/PDF-Auswertungen und keine
neuen produktiven Prüfentwürfe. Bei Amazon schloss das 24-Stunden-Änderungsfenster
zwischenzeitlich regulär: Nur dessen zwei gespeicherte Statusfelder erklären den
geänderten Bestellhash vollständig; Produkte und technische Vorgaben sind gleich.
Der bestehende Aktualitätsschutz verlangt dort vor Freigabe einen neuen Entwurf.

## Stabile Mailzuordnung (16. November, nachfolgende Reparatur)

Ziel: Frühere abgeschlossene Amazon-Vorgänge sollen keine wechselnden Pflichtfragen
für die neue Bestellung erzeugen. Nachbar: wiederverwendete Threads, echte technische
Konflikte, vollständiges Quellenprotokoll, gekaufte Bilder/Mengen, Zahlungs- und
Freigabegrenzen erhalten. Wirkung: ausschließlich lokale Prüfentwürfe; keine
produktiven Review-, Trello-, Datei-, Kundenmail- oder Vergabeschreibzugriffe.
Erlaubte Änderung: bestehender KI-Abgleich, zugehöriger Regressionstest und diese Doku.

Ursache: Die bisherige Vorgabe „Bei unbewiesener Projektzuordnung uncertain“ legte
der KI alle 31 Amazon-Threads gleichrangig vor. 27 davon waren vor der neuen Anfrage
abgeschlossen. Je nach Modellantwort entstanden zahlreiche unsichere Zuordnungen
und vermischte historische Belege; derselbe Absender beweist keinen Projektbezug.

Die bestehende Vorbereitung verwendet jetzt exakte aktuelle Auftrags-/Angebotsnummern
im Betreff und eine eindeutig wörtlich wiedergefundene neue Anfrage aus der Quentin-
Karte. Nur vollständig davor abgeschlossene Threads ohne aktuelle Referenz werden
als historische Vorgänge eingeordnet und nicht als Produktionsbelege an die KI
übergeben. Alle Originalvolltexte bleiben im Prüfprotokoll sichtbar.
Es gibt keinen pauschalen Zeitfilter und keine Beschränkung auf die letzten N Mails.
Eine aktuelle Antwort hält einen alten Thread samt vollständigem Verlauf aktiv.
Fehlende Datierung, mehrere passende Threads, ein nur zitierter Treffer oder eine
bloße Revision erlauben keinen Ausschluss. Wörtliche ältere Logo-Korrekturen werden
weiterhin separat zur Zuordnungsentscheidung vorgelegt.

Exakte aktuelle Referenzen und eindeutig gefundene neue Anfrage werden unabhängig
vom Modell zugeordnet. Mehrere widersprechende Betreffreferenzen bleiben ungeklärt.
Für übrige Mails verlangt eine Rückfrage einen konkreten möglichen Projektbezug.
Eine allgemeine Eingangsbestätigung erzeugt allein keine Produktionsentscheidung.
Der vorhandene Lieferschein-Fallback wird nach der Belegprüfung genau einmal
angewendet; dadurch entstehen keine doppelten automatisch ergänzten Hinweise.

Drei unabhängige neue Amazon-KI-Aufrufe lieferten dieselbe Mailzuordnung: 3 zugehörige,
28 andere und **0 ungeklärte Threads**. 88 Volltexte bleiben erhalten; 8 Mails aus
4 aktuellen Threads werden der KI vorgelegt. Die 27 historischen Threads enthalten
80 Mails. Der vierte aktuelle Thread ist eine allgemeine Ausgangsbestätigung.

| Fall | Ergebnis des lokalen Echtdaten-Replays | Offene Punkte |
| --- | --- | --- |
| #NEONT4857 Amazon | 0 Mailentscheidungen in allen drei Läufen; Lieferschein und Do not split erhalten | 5 / 5 / 7: 1 Lieferscheinprüfung + 4 Dateien; im dritten Lauf zusätzlich 2 blockierte unbelegte Produkttext-Zuordnungen |
| #NEONT4856 Kinderarztpraxis | 16 Volltexte, 5 zugehörige Threads, 0 Mailentscheidungen; Montageschablone enthalten | 3 bestehende Karten-/Bestellkonflikte und 9 Dateientscheidungen; UI zählt 11 wegen zweier gleichnamiger image.png |
| #NEONT4849 Apel | 5 Volltexte, 4 zugehörige Threads + allgemeine Ausgangsbestätigung, 0 Mailentscheidungen; Doppellinie erhalten | 2 Dateien, keine inhaltliche Frage |

Die Mailzuordnung ist damit in diesen Wiederholungen stabil; die gesamte KI-Ausgabe
ist nicht identisch. Unbelegte Produkttext-Zuordnungen werden weiterhin blockiert.
Amazon ist kein ungeprüfter Ein-Klick-Auftrag: Lieferscheinanhang/Lieferadresse und
unklare Dateien benötigen eine bewusste Entscheidung. Anhänge werden nicht gelesen.
Die letzte UI-Prüfung zeigt den dritten Lauf mit sieben Punkten, nicht den günstigsten.
Dauer der unabhängigen Amazon-Replays: 24,4 / 14,4 / 21,6 s; kein Produktions-SLA.

Verifikation: 1.811 Tests, davon 1.809 bestanden und 2 plattformbedingt übersprungen;
8 Deployment-Tests, TypeScript, Produktionsbuild und bestehender UI-Smoke bestanden.
Regressionen prüfen wechselnde Modellantworten, wiederverwendete Threads, fehlende
Datierung, exakte Referenzen, mehrdeutige/fehlende/zitierte Anfragen, reine Revisionen
und den erhaltenen Fallback für wörtliche Logo-Korrekturen.
Die echten lokalen Prüfkomponenten aller drei Fälle wurden bedient: gekaufte Bilder
sichtbar, Freigabe gesperrt. Positions-/Bild-IDs, Bildhashes, Mengen, Priorität und
sämtliche gespeicherten Mailvolltexte wurden gegen die Ausgangsdaten abgeglichen.

Aktuelle DB-Snapshots wurden erneut gelesen. Graph/Trello/DB-Zugriffe im lokalen
Replay stammen aus den heute gespeicherten echten produktiven Review-Quellen;
OpenAI-Aufrufe und gekaufte Bild-GETs waren echt. Die finalen Code-Replays verwendeten
die aufgezeichneten Antworten dieser unabhängigen Aufrufe. Das ist kein erneuter
produktiver Graph-E2E-Test und kein Speichern mit dem neuen Code in Produktion.
DB-Abschlusskontrolle 16.11.2026, 12:07:59 MEZ: Review-IDs und Zahlungen unverändert,
kein Produktionshandoff, jeweils null Vergabeversuche. Kein Push oder Deployment.
Erst nach Freigabe des exakten neuen Commits können die produktiven Entwürfe mit
„Neu vorbereiten“ neu erstellt werden.

## Korrektur Produktzuordnung und Liefer-/Montagehinweise (16. November)

Dieser Abschnitt dokumentiert den früheren Prüflauf vor der Mailreparatur oben.

Ziel: Keine automatische Zuordnung von Mail-Aufzählungen zu mehreren gekauften
Produkten; explizite Lieferschein-Anweisung und bestellte Montageschablone erhalten.
Nachbar: angenommene Positions-/Bild-IDs, Mengen, Sonderhinweise, Zahlungsentscheidung,
Dateiauswahl und Produktionsfreigabe unverändert. Wirkung im Test: ausschließlich
lokale Entwürfe; alle DB-/Trello-Schreibzugriffe abgefangen.

- Bei mehreren Produkten benötigen produktbezogene KI-Änderungen einen Beleg aus
  genau dieser bestellten Position. Mail-/Kartenreihenfolge beweist keine Bildzuordnung.
  Unbelegte Zuordnungen werden zu offenen Fragen ohne Produktionswert. Die vorhandene
  Zuordnung von angenommener Positions-ID und gekauftem Bild bleibt unverändert.
- Die angenommene Angebotsnummer wird zusätzlich zur Shopify-Nummer übermittelt.
  Ein exakter Betreffbezug auf diese A/N kann eine falsche `unrelated`-Einordnung
  korrigieren. Ähnliche Nummern, zitierter Body und Betreffe mit mehreren Referenzen
  reichen nicht für eine automatische eindeutige Zuordnung.
- Die ausdrückliche Bitte aus einer zugeordneten eingehenden Mail, den Lieferschein
  mitzusenden, wird unabhängig vom KI-Befund übernommen. Zitierte Historie, fremde
  Aufträge, Fragen und negierte/bedingte Bitten erzeugen keinen automatischen Hinweis.
  Datei und Lieferadresse bleiben ausdrücklich zu prüfen; Anhänge werden nicht gelesen.
- Vermischt ein Vorschlag zugehörige und fremde/ungeklärte Belege, wird sein Wert
  verworfen und eine offene Frage mit ausschließlich zugehörigen Belegen erzeugt.
  Fehlende Beleg-IDs oder ausschließlich fremde Belege brechen weiterhin ab.
  Eine solche Frage darf keinen vorhandenen Karten-Sonderhinweis als erledigt verdecken.
- `Inklusive: Montageschablone` wird als `Included: Mounting template` übernommen.
  Optionale/negierte Erwähnungen werden nicht als bestellt dargestellt.

Echtdatenprüfung: aktuelle Sale-/Annahmedaten und die am selben Tag in Produktion
gespeicherten vollständigen Mail-/Kartenquellen wurden lokal erneut durch die
Vorbereitung verarbeitet. Neue KI-Aufrufe und echte Bild-GETs; Graph/Trello/DB wurden
aus diesen Snapshots beantwortet, Schreibzugriffe nur lokal simuliert. Dies ist kein
neuer produktiver Graph-E2E-Test und keine produktive Vorbereitung des neuen Codes.

| Fall | Ergebnis | Noch offene Prüfung im letzten neuen KI-Lauf |
| --- | --- | --- |
| #NEONT4857 Amazon, 88 Volltexte | Mockup6027 bleibt Produkt 1, Mockup6028 Produkt 2; keine geratenen Textzuordnungen; Lieferschein und Do not split erhalten | 23 Punkte: 17 unsichere Mailzuordnungen, 1 gemischter KI-Beleg, 1 Lieferscheinprüfung, 4 Dateien |
| #NEONT4856 Kinderarztpraxis, 16 Volltexte | Montageschablone in Produktmerkmalen und fertigem Text | 4 inhaltliche Punkte und 9 Dateientscheidungen; UI zählt 12 statt 13 wegen zweier gleichnamiger image.png |
| #NEONT4849 Apel, 5 Volltexte | Gleiches Bild, Doppellinie erhalten, alle 5 Threads zugehörig | 1 wiederholter Sonderhinweis und 2 Dateien |

Die damals schwankende Mailzuordnung beim großen Amazon-Verlauf erreichte das Ziel
„nur prüfen/bestätigen“ noch nicht. Die drei Korrekturen sind belegt; dieser Befund
wurde separat berichtet und anschließend mit der oben dokumentierten Reparatur behoben.

Verifikation: Original-Amazon-Fehlanalyse erneut validiert (beide falschen
Produktzuordnungen blockiert); Bild-IDs, Bildhashes und Mengen für alle drei Fälle
identisch. 1.809 Tests: 1.807 bestanden, 2 plattformbedingt übersprungen; 8 Deployment-
Tests, TypeScript, Build und vorhandener UI-Smoke bestanden. Echte lokale Prüfkomponente
für alle drei Fälle bedient; Freigabeknöpfe gesperrt. Produktionsdaten zurückgelesen:
alte Review-IDs unverändert, kein Handoff, jeweils null Assignment Attempts.

Gespeicherte produktive Entwürfe werden durch die Codeänderung nicht rückwirkend
verändert. Erst nach einem separat genehmigten Deployment ist „Neu vorbereiten“ mit
dem neuen Code möglich. Es wurden weder Karten, Dateien, Nachrichten noch Aufträge
verändert. Keine Migration, neue Anbindung oder Workflow-Änderung.

## Vertrag und Bedienung

Ziel: Im bestehenden Sale „Vergabe prüfen“ öffnen, Bestellung und Mailvolltexte
abgleichen, fertigen Titel/Beschreibung, Dateien, Cover und Ziel prüfen, dann
„Geprüft – an Produktion freigeben“. Belegte Konflikte benötigen eine Auswahl;
nur offene technische Fragen und nicht belegte Ausnahmen benötigen eine Prüfnote.
Bei offener/unklarer Zahlung bleibt die zusätzliche ausdrückliche Zahlungsbestätigung
erhalten. Shopify-only-Aufträge ohne Offers-Annahme behalten den manuellen Vergabeweg.
Vorhandene Additional Information werden in der Vorschau übernommen.
Nachbar: Zahlungsfreigabe, Kundenänderungssperre, andere Lieferanten, optionale
Vergabeaufgabe und Kundenkommunikation behalten ihre bestehenden Pfade.
Wirkung: Zurückgelesene Texte, bytegleiche gekaufte Designs, gewähltes Cover,
gesicherte/entfernte Varianten, Shopify-Tag und Position oben in der Zielliste.

Offers bleibt unverändert. Produkte, Mengen, Zubehör und gekauftes Bild kommen
aus den bereits vorhandenen Annahmedaten. Fehlende Annahme-/Bildzuordnung blockiert
diese Vorbereitung; sie wird nicht durch eine geratenen Auswahl ersetzt.
Standard: Sign Approved (6347e0971a7efc0482e6c3fe). Bestellte Express-/Eilleistung:
Super Urgent Orders (6544ca38c328c64bbcabf4e8). Nur Lieferpositions-Titel bestimmen
den Vorschlag; „kein Express“ im Standard-Beschreibungstext wird nicht als Express
gewertet. Eine Prioritätsänderung braucht eine Prüfnote. Karten bereits in diesen
Produktionslisten werden nicht erneut vorbereitet.

## Vorhandene Anbindungen

### Zahlungsstatus beim Angebots-Replay (16. November 2026)

Ursache der vorübergehenden falschen Apel-Zahlungswarnung: Der bestehende
Completed-Offers-Abgleich importiert zuerst den Annahme-Snapshot und liest erst
danach aktuelle Shopify-Bestellungen. Ein Snapshot ohne Zahlungsangabe setzte
bereits verknüpfte Sales zwischenzeitlich von `paid / paid_confirmed` auf
`unknown / pending`. Die anschließende Shopify-Phase reparierte den Stand; eine
inzwischen geladene Übersicht behielt die falsche Anzeige bis zum nächsten Lesen.

Am natürlichen Lauf `12217608` von Workflow `xFQTm4E7qw38C9cF` wurde dies rein
lesend nachgewiesen: Apel war um 09:14:03 UTC bezahlt, ab dem Write um 09:14:11.580
UTC unbekannt und ab 09:14:49.335 UTC wieder bezahlt. `raw_shopify.financial_status`
blieb währenddessen durchgehend `paid`. Der aktive veröffentlichte Workflow
(`bcdd0785-7beb-440c-b060-4d6f6f7b9304`) wurde weder geändert noch manuell ausgeführt.

Der lokale Korrekturkandidat erhält beim `offer.completed`-Import für bereits mit
einer Shopify-Order verknüpfte Sales den vorhandenen Zahlungsstatus und die
Zahlungsentscheidung. Neue/unverknüpfte Angebote behalten ihr bisheriges Verhalten.
Aktuelle Shopify-Imports dürfen weiterhin Zahlungen, Rückerstattungen und Stornos
übernehmen; eine bekannte Zahlung wird nicht dauerhaft festgeschrieben. Der
bestehende `updated_at`-Vergleich schützt weiter gegen konkurrierende Writes.

Mit den echten Apel-Annahmedaten isoliert wiederholt: alter Code schreibt
`unknown / pending`, Kandidat bleibt bei `paid / paid_confirmed`, auch ohne
anschließende Shopify-Reparatur. Eine simulierte neue Shopify-Erstattung setzt
weiterhin `refunded / refunded` und `canceled`. Keine echte Zahlung, Vergabe,
Trello-Karte oder Nachricht wurde im Test verändert. Dieser Zahlungs-Kandidat
ist noch nicht veröffentlicht; eine neue exakte Commit-Freigabe ist erforderlich.

### Korrekturen aus der angemeldeten Apel-Prüfung (16. November 2026)

Die Mailzuordnung unterscheidet Auftragszugehörigkeit von technischen Änderungen.
Eine als fremd eingestufte Rechnung/Auftragsbestätigung mit exakt der aktuellen
NEONT-Nummer im Betreff wird dem Auftrag zugeordnet, auch ohne Änderungsvorschlag.
Zitierte Mailtexte und ähnliche Nummern sind kein Zuordnungsbeleg. Enthalten die
Betreffe eines Threads mehrere Bestellnummern, bleibt eine manuelle Entscheidung
offen; vorhandene `uncertain`-Entscheidungen werden nicht automatisch aufgehoben.

Die ältere Aktion „Approved Design pruefen“ und deren Upload verwenden ebenfalls
die vorhandene exakte `Offer Item ID`-Zuordnung zum angenommenen Snapshot. Das
gekaufte Bild ersetzt dort einen fehlenden/veralteten Import-Bildverweis. Fehlende,
doppelte, entfernte Positionen, Mengenänderungen und fehlende gekaufte Bild-IDs
blockieren weiterhin. Ohne Annahme-Positionen bleibt der bisherige manuelle
Bildpfad erhalten. Datenbank-Positions-ID und Upload-Idempotenz bleiben unverändert.

Verifiziert mit den am 16. November gelesenen Apel-Daten (#NEONT4849) und den fünf
vollständigen Mailquellen des produktiven Prüfentwurfs: neuer KI-Aufruf, alle fünf
Threads zugehörig, „Logo in double line“ erhalten, „Mockup6006.jpg“ in beiden
Bildpfaden identisch. Vorbereitung 9,6 Sekunden im isolierten Replay; kein Benchmark
der produktiven Graph-/Trello-Latenz. Nur `image.png` und `aoe.pdf` benötigen noch
Dateientscheidungen. Provider-Schreibzugriffe wurden lokal abgefangen, keine
Produktionsfreigabe ausgeführt. Dieser Korrekturkandidat ist noch nicht live.
Gespeicherte ältere Entwürfe werden nicht rückwirkend geändert; nach einem
freigegebenen Deployment lädt „Neu vorbereiten“ die aktuellen Quellen neu.

- Graph verwendet microsoftGraphToken aus arrival-labels/clients. Ausschließlich
  support@neontrip.de, /users/{mailbox}/messages, vollständige Text-Bodies inklusive
  ausgehender Nachrichten. Teilnehmer-Suche plus bestehende Request-ID-Verknüpfungen,
  direkte letzte 24 Stunden gegen Suchindex-Verzug, danach vollständige Threads.
  Pagination, Provider-Suchlimit, maximal 40 Threads/250 Nachrichten/450.000 Zeichen:
  bei Überschreitung expliziter Abbruch, kein abgeschnittener „Erfolg“.
  Suche und letzte 24 Stunden liefern nur Zuordnungsdaten; Volltexte werden danach
  einmal aus den vollständigen Threads geladen, mit 25 Nachrichten je Seite.
  Graph-Seitenlinks mit `@` statt `%40` bleiben exakt an dasselbe Postfach gebunden.
  Unterschiedliche Such-/Immutable-IDs werden über exakte Internet-Message-ID innerhalb
  desselben Threads abgeglichen; jeder Suchtreffer muss vollständig abgedeckt sein.
  Nur vorübergehende GET-Fehler/Timeouts werden höchstens dreimal versucht. Retry-After
  wird eingehalten; über 10 Sekunden geforderte Wartezeit stoppt die Prüfung explizit.
- Mailanhänge werden als vorhanden gekennzeichnet, ihre Inhalte nicht automatisch
  gelesen. Änderungen, die nur daraus hervorgehen, müssen manuell geprüft werden.
- Ein Responses-Aufruf mit bestehendem OPS_OPENAI_API_KEY oder OPENAI_API_KEY;
  Modell OPS_COPILOT_OPENAI_MODEL / OPENAI_MODEL / bestehender Default gpt-5-mini.
  Striktes Schema mit Pflichtschlüssel je Thread und kurzen Beleg-IDs. Wiederholte
  Mailabsätze werden einmal mit vollständigen Quellenverweisen übermittelt; es wird
  kein Verlauf abgeschnitten. Zitate werden aus Originalabsätzen rekonstruiert, nicht
  vom Modell geschrieben. Zahlen, zitierte Namen und Montageschablonen werden belegt.
  Einzelne ungültige Werte werden als offene Frage ohne Produktionswert dargestellt. Keine Tools, keine Nachrichten, store:false; Bild-URLs und
  Quellenlinks werden nicht an das Modell übermittelt.
- Trello nutzt die vorhandenen Credentials. Gekaufte Bildbytes werden hochgeladen,
  zurückgelesen und gehasht; ein externes URL-Attachment ist kein Inhaltsnachweis.
- Bestehender privater Supabase-Bucket customer-documents, Service Role.
  Pfad neontrip/sales/{sale}/{card}/{attachment}/{sha256}. Kein neuer Bucket,
  keine Policy, Migration, Queue oder Workflow. Vor jeder Entfernung unabhängiges
  Lesen und SHA-256-/Größenvergleich der Sicherung. 25 MB Obergrenze je Datei.

## Speicherung und Freigabe

supplier_sales.metadata.production_review hält die letzte Vorbereitung mit
Quellenstand. supplier_assignment_attempts hält Vorschau, Mitarbeiterentscheidungen,
Originalsnapshot und Fortschritt; metadata.production_handoff verweist darauf.
Beide Tabellen haben im Live-Lesecheck RLS und ausschließlich service_role-Policies.
Die API liefert Mailvolltexte und Sicherungen ausschließlich unter bestehender
Ops-Sitzung, Cache-Control private/no-store. Automations-Token autorisieren diese
Mitarbeiteraktionen nicht.

Vor Provider-Schreibzugriffen: aktuelle Bestellung/Mails/Karte vergleichen, Sale
per updated_at bedingt beanspruchen und vorhandenen Assignment Attempt reservieren.
Vorbereitungen und andere Metadaten-Schreiber dürfen den Fortschritt nicht verlieren.
Teilübergaben bleiben trotz gesetztem Shopify-Tag aktiv sichtbar. Die Listenbewegung
ist die letzte externe Freigabewirkung; danach Karte und Spitzenposition zurücklesen.

Ein erneuter Aufruf liest vorhandene Uploads (Name plus Bytehash) und Sicherungen.
Nach unklarer Verschiebeantwort wird der bereits erreichte Stand geprüft, nicht
erneut verschoben. Eine geänderte Quelle fordert eine neue Vorbereitung, solange
noch keine Produktionsfreigabe versucht wurde. Pending nach hartem Prozessabbruch
wird bewusst nicht automatisch übernommen: Assignment Attempt und Trello erst
manuell abgleichen. Keine Lease, kein Watchdog und kein blindes Wiederholen.
Eine bereits möglicherweise ausgelöste Produktion wird nicht automatisch rückgängig
gemacht oder mit geänderten Entscheidungen fortgesetzt.

## Prüfungen und verbleibender Betriebsnachweis

- Gezielte Tests: supplier-production-review.test.ts plus supplier-sales.test.ts und
  acceptance.test.ts. Einfacher Auftrag, getrennte 3D-/Mehrproduktfelder, alter
  Angebots-Thread/Logoänderung und abweichende Kabelposition, feste Mengen,
  Quellen-/Zahlenprüfung, volle Mails/Pagination, Sicherung, verlorene Upload-/
  Verschiebeantwort, neue Mail, fremde Kartenänderung, Doppelaufruf/Row-Claim und
  Sichtbarkeit bei Teilfehlern.
- Bestehender UI-Smoke verwendet weiterhin gemockte APIs. Die Legacy-Vergabetests
  wählen Saeid explizit; Quentin öffnet nun die Vorbereitung. Eine asynchrone
  Board-Aktualisierung wird vor der nächsten Supplier-Auswahl abgewartet.
- Zusätzlich wurde die echte Prüfkomponente in der lokalen App mit isolierter
  Test-API auf Desktop und Mobilansicht bedient, bis zur bestätigten Testübergabe.
- Vorab live read-only: customer-documents ist privat, erlaubt die benötigten
  Dateitypen; aktuelle Graph-gestützte Arrival-Läufe und Mailspiegel wurden gesehen.
  Das beweist die vorhandene Anbindung, nicht den neuen all-folder-Leseaufruf.
- Beide Betriebsnachweise wurden am 12. November mit der produktiven Ops-Identität
  erbracht (siehe unten). Der Anwendungskandidat ist weiterhin nicht veröffentlicht.
  Keine produktive Kundenkarte, Kundenmail oder Produktionsliste wurde für Tests verändert.

Release folgt OPERATIONS.md: vollständige Tests, TypeScript, Build, UI, sauberer
Diff/Commit, exact-SHA-Freigabe, codex-predeploy ops, codex-safe-push-main.
Code-Rollback benötigt ebenfalls eine freigegebene SHA. Dateiwiederherstellung:
Sicherung über production_file_backup herunterladen und gezielt auf derselben Karte
wiederherstellen; Originaltext liegt im Assignment Attempt. Ein Code-Rollback nimmt
keine bereits ausgelöste Produktion zurück.


## Nachbesserung nach Echtdatenprüfung (12. November 2026)

Die importierten Shopify-Positionen enthalten weiterhin die ursprüngliche `Offer Item ID`.
Die Vorbereitung verknüpft sie exakt mit `offer_snapshot.lineItems`; aktuelle Mengen,
Texte und Lieferpositionen bleiben erhalten. Fehlende, doppelte oder entfernte
Positionen und geänderte/ungültige Mengen stoppen die Vorbereitung. Die Bildauswahl
kommt ausschließlich aus dem angenommenen Snapshot. Eine fehlende Bildzuordnung
bei nur einem von mehreren Produkten darf nicht als Zubehör verborgen werden.
Der Aktualitätsvergleich hängt nicht mehr an austauschbaren Datenbank-Zeilen-IDs.
Ein Live-Lesecheck von 15 unzugeordneten NEONTRIP-Offers-Sales ergab 15 eindeutige
Positionszuordnungen und 14 vorhandene gekaufte Bildauswahlen. Ein Altfall hat weiterhin
keine Bildauswahl im Annahme-Snapshot.

KI-Abgleich: kurze stabile IDs, verpflichtende Thread-Schlüssel, deduplizierte
Originalabsätze, unveränderte Quellenchronologie und `reasoning.effort=low` beim
bestehenden Modell. Die Zusammenfassung der offenen Punkte kommt aus dem validierten
Ergebnis. Explizite wörtliche Logo-Korrekturen werden auch bei ausgelassenem KI-Befund
vorgelegt. Bei unsicherer Projektzuordnung muss die Mitarbeiterin die Korrektur dem
Auftrag zuordnen; die zugehörige Mailentscheidung wird mit derselben Auswahl gespeichert.
Eine automatische Projektzuordnung anhand desselben Absenders findet nicht statt.

Markdown-UPDATE/Additional-Information-Hinweise werden unabhängig vom Modell auf
Auslassungen geprüft. Gleiche Maße mit cm/mm, Dezimalkomma, Multiplikationszeichen,
Farbübersetzungen und anderer Farbreihenfolge erzeugen keinen Scheinkonflikt.
Überholte Angaben können keine gekauften Produktionsfelder löschen. Fragen werden
niemals als Größe/Farbe eingesetzt. Ausdrücklich ungeklärte Produktionsdetails bleiben
auch dann eine Pflichtfrage, wenn das Modell sie als Ergänzung bezeichnet.

Bedienung: fertige Karte zuerst als Vorschau; „Text anpassen“ bei Bedarf. Belegte
Ergänzungen sind übernommen und zusammengeklappt, Konflikte bieten konkrete Knöpfe.
Eine einzige Vektordatei wird zum Behalten vorgeschlagen; unklare Bild-/PDF-Varianten
benötigen weiterhin die Dateiauswahl. Keine rein optische automatische Variantenwahl.
Entfernen bleibt an die vorhandene bytegeprüfte Sicherung gebunden. Cover und aus der
bestellten Lieferleistung bestimmte Zielliste sind vorausgewählt. Ein ausdrücklicher
Freigabeknopf ersetzt das zusätzliche allgemeine Bestätigungs-Häkchen.

Echtdatenprüfung: sechs echte Aufträge mit zuvor vollständig gelesener Korrespondenz,
erneut gelesenen Bestell-/Kartenständen und echten Responses-Aufrufen. Der letzte Lauf
brauchte 8,2 s (Apel), 19,0 s (Eisedicht) und 19,4 s (Autoland). Apel ergibt einen
nutzbaren Entwurf, Eisedicht erkennt Claim und Kabelkonflikt. Autoland zeigt EPS/RAL und
offene Montage; sein alter Snapshot hat kein gekauftes Bild, daher bleibt die Freigabe
blockiert. Ritter benötigt eine eindeutige Quentin-Karte; Saeid und Shopify-only bleiben
in ihren bestehenden Wegen. Bereits produzierte Karten werden nicht erneut freigegeben.

Diese Läufe sind lokale Replays echter Daten mit echter KI; DB-/Trello-Schreibzugriffe
wurden abgefangen. Reale Kundenkarten wurden nicht als Testobjekte verändert. Die
Outlook-Suche lieferte beim abschließenden Aktualisieren einen internen Connectorfehler,
während das Profil support@neontrip.de erreichbar blieb. Maildaten stammen deshalb aus
dem vollständigen Abruf derselben Sitzung. Teilweise fehlende Conversation-IDs wurden
im Test aus dem Mailspiegel bzw. ersatzweise Betreffgruppen gebildet. Das ist kein Ersatz
für einen Test des echten Graph-Readers und der Dateiablage unter Ops-Runtime-Identität.
Dieser zunächst offene Nachweis wurde anschließend separat erbracht (siehe unten).
Kein Livegang und keine Produktionsfreigabe wurden durchgeführt.

Die bestehende UI-Smoke-Prüfung deckt zusätzlich die Quentin-Prüfmaske, eine belegte
Entscheidung ohne Pflichttext, Dateientscheidung, responsive Ansicht, Abbruch und
Bestätigung der unbezahlten Vergabe sowie den zurückgelesenen Übergabestand ab.
Eine separate lokale Ansicht mit dem echten Apel-Entwurf wurde auf 1440/390 px geprüft.
Der IAB hing beim Zahlungsdialog; der entsprechende Ablauf wurde im bestehenden
isolierten Chromium-Smoke mit Dialog-Handler erfolgreich bis zum Ende geprüft.

## Produktive Identitätsprüfung (12. November, 21:08–21:17 UTC)

Der bestehende HTTPS-Zugang `https://coolify.fuajob.online` stellt das Terminal wieder
bereit. Beim direkten IP-Zugang waren die Ports 6001/6002 nicht erreichbar. Keine
Firewall-, Berechtigungs-, Credential- oder Serveränderung war nötig. Die Anwendung
lief unverändert auf `d4cd4172a708862f8a41a2694efa0c29db479d0a`; geprüft wurden die
Kandidatenfunktionen als temporäres, hashverifiziertes Skript im laufenden Ops-Container,
mit dessen vorhandenen Umgebungsvariablen. Es gab keinen Feature-Deploy und keinen Neustart.

Der erste echte Reader-Test fand drei Probleme: ein Such-Timeout, einen transienten
Graph-HTTP-500-Fehler und die abweichende URL-Kodierung im Seitenlink. Der reduzierte
Metadatenabruf zeigte außerdem unterschiedliche Such-/Immutable-IDs. Die oben
beschriebene Reparatur ist durch Regressionstests und folgenden Wiederholungslauf belegt:

| Fall | Vollständige Nachrichten | Eingang / Ausgang | Threads | Dauer |
| --- | ---: | ---: | ---: | ---: |
| #NEONT4849 | 5 | 1 / 4 | 5 | 2,9 s |
| #NEONT4823 | 24 | 5 / 19 | 9 | 14,0 s |
| #NEONT4839 | 16 | 3 / 13 | 11 | 4,9 s |

Alle 45 Nachrichten wurden als volle Text-Bodies gelesen. Die wörtliche Logo-Korrektur
aus dem älteren Eisedicht-Verlauf wurde dabei gefunden. Im erfolgreichen Lauf trat
erneut ein HTTP 500 auf, den der begrenzte Lese-Retry erfolgreich auffing. Diese Zeiten
messen nur den Mailabruf, nicht KI-Aufbereitung oder Produktionsübergabe.

Dateiablage: ein isolierter synthetischer Text mit 97 Bytes wurde im vorhandenen privaten
`customer-documents` gespeichert und zweimal unabhängig zurückgelesen. Bytegleichheit
und SHA-256 stimmten überein; Dauer 1,2 s. Die Storage-Tabelle bestätigte den gespeicherten
97-Byte-Testdatensatz. Kein Kundenanhang wurde entfernt. Die synthetische Datei bleibt
als Nachweis unter Test-Sale `00000000-0000-4000-8000-202611120001` erhalten; temporäre
Prüfskripte/Protokolle liegen ausschließlich unter `/tmp` des Containers.

Abschließende DB-Gegenprüfung: auf allen sechs Testfällen weiterhin keine
`production_review` und keine `production_handoff`. Keine Kundenmail, Vergabe, Shopify-
oder Trello-Mutation wurde ausgelöst. Die Mailprüfung bleibt bei fehlenden Volltexten,
nicht abgedeckten Suchtreffern oder überschrittenen Grenzen ausdrücklich offen.

## Vereinfachte Prüfschritte (16. November 2026, Kandidat vor Livegang)

Produkttext-Zuordnungsfragen bei mehreren gekauften Designs werden gemeinsam neben
nummerierten Bildern und Größen angezeigt. „Nach gekauften Designs produzieren“ ist
eine ausdrückliche visuelle Mitarbeiterentscheidung: Die bestehende Prüfnotiz hält die
gekauften Bildnamen und Größen fest, die unbewiesene Textzuordnung aus der Mail wird
nicht übernommen. Abweichungen können weiterhin einzeln dokumentiert werden.
Mailzuordnungs-, Lieferschein- und technische Fragen bleiben getrennte Entscheidungen.

Noch offene, entfernbar markierte Rasterbilder können gemeinsam zum Behalten oder
gesicherten Entfernen ausgewählt werden. Dateiendung und MIME-Typ müssen passen.
PDFs, Vektoren, geschützte Dateien und bereits getroffene Entscheidungen werden nicht
überschrieben. Gleichnamige Dateien tragen unterscheidbare Nummern. Der Zähler zeigt
die tatsächlichen Prüfschritte; serverseitig muss weiterhin jede Datei-ID entschieden
sein. Die Sammelknöpfe ändern nur den Entwurf. Sicherung, Entfernen, Zahlungsbestätigung
und Produktionsfreigabe bleiben am bestehenden Freigabeablauf.

Eine alte Kartenbreite wie 125 cm ist kein Konflikt zur bestellten Größe 125 × 43 cm.
Nur die exakt gleiche erste Dimension wird normalisiert; neue Mailangaben, andere Maße
oder zusätzliche Einschränkungen bleiben offen. Der exakte alte Hinweis „Update white
backboard“ wird bei genau einem ausdrücklich mit weißer Rückseite bestellten Produkt
als belegtes CHECK INFO erhalten. „Loose Letters“ gegen „Rechteckig Weiß“ bleibt ein
echter Konflikt. Montageschablone und hintere Kabelführung bleiben erhalten.

Lokale Replays mit den vollständigen gespeicherten produktiven Quellen und je einem
neuen echten KI-Aufruf, anschließend Bedienprüfung der lokalen Maske:

| Fall | Volltexte | Offene Prüfschritte | Nach zwei ausdrücklichen Auswahlen | Dauer Vorbereitung |
| --- | ---: | ---: | --- | ---: |
| Amazon #NEONT4857 | 88 | 4 | Lieferschein und 1 PDF offen; Designs bestätigt, 3 Bilder ausgewählt | 17,7 s |
| Kinderarztpraxis #NEONT4856 | 16 | 5 | 3 PDFs offen; bestellte Rückseite bestätigt, 6 Bilder ausgewählt | 15,3 s |
| Apel #NEONT4849 | 5 | 2 | unverändert Bild und PDF offen; EPS behalten, Double line lighting erhalten | 11,2 s |

Alle drei Läufe haben null ungeklärte Mailzuordnungen. Produkt- und Bildidentitäten,
Bild-Hashes, Mengen, Bestell-/Mail-Hashes sowie sämtliche Quelltexte bleiben identisch.
Die lokale Kartenrekonstruktion enthält keine ursprünglichen Trello-Dateigrößen und
Vorschaubild-Arrays; ihr Karten-Hash ist deshalb kein erneuter Live-Aktualitätsnachweis.
Anhanginhalte wurden nicht neu analysiert. Die Zeiten messen lokale Vorbereitung mit
echter KI und Bildabruf, nicht einen neuen produktiven Graph-/Storage-Durchlauf.

Verifikation: 34 fokussierte Tests; Gesamtsuite 1.812 bestanden, 2 Plattform-Skips,
0 Fehler; 8 Deployment-Tests, TypeScript, Produktionsbuild und erweiterter UI-Smoke
bestanden. Der UI-Smoke prüft die Bildgruppe, separate PDF-Pflichtentscheidung, weiterhin
gesperrte Freigabe und unveränderte Zahlungsbestätigung; 390 px ohne Überlauf.
Beim Gesamtlauf wurde der TAP-Reporter explizit gesetzt, weil der bestehende verschachtelte
QC-Test dessen Ausgabeformat erwartet. Keine fachliche Änderung dafür.

Abschließende produktive Leseprüfung um 11:57:44 UTC: alle drei Aufträge unzugeordnet,
keine Übergabe und je null Vergabeversuche; gespeicherte Prüfentwürfe unverändert.
Amazon und Kinderarztpraxis weiterhin Zahlung offen, Apel bezahlt/bestätigt.
Dieser Kandidat wurde nicht gepusht oder veröffentlicht und kein Auftrag freigegeben.

## PDF- und Lieferscheinprüfung (Kandidat 2026-11-16, vor Livegang)

Der vorhandene Prüfentwurf erhält optional `documents`; keine Datenbankmigration,
neue Queue oder neue Anbindung. Nach dem bestehenden Mailabgleich liest Ops die
hochgeladenen Trello-PDFs und – bei belegtem Lieferscheinwunsch – PDF-Anhänge der
zugeordneten eingehenden Nachrichten über dieselbe Graph-Identität. Signaturen,
verknüpfte Dateien und andere Kundenverläufe werden nicht als PDFs geladen.

Der zusätzliche strukturierte OpenAI-Aufruf sieht alle gelesenen PDF-Seiten,
extrahierten Text und die unverändert gebundenen gekauften Bilder. Belege werden
über erlaubte, dokumentgebundene Snippet-IDs auf Originaltext/Seiten zurückgeführt.
Maximal sechs Dokumente, sechs Seiten pro Datei, sechzehn Seiten insgesamt,
10 MiB pro PDF und 1600 Pixel pro gerenderter Seite; Überschreitung, unlesbare
Dateien, Providerfehler oder unbelegte Ausgabe bleiben ausdrücklich manuell.
Der optionale Pixeldeckel im bestehenden PDF-Renderer verändert dessen bisherige
Versandetikett-Defaults nicht.

PDF-Vorschläge sind zunächst **nicht ausgewählt**. Die Mitarbeiterin übernimmt
belegte Behalten-/Entfernen-Vorschläge ausdrücklich gemeinsam oder entscheidet
einzeln. Aktuelle technische Abweichungen bleiben separat sichtbar. Die einzige
bzw. neueste technische Zeichnung wird nicht allein aufgrund eines KI-Vorschlags
zur Sammelentfernung angeboten; bei mehreren Produkten wird kein Ersatz zwischen
verschiedenen Produktzeichnungen unterstellt. Bestehende Entscheidungen und
nicht sicherbare Dateien werden nicht überschrieben.

Beim Lieferschein ist die Ein-Klick-Bestätigung nur verfügbar, wenn genau ein
vollständig ausgewerteter Lieferschein ohne offene Abweichung vorliegt und sein
zusammenhängender Empfängerblock Name/Firma, Zusatz, Straße, PLZ und Ort der
angenommenen Lieferadresse enthält. Der Block muss im PDF-Text belegt sein;
Absender-/Fußzeilen dürfen keinen Treffer liefern. Keine Adresse wird geändert.
Die interne Prüfnote wird erst beim Klick gesetzt. **Dies ist keine Dateiübernahme
auf die Trello-Karte und kein Beleg, dass der Lieferschein der Sendung beiliegt.**
Die UI weist auf das separate Bereitstellen der Versandbeilage hin.

Vor einer späteren freigegebenen Übergabe werden die ausgewerteten Maildateien
über ihre exakten IDs erneut gelesen und per SHA256 verglichen; neue/fehlende
Anhänge oder geänderte Bytes verlangen einen neuen Entwurf. Der bestehende
manuelle Fallback bleibt für nicht KI-ausgewertete Dateien erhalten. Titel,
Produktfelder, Zahlung und Freigabe werden aus Dokumentvorschlägen nie automatisch
geändert. Die vorhandene private Sicherung und Verifikation vor tatsächlichem
Trello-Löschen bleibt unverändert.

Die genaue Maßprüfung verwendet zusätzlich den PDF-Vektortext: ausdrücklich
angegebene cm-Maße werden ohne Rundung gegen die angenommenen Produktmaße
verglichen, sofern die vollständige Dimensionsmenge vorliegt. Die KI darf etwa
46,09 cm nicht als identisch mit 46 cm darstellen. Unterschiede werden nicht zur
Neuzuordnung von Produkten verwendet. Eine durch eine konkret benannte spätere
Zeichnung ersetzte Einprodukt-Zeichnung bleibt als ältere Version erkennbar;
fehlende optionale Farb-/Kabelbeschriftungen erzeugen keine doppelte Rückfrage,
wenn die Bestellung diese Werte bereits vorgibt. Unbekannte Dokumente bleiben
manuell, eine ausdrücklich bezeichnete ursprüngliche Angebotsanfrage mit
Beispielbild wird als Referenz eingeordnet.

### Korrektur Lieferschein und auftragsweite Versandhinweise (2026-11-16)

Ziel: Ein frei formulierter KI-Prüfpunkt darf die Lieferschein-Auswertung nicht
verhindern. Die belegte Bitte zum Mitsenden erzeugt deshalb immer den kanonischen
Prüfpunkt `check-delivery-note`; Dokumentauswertung und Bestätigung verwenden
diese ID. Weitergehende freie Fragen bleiben erhalten. Ein später nachgereichter
Anhang wird über die bestehenden zugeordneten Eingangsmails gefunden.

Reine, vollständig belegte Hinweise zum gemeinsamen Versand und Beilegen des
Lieferscheins werden vor der Produktbindung als auftragsweit normalisiert.
Die erlaubten vollständigen Formulierungen sind eng begrenzt; zusätzliche
technische Angaben, Adressänderungen, Zusagen oder fehlende Belege bleiben in der
bisherigen Produktprüfung. Die gemeinsame Bestätigung gekaufter Designs erkennt
auch die beobachtete Mischform „Zuordnung der texts … p1 … p2“. Englische
Versand-, Adress- und technische Fragen werden nicht damit quittiert.

Nachbar und Wirkung: Produkt-/Bildzuordnung, Montageschablone, Belege, PDF-Grenzen,
Archivierung, Zahlungsentscheidung und Produktionsfreigabe bleiben unverändert.
Diese Korrektur erzeugt ausschließlich interne Vorschläge; sie gibt keinen
Auftrag frei und übernimmt keinen Lieferschein in Trello.

Verifikation vor Veröffentlichung: 46 fokussierte Tests, Gesamtsuite 1824 bestanden
(2 Plattform-Skips), 8 Deploy-Tests, Typprüfung und Build erfolgreich. Lokaler
Replay mit echten aktuellen Auftrags-/Maildaten und den Original-PDFs sowie
echten KI-Aufrufen: Amazon-Lieferschein vollständig (2 Seiten), Empfängerblock
passt deterministisch, keine offene Versand-Produktzuordnung; UI 3 → 2 → 1
Prüfschritt nach Lieferschein- und Bildbestätigung. Die technische Maßabweichung
bleibt manuell. Schreibzugriffe auf Produktionssysteme waren abgefangen.

Kinderarztpraxis als Gegenprobe: 3 PDFs/4 Seiten gelesen; gekaufte Zuordnung,
Schablone und Kabelabgang bleiben erhalten. Der frische Modelllauf stellte eine
zusätzliche Frage zur vormontierten Rückplatte und ließ die alte Referenz manuell
(6 Schritte, nach PDF-/Bild-Sammelauswahl 4). Dieselbe Antwort liefert mit der
vorherigen und neuen Validierung identische Ergebnisse; diese Modellschwankung
ist durch die Amazon-Korrektur nicht behoben. Kein Auftrag wurde freigegeben.
Der produktive Mail-PDF-Lauf der neuen Fassung steht bis zur ausdrücklich
genehmigten Veröffentlichung aus.

### Ergänzung Rückplatte und alte Referenz (2026-11-16)

Ziel: Bestätigte Vormontage auf einer bestellten Rückplatte ergänzt die
Produktionsanweisung und ersetzt nicht das Feld `Included: Mounting template`.
Der Mailprompt trennt diese Angaben. Die beobachteten reinen
`Included`-Vormontagevorschläge werden zusätzlich deterministisch als Ergänzung
normalisiert, wenn genau ein Produkt mit Rückplatte vorliegt und die letzte
zugeordnete Kundenäußerung zur Platte die Vormontage positiv bestätigt.
Der konkrete Satz wird als Beleg ergänzt; eine frühere Angebotsfrage, zitierte
Historie oder spätere Ablehnung genügt nicht. Weitere technische Angaben werden
dadurch nicht automatisch akzeptiert.

Eine explizite ursprüngliche Gestaltungsanfrage mit nachweisbar späterer,
zugeordneter Ersatzzeichnung kann gemeinsam mit der alten Zeichnung zur gesicherten
Entfernung vorgeschlagen werden. Rein historische Wunschmaße werden dabei nicht
erneut zu offenen Abweichungen. Eigenständige Montage-/Kabel-/Schablonenhinweise,
unvollständiger Ersatz, unbekannte Reihenfolge und mehrere Produkte bleiben
außerhalb dieser Vereinfachung. Technische Maßblätter mit den eindeutigen
Produkt-/Material-/Rückplattenfeldern und cm-Maßen werden auch dann als Zeichnung
behandelt, wenn das Modell sie als `other` bezeichnet; der Schutz der
einzigen/neuesten Zeichnung gilt weiter. Fehlende Wiederholung einer bereits
belegten Vormontage ist keine zusätzliche PDF-Frage. Widersprechende Angaben
wie Loose Letters oder Outdoor bleiben sichtbar.

Nachbar/Wirkung: Gekaufte Produktbilder, Felder und Schablone bleiben unverändert;
kein Schema, Provider, Workflow oder Freigabeschritt ändert sich. Dateivorschläge
werden weiterhin ausdrücklich im Entwurf bestätigt und erst bei separat
freigegebener Produktion gesichert/entfernt.

Verifikation vor Veröffentlichung: beide echten Fälle mit frischer Mail- und
PDF-KI sowie die zuvor fehlerhaften KI-Antworten erneut lokal durchgespielt.
Kinderarztpraxis: 3 PDFs/4 Seiten gelesen, zwei alte PDFs gemeinsam vorgeschlagen,
Vormontage/Schablone/Kabelabgang erhalten, UI 4 → 3 → 2 → 1 durch Behalten des
bestellten Rückplattenwerts, PDF-Sammelbestätigung und Bildauswahl. Offen bleibt
die aktuelle Zeichnung mit Rückplatten-/Einsatzortabweichung. Amazon: Lieferschein
2 Seiten gelesen, Adresse passend, UI weiterhin 3 → 2 → 1; genaue Maßabweichung
bleibt offen. Beide Freigabeschaltflächen blieben gesperrt. Aktuelle
Bestellsnapshots und Positionsinhalte wurden lesend gegen die Testdaten
abgeglichen (natürlicher Sync erneuerte nur interne Zeilen-IDs/Zeitstempel).
Produktive Prüfentwürfe, Supplier und Vergabeversuche blieben unverändert.
Tests: 48 fokussierte Prüfungen, 1826 bestandene Gesamttests/2 Plattform-Skips,
8 Deploy-Tests sowie Typprüfung, Build und lokale Bedienprüfung. Neue produktive
Prüfentwürfe erfordern weiterhin den freigegebenen Livegang; die Tests hier sind
lokale Replays mit abgefangenen Produktionsschreibzugriffen.

## Bereits manuell in Trello vergebene Aufträge

Lokal ergänzt am 18.11.2026; Veröffentlichung und produktiver Nachweis stehen aus.

- **Ziel:** `Bereits in Trello vergeben` sucht die aktuelle Quentin-Karte. Die Mitarbeiterin bestätigt, dass Angaben und Dateien manuell geprüft und die Karte bereits zur Produktion übergeben wurden. `In Ops übernehmen` nutzt den bestehenden `assign_supplier`-Pfad mit `manualTrelloHandoff`, ohne Mail-, PDF- oder KI-Prüfung.
- **Nachbar:** Der normale Prüf-/Freigabeweg bleibt erhalten. Die manuelle Übernahme braucht Lieferdatum und Zahlungsentscheidung; offene Kundenänderungen, stornierte/erstattete Aufträge, fremde oder archivierte Karten sowie widersprechende Auftragsmarker bleiben gesperrt. Die Karte muss die exakte Auftragsnummer oder Request-ID tragen. Laufende/teilweise Vergabeversuche werden nicht überschrieben. Ein bereits vorbereiteter, noch nicht freigegebener KI-Entwurf bleibt als Historie gespeichert.
- **Wirkung:** Ops speichert die menschliche Bestätigung mit Person, Zeitpunkt, Karten-ID, Liste und Karten-Prüfsumme in den vorhandenen Metadaten und im bestehenden Vergabeversuch/Audit-Ereignis. Der vorhandene Shopify-Supplier-Tag-Sync und gegebenenfalls die konfigurierte interne Aufgabe laufen einmal. Trello-Titel, Beschreibung, Dateien, Cover und Listenposition werden nicht geschrieben. Nach erfolgreichem Shopify-Abgleich wird der bestehende Status `in_production` gesetzt; bei Sync-Fehler bleibt `assigned` mit dem vorhandenen Shopify-Retry und der Produktionsbestätigung sichtbar. Es werden keine neuen Tabellen, Workflows oder Queues benötigt.
- **Zuordnung:** Die Suche berücksichtigt den tatsächlichen Archivstatus und bevorzugt die exakte Auftragsnummer vor Request-ID und Kundenname. Mehrere Treffer bleiben zur Auswahl offen. Eine archivierte alte Anfragekarte darf eine aktive Produktionskarte nicht verdrängen.
- **Nachweis:** Fokussierte Regressionen in `tests/quotes/supplier-sales.test.ts` prüfen Übernahme, erhaltene Entwurfshistorie, Replay auch mit anderem Datum, konkurrierenden Row-Claim, unveränderte normale Vergabe und Ablehnung falscher/archivierter Karten vor Provider-Schreibzugriffen. Die UI wird zusätzlich mit einer isolierten Kopie des aktuellen realen Falls geprüft; dies gibt keinen echten Auftrag frei.
- **Rollback:** Gezielter Code-Revert nach dem Release-Gate in `OPERATIONS.md`. Bereits protokollierte menschliche Übergaben und Shopify-Tags nicht löschen oder erneut ausführen.


## Englischer Produktionstext: Reihenfolge und Erhalt (2026-12-02)

Status: lokal implementiert, Veröffentlichung benötigt den geprüften vollständigen Commit.

- Ziel: `Update:` zuerst, kurze Stichpunkte zu erkannten Abweichungen bzw. ergänzten
  Produktionsangaben gegenüber der geprüften Kartenbeschreibung. Danach
  `Additional Information:` mit sämtlichen übernommenen Sonderhinweisen und der
  manuellen Vergabenotiz; danach vollständige Produktfelder, Mengen, Zubehör und Request-ID.
- Strukturierte Kartenfelder werden mit den finalen, menschlich entschiedenen Werten
  verglichen. Gleichwertige Schreibweisen von Maßen (`70x55cm`/`70 × 55 cm`) sind
  keine Größenänderung. Mehrdeutige historische Werte werden nicht als eindeutiger
  Vergleich ausgegeben. Mehrere Produkte brauchen explizite Product-N-Abschnitte;
  aus unstrukturiertem Kartentext wird keine Produktzuordnung geraten.
- Bestätigte Zeichnungs-Größenupdates behalten ihre exakten Maße, Dokumentreferenz,
  Bindung an Dateihash und Entscheidung. Titelmarker `UPDATE NEW SIZE` bleibt bestehen;
  der Beschreibungsabschnitt heißt nun `Update:`. Alte bereits bestätigte Textfassungen
  bleiben zur Wiederaufnahme desselben Übergabeversuchs validierbar; kein Rewriting
  eines laufenden/abgeschlossenen Handoffs.
- Der bisherige reine Übersetzungshelfer liegt jetzt in `supplier-production-text.ts`
  und wird von Import sowie Browser-/Servervorschau gemeinsam verwendet. Ergänzt sind
  die beobachteten Grün-/Türkis-Schreibweisen, Outdoor IP67, seitliche Auslegermontage
  und weiße rechteckige Rückplatten. Unbekannte Angaben bleiben vollständig erhalten;
  dies ist kein allgemeiner Übersetzungsdienst. Wörtlicher Text/Schrift wird nicht übersetzt.
- Inline-Kartenhinweise wie `UPDATE 3D DOUBLE Sided Lightbox` werden auch bei
  ausgelassenem Modellhinweis als belegte offene Entscheidung erhalten. Nicht anhand
  eines einzelnen Titels ungeprüft eine technische Ausführung bestätigen. Kein Kürzen
  an Trennzeichen, keine Längenabschneidung von Sonderhinweisen. Modellanweisungen
  verlangen knappe englische Stichpunkte unter Erhalt sämtlicher Einzelangaben.
- Bestehende automatische Entwürfe erhalten beim Öffnen die aktuelle Textdarstellung
  und verlieren bei tatsächlicher Textänderung ihre alte Vorschau-Bestätigung. Die
  neue Fassung wird über die unveränderte revisionierte Entwurfsablage gespeichert;
  die geladene Vergleichsbasis darf nicht in-place überschrieben werden. Manuelle Texte,
  Entscheidungen, Dateiauswahl und vorherige Entscheidungen bleiben erhalten.
- Nachbar/Wirkung: Keine neue Queue, Migration, KI-Aufrufart oder Workflowänderung.
  Freigabe, Zahlung, Dateisicherung, bestätigte Größen, manuelle Texte und
  Wiederaufnahme bleiben im bestehenden Ablauf. Nur die bestätigte Vorschau wird
  nach ausdrücklicher Freigabe projiziert; geänderte Trello-Karte stoppt weiterhin
  vor Upload/Kartenänderung/Listenbewegung. Keine echten Aufträge für Tests verändern.
- Rückweg: Gezielter Revert des freigegebenen Codecommits nach normalem Release-Gate.
  Keine automatische Rückänderung von Entwürfen oder bereits freigegebenen Karten.
- Prüfungen: bestehende Quote- und UI-Suiten; Regressionen für gleichbleibende Maße,
  explizite Doppelseitigkeit, Übersetzung/literalen Logotext, Zubehör/Mengen/Request-ID,
  abgelehnte/offene Hinweise, manuelle Notiz, alte Größenfreigabe sowie geänderte Karte.
  UI prüft Wechsel eines alten Automatiktexts mit neuer Speicherung, unveränderten
  Entscheidungen und erneuter Bestätigung; vorhandene Tests decken manuelle Texte ab.

Verifiziert am 02.12.2026: 222 gezielte Tests; vollständige Quote-Suite
1.998 Tests / 1.996 bestanden / 2 bestehende Skips / 0 Fehler. Produktionsbuild
und separate TypeScript-Prüfung bestanden. Bestehender UI-Smoke vollständig
mit synthetischer Historie und komplexem Referenzfall bestanden, jeweils keine
Browserfehler und kein horizontaler Überlauf bei 390 px. Alle UI-Provideraktionen
waren gemockt; kein Live-Sync, keine echte Entwurfs-/Kartenänderung oder Freigabe.
Die initiale UI-Prüfung gegen einen unkonfigurierten lokalen Produktionsserver
war wegen fehlendem Zugang abgewiesen; erfolgreich geprüft wurde anschließend
im vorgesehenen lokalen Entwicklungsmodus mit identischem Anwendungscode.

## Konfigurator-Platzhalter und Titelbild – 03.12.2026

Ziel: Konfigurator-Sales übertragen kein Produkt-/Platzhalterbild als Approved Design.
Der vorhandene `isConfiguratorSale`-Detektor (Konfigurator/configurator/_cpc) wird
für die gemeinsame Bildauswahl und die Vergabe-/Retry-Aufrufer wiederverwendet.
Vorschau nennt den Ausschluss; ein direkter Upload stoppt vor Trello-Zugriff.
Die gewöhnliche Quentin-Vergabe und ihr Retry laufen ohne Bild-Upload weiter.
Ein etwaiger gespeicherter geprüfter Konfigurator-Entwurf darf keine Bilder
übertragen: dafür ist der bestehende manuelle Vergabeweg zu verwenden.

Nachbar: reguläre angenommene Designs bleiben exakt über Offer Item ID zugeordnet.
Titel, Description, Lieferdaten, Supplier, bezahlter Status und bestehende Anhänge
werden durch diese Korrektur nicht umgeschrieben oder gelöscht. Die ausdrücklich
gewählte Cover-Produkt-ID im geprüften Handoff bleibt unverändert. Kein Backfill.

Wirkung: der ältere Upload setzt neue Anhänge mit setCover=false, liest die Karte
zurück und setzt ausschließlich idAttachmentCover. Bei mehreren Designs bleibt
ein bereits als Cover verwendetes gekauftes Design erhalten; ansonsten wird das
erste gekaufte Design verwendet. Nach dem PUT werden Board, offene Karte,
Anhangsbestand und tatsächlich gesetztes Cover erneut gelesen. Erst dann wird
der Erfolg gespeichert. Vorhandene Anhänge werden auch nach fehlender Antwort
oder Metadatenkonflikt wiederverwendet. Ein nicht bestätigtes Cover bleibt Fehler.

Nachweis: gezielte Tests prüfen Konfigurator-Vorschau, direkten Upload, Vergabe
und Retry, regulären Upload mit Cover, mehrere Designs, fehlgeschlagenes Cover,
verlorene Antwort und bestehende Metadatenkonflikte. 236 gezielte Tests bestanden;
Gesamtsuite 2.015 bestanden, zwei bestehende Skips. Typprüfung, Produktionsbuild
und vorhandener vollständiger UI-Smoke bestanden (keine Browserfehler, kein
horizontaler Überlauf bei 390 px). Unter lokalem Node wurde für die Gesamtsuite
der vorhandene TAP-Reporter benötigt; kein fachlicher Testfehler. Keine echten Provider-Writes.
Veröffentlichung benötigt die Freigabe des neuen exakten Commits. Rückweg: gezielter
Code-Revert mit regulärem Release-Gate; bereits gesetzte Titelbilder werden dadurch
nicht automatisch zurückgesetzt.

### Ergänzung am 04.12.2026 nach echtem Konfigurator-Fall

Der zuvor geprüfte Kandidat c04ab522 erkannte die alte Bezeichnung Konfigurator,
configurator und _cpc, aber nicht den aktuellen Artikelnamen NEONTRIP Konfiguration.
Das wurde an #NEONT4898 belegt. Der unveröffentlichte Kandidat wurde daher um
genau diese Bezeichnung ergänzt; allgemeiner Freitext wie individuelle Konfiguration
wird nicht neu als Konfigurator eingestuft. Regressionen prüfen den aktuellen
normalisierten Artikel ohne SKU/CPC, Vorschau, direkten Upload und den geschützten
geprüften Vergabeweg. Vorhandene Supplier-Auswahl bleibt unverändert.

Der Kandidat enthält die aktuelle origin/main-Basis4518d06c und deren separate
Offers-Anfragenreferenz-Korrektur unverändert. Keine Live-Veröffentlichung dieser
Bildänderung ohne neue exakte Commit-Freigabe.

Prüfung der Ergänzung: 239 gezielte Tests, Gesamtsuite 2.021 bestanden/2 bestehende Skips,
TypeScript, Produktionsbuild und vollständiger bestehender UI-Smoke bestanden.
Keine neuen produktiven Bild-Uploads als Test.


## Konfigurator-Kennung bei manueller Übernahme – 04.12.2026

Lokal repariert, noch nicht veröffentlicht. Der produktive Übernahmeweg lehnte eine bereits übergebene Konfigurator-Karte trotz exakter `[SHOPIFY-CONFIGURATOR:orderId:lineItemId]`-Kennung ab, weil er nur Auftragsnummer oder Request-ID akzeptierte.

- Ziel: Bestehende manuelle Übernahme erkennt zusätzlich die exakte Shopify-Bestell- und Positions-ID. Nur ein einzelner aktueller Artikel mit positiver Menge und genau einem passenden Kartenmarker genügt für diese zusätzliche Zuordnung; mehrere Artikel werden dadurch nicht pauschal abgeschlossen. Numerische IDs und Shopify-GIDs werden gleich behandelt.
- Nachbar: Normale Request-ID-/Auftragsnummer-Prüfung, Fremdboard-, Archiv-, Zahlungs-, Änderungs- und Wiederholungsschutz bleiben erhalten. Widersprechende Request-IDs werden auch bei passender Konfigurator-Kennung abgelehnt. Kein Namensvergleich als Freigabe und keine Ausnahme für bereits hochgeladene Bilder.
- Wirkung: Derselbe bestehende manuelle Abschluss mit Shopify-Kennzeichnung und Ops-Audit; weiterhin keine Trello-Schreibzugriffe. Kein Schema, Workflow oder neuer Vergabeweg.
- Nachweis: Der vorhandene API-/Vergabetest prüft normale Kennung, numerischen Konfigurator und GID-Konfigurator jeweils bis in_production samt Replay ohne doppelte Shopify-Wirkung und ohne Trello-Schreiben. Negative Fälle prüfen fremde Bestellung/Position, gemischte Marker, keine/mehrere Positionen, Menge null und widersprechende Request-ID vor jedem Schreibzugriff. Vor dem Fix scheiterten die ergänzten Fälle; danach bestehen sie. Produktiver Nachweis benötigt Veröffentlichung des exakten geprüften Commits.
- Rückweg: Gezielter Code-Revert über die vorhandenen Release-Gates. Bereits gespeicherte Übergaben und Shopify-Tags weder löschen noch erneut ausführen.

Abweichende Request-IDs bleiben eine getrennte Datenklärung, keine Code-Ausnahme: Bei bestätigter bewusster Kartenwiederverwendung kann die Anfragezuordnung gezielt zum angenommenen Angebot korrigiert werden. Die alte Referenz bleibt dokumentiert; Produktionsangaben, Dateien, Cover und Liste bleiben erhalten. Erst danach wird derselbe bestehende manuelle Übernahmeweg verwendet.

Lokale Abschlussprüfung 04.12.: Gesamtsuite 2029 Tests, davon 2027 bestanden und zwei bestehende übersprungen; TypeScript und Produktionsbuild bestanden. Keine Veröffentlichung dieser Codekorrektur.

## Reparatur der Vorbereitung am 17.12.2026

Die Text- und PDF-Prüfung verwenden gemeinsam `supplierReviewModel()`. Für die
abgewiesenen Modellnamen `gpt-5` und `gpt-5-mini` sowie bei fehlender Konfiguration
wird `gpt-5.4-mini` gewählt. Andere konfigurierte Modelle bleiben erhalten.
Der Textabgleich meldet fehlendes Guthaben und nicht verfügbare Modelle
getrennt, ohne Anbietertexte zu speichern. Ein erfolgreicher Modellabruf per
GET allein belegt keine funktionierende Auswertung.

Nur beim Vorbereiten bündelt `preparationItems` zwei identische Shopify-Zeilen
mit derselben Angebotsposition, verschiedenen Shopify-IDs, zusammenpassenden
Cent-Markierungen `lower` und `upper` und bestätigter Quellmenge. Anschließend
prüft `productionReviewItems` wie bisher die angenommene Menge. Die Originalzeilen
bleiben für den Änderungsabgleich und den separaten Designupload erhalten.

Ein früherer Fehler startet weiterhin keinen automatischen Wiederholungsversuch.
Nach Veröffentlichung und Wiederherstellung des API-Guthabens nur offene Fälle
mit eindeutiger aktueller Karte gezielt neu vorbereiten. Entwurf zurücklesen,
Vergabeversuche und Kartenstatus kontrollieren. Laufende und abgeschlossene
Übergaben überspringen. Rückweg über den geprüften Revert des Reparaturcommits.
