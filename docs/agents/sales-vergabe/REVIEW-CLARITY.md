# Verständliche Prüfoberfläche — lokale Vorschau

## Priorisierte Produktion als Express erkennen – 03.12.2026

Nach Nutzerfreigabe minimal ergänzt; Veröffentlichung noch offen. Ziel: die gewählte
Lieferoption „Priorisierte Produktion 12 Tage“ wie eine beschleunigte Lieferung anzeigen
und neue Prüfentwürfe mit der Express-Liste vorbelegen. Nachbar: Standardlieferung,
abgewählte priorisierte Optionen, Mengen null und freie Notiztexte bleiben ohne neue
Express-Einstufung. Vorhandene gespeicherte Entwürfe werden nicht umgeschrieben;
explizites Neu-Vorbereiten nutzt weiterhin den bestehenden Entwurfsabgleich.
Wirkung: nur abgeleitete Anzeige/Filter/Zähler und bestehende Vorauswahl, keine
Kartenbewegung, Freigabe, Nachricht oder automatische Wiederholung.

Ursache: Beide vorhandenen Erkennungen kannten die tatsächlich gekaufte Bezeichnung
nicht. Die Annahme und der Ops-Import enthielten die richtige Lieferposition und
requestedDays=12. Der Fehler bestand bereits vor den UI-Korrekturen.
Kritische Gegenprüfung: Keine globale Suche nach „priorisiert“ im gesamten Auftrag.
Der neue Pfad wertet ausschließlich positive, nicht abgewählte Versand-/Lieferpositionen
im übernommenen Angebots-Snapshot aus. Gemeinsame Titelprüfung für Anzeige und
neue Produktionslisten-Vorauswahl; die bisherigen Express-/Eilregeln bleiben unverändert.
Explizite Lieferdaten behalten Vorrang; fehlt die Tageszahl dort, kann sie aus dem
gewählten priorisierten Liefertitel gelesen werden. Keine Neuberechnung von Terminen.

Prüfung: 225 gezielte vorhandene/ergänzte Tests bestanden; vollständige Suite 2009
Tests, 2007 bestanden, zwei bestehende Skips. Vorhandener vollständiger UI-Smoke
inklusive sichtbarer Kennzeichnung „Express · 12 Tage“ bestanden. Geprüft sind auch
Filter/Zähler sowie Standard, abgewählte Positionen, Menge null und reine Notiztexte.
Rückweg: nur den begrenzten Klassifikationsdiff zurücknehmen; keine Datenmigration.
Die getrennte fehlende Quentin-Kartenzuordnung des gemeldeten Auftrags wurde nicht
verändert und kein neuer Vorbereitungsversuch ausgelöst.

## Kleine Verständlichkeitskorrekturen vom 03.12.2026

Nur lokale Vorschau; keine Veröffentlichung. Ziel: nächste Aufgabe vor dem Vergleich,
explizite offene Notizpunkte vor Hintergrundtext und verständliche Wirkung der
Zeichnungsauswahl. Nachbar: sämtliche Inhalte, Bearbeitungen, Auswahlwerte,
Speicherung, Revisionskonflikte und Freigabe. Wirkung: nur Darstellung und Navigation;
API, Datenmodell, Analyse und Übergabe bleiben unverändert. Umfang: Prüfkomponente,
bestehender UI-Smoke und diese Bereichsdokumentation.

Kritische Gegenprüfung: Freitext darf nicht als neue fachliche Wahrheit oder erledigte
Prüfung interpretiert werden. Daher werden ausschließlich Absätze mit expliziter
OFFEN:-Zeile und direkt folgendem Text wortgleich hervorgehoben. Der vollständige
Originaltext bleibt mit einem Klick erreichbar und über denselben Editor bearbeitbar.
Ohne solche Absätze bleibt die gesamte Notiz sichtbar. Kein Text wird gelöscht,
gekürzt, neu gespeichert oder automatisch als erledigt markiert.

Die bestehende nächste Aufgabe steht jetzt oberhalb von Bestellung und Zeichnung.
Der Dateibutton heißt „Zeichnung im Entwurf behalten“; die vorhandene Empfehlung für
bestätigte Abweichungen steht direkt bei der Aktion. Ihre Wirkung auf Dateiauswahl,
Korrekturbeauftragung und Produktionsfreigabe wird dort erklärt. Der doppelte
Notiz-Bearbeitungseinstieg ist zum vorhandenen aufklappbaren Editor zusammengeführt.

Beim Öffnen war der anfängliche Sprung durch den kurzen Ladeplatzhalter nach unten
begrenzt; nach dem Laden stand die Aufgabe teilweise außerhalb des Bildschirms.
Die bestehende Oberfläche positioniert sich nun einmal nach dem ersten Laden.
Spätere Eingaben und Speichervorgänge führen zu keinem erneuten Sprung.

Rückweg: nur diesen lokalen Darstellungsdiff zurücknehmen; keine Datenmigration.
Ein technischer Test ersetzt keinen zeitgemessenen Mitarbeitertest. Komplexe
fachliche Rückfragen können nicht allein durch Anordnung innerhalb von 60 Sekunden
geklärt werden. Die frühere positive Bewertung des einfachen externen Preview-Fixtures
war unzureichend: dessen Zeichnungsdokument verwies auf eine entfernte Dateireferenz.
Das lokale Fixture führt jetzt die passende Datei und deren bewusste Testauswahl;
keine fachliche Freigabevalidierung wurde dafür gelockert.

Nachweis dieser Folgekorrektur: vollständiger vorhandener UI-Smoke synthetisch und
mit lokaler PIZZA-Kopie bestanden; zusätzlich drei lokale Vorschaufälle bei 1440/390 px.
Geprüft sind nächste Aufgabe vor dem Vergleich, wortgleicher Originaltext und offene
Absätze, unveränderte Navigation, alle Dateiauswahlen, bestehende Notizbearbeitung,
Speichern/Neuladen und Zeichnungsauswahl ohne weitere Änderungen oder Freigabe.
Freie Notizen ohne OFFEN-Markierung bleiben sichtbar. Kein horizontaler Überlauf
oder JavaScript-Fehler. 71 vorhandene Domain-Tests, TypeScript und Build bestanden.
Statischer Vergleich: alle bisherigen Linkziele, Feldwerte, Sperren und Änderungsaktionen
sowie acht Speicher-/Freigabefunktionen unverändert; nur der doppelte Sprung zum
weiter bestehenden Notizeditor entfällt (36 statt 37 Buttonstellen).

## Bedienbare Folge-Vorschau vom 03.12.2026

Beauftragt ist ausschließlich die lokale Vorschau. Ziel: ein klarer Ablauf aus
Vergleich, fachlichen Hinweisen/Entscheidungen, erforderlichen Angaben und vollständiger
Abschlussprüfung. Keine zusätzlichen Pflichtbestätigungen oder doppelte Eingaben.
Nachbar: vorhandene Entscheidungen, Originalbelege, Dateiauswahl, manuelle Texte,
Speicherung, Revisionskonflikte und Freigabe bleiben erhalten. Wirkung: nur Anordnung,
Beschriftung und Navigation; keine neue API, Analyse, Datenstruktur oder Übergabelogik.
Erlaubter Umfang: Prüfkomponente, minimaler Anschluss an das bestehende Datumsfeld
in page-client, vorhandener UI-Smoke und Bereichsdokumentation.

Kritische Gegenprüfung vor Umsetzung: freie Notizen können nicht verlustfrei als
strukturierte Fragen umgedeutet werden. Deshalb Originaltext sichtbar lassen, keine
automatische Kurzfassung oder Erledigt-Markierung hinzufügen. Eine sichtbare vollständige
Abschlussvorschau kann länger sein; weniger nötige Öffnungsklicks sind messbar, ein
60-Sekunden-Mitarbeitertest wird dadurch nicht ersetzt. Interaktive Vorschau und Tests
verwenden ausschließlich lokale Datenkopien. Rückweg: Darstellungsdiff zurücknehmen;
keine Datenmigration erforderlich.

Umgesetzt: vier beschriftete Bereiche auf einer Seite, unveränderte vollständige
Notiz sichtbar, eine Originalbeleg-Gruppe, vollständiger Produktionstext mit
Dateistand/Titelbild/Produktionsliste direkt in der Abschlussprüfung. Drei doppelte
Übersichts-Sprunglinks entfallen; allgemeine Fehlernavigation und alle bisherigen
Bearbeitungen bleiben. Neu sind nur zwei Navigationsaktionen: zum vorhandenen
Lieferdatum und von der Abschlussprüfung zur Dateiauswahl. Der Zähler benennt
gruppierte Prüfschritte; Dateianzahl bleibt separat. „Erforderliche Angaben
vollständig – abschließend prüfen“ behauptet keine bereits erfolgte menschliche
Prüfung. Keine neue Erledigt-Markierung für freie Notizen.

Nachweis: bestehender vollständiger UI-Smoke synthetisch und mit lokaler PIZZA-Kopie
bestanden; der synthetische Lauf prüft zusätzlich lange Dateinamen auf schmalen
Bildschirmen. Separate bedienbare lokale Vorschau mit PIZZA, CONTACT GYM und einfachem
Testfall: vollständige Inhalte, Dateiauswahlen, 390/1440 px, Textänderung/Neuladen,
keine Entwurfsänderung durch Navigation, keine JavaScript-Fehler. Ein dabei gefundener
mobiler Überlauf durch lange Dateinamen in der neuen Abschlussliste wurde durch
geeigneten Wortumbruch behoben. Die vereinfachte Test-Fixture benötigte ihre echte
Test-Bestellreferenz und Request-ID; die bestehende Validierung blieb unverändert.
Vollständige Quote-Suite: 2.006 Tests, 2.004 bestanden, zwei bestehende Skips;
Produktions-Build und TypeScript bestanden. Statischer Vergleich bestätigt unveränderte
install/persist/retrySave/load/update/decide/close/release-Funktionen und alle bestehenden
Felder, Linkziele, Auswahlwerte und Sperrbedingungen. Lokal gespeicherte Testdaten und
Vorschau-Server gehören nicht ins Repository und sind nicht produktionsfähig.

Bedienvergleich: Notiz und Produktionstext brauchen keinen Öffnungsklick mehr;
einzelne Dateiauswahlen sind nach einer statt zwei Öffnungen zugänglich. Lange
Originaltexte verlängern dafür die Seite. Weniger Navigationsschritte sind geprüft,
eine schnellere menschliche Gesamtprüfung oder 60 Sekunden sind nicht nachgewiesen.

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

## Zweite Vorschau: nur Arbeitsgrundlage und offene Fragen

Auf ausdrücklichen Nutzerwunsch stehen die Sammelbereiche für Bilder und weitere
PDFs jetzt geschlossen unter „Weitere Dateien und Verlauf“. Ein sichtbarer Zusatz
weist auf offene Dateientscheidungen hin. Alle Originaldateien, Einzelentscheidungen,
Begründungen und bisherigen Auswahlen bleiben vollständig darin enthalten.
Auch der lange Produktionskartentext ist aufklappbar und weiterhin bearbeitbar.

Die Zeichnung mit bestehenden Abweichungsbefunden bleibt sichtbar. Weitere als
Zeichnung eingestufte, nicht als ersetzt oder zum Entfernen vorgeschlagene Dokumente
werden als Prüfkandidaten angezeigt. Diese Darstellung bestätigt keine Passung.
Fehlt eine eindeutige Auswahl oder gibt es mehrere Kandidaten, bleibt das als
konkrete Frage sichtbar. Kein neuer Zuordnungswert wird gespeichert.

Ziel: keine sichtbaren 16-Bilder-/4-PDF-Sammelboxen in der Erstansicht. Nachbar:
Zeichnungsabweichungen, Dateizugriff und Textbearbeitung bleiben erreichbar.
Wirkung: Auf-/Zuklappen ändert keinerlei Entwurfsentscheidung und löst keine
Produktionsaktion aus. Bestehende Freigabesicherungen bleiben unverändert.
Der erweiterte UI-Test prüft die Sichtbarkeit, den Zugriff auf jede Datei und
unveränderten Entwurf vor/nach Aufklappen sowie die bisherigen Speicherszenarien.
Rückweg: nur den lokalen UI-Folgecommit zurücknehmen; keine Datenmigration.

Die Sichtprüfung am gemeldeten Fall und der bestehende UI-Smoke mit realer lokaler
Kopie sowie synthetischem Beispiel bestanden. Zusätzliche Fälle mit keiner oder
mehreren Zeichnungen zeigen ausdrücklich eine offene Zuordnung; sie ändern keine
Dateientscheidung. Offene Befunde aus Maildokumenten bleiben ausgeklappt sichtbar.
Alle 21 Einzeldateien wurden nach Aufklappen auf Erreichbarkeit geprüft. Der
Entwurf bleibt durch Auf-/Zuklappen unverändert. Keine echten Provideraktionen.

## Gegenprüfung vor Veröffentlichung

Die zwei entdeckten Anzeige-Regressionsbefunde sind nach ausdrücklicher Freigabe
minimal korrigiert: sichtbare Produktnummer je gekauftem Design sowie der bisherige
aufklappbare Originalbeleg mit Quellenlink je gruppiertem Kartenhinweis.
Ziel: dieselbe Zuordnung und Belegfunktion wie vor der Vereinfachung. Nachbar:
kompakte Erstansicht und alle Entscheidungen. Wirkung: reine Anzeige; weder neue
Daten noch neue Speicher- oder Produktionsaktionen. Nur vorhandene Belege werden
aus dem Prüfstand dargestellt, ohne Kürzung oder erneute Interpretation.
Der vorhandene UI-Test prüft beide Funktionen und unveränderte Entwurfsdaten beim
Öffnen und Schließen der Belege. Veröffentlichung bleibt gesondert freizugeben.

Erneute Prüfung nach diesen zwei Korrekturen: bestehender UI-Smoke mit komplexer
lokaler Kopie und synthetischem Beispiel bestanden, einschließlich Produktnummern,
aller Originalzitate/Quellenlinks, unverändertem Entwurf beim Beleg-Aufklappen,
21 Dateien, manuellen Texten, Neuladen und Konflikt-/Freigabesicherungen.
Quote-Suite: 1.985 bestanden, zwei bestehende Skips, keine Fehler (1.987 gesamt).
Desktop- und 390-px-Ansicht kontrolliert, keine Browserfehler/kein Seitenüberlauf.

## Verständliche Arbeitsführung – weitere lokale Vorschau

Auf Nutzerwunsch bleibt die freigegebene ruhige Gestaltung bestehen. Ergänzt wird
nur eine sichtbare nächste Aufgabe mit Sprung zur bereits vorhandenen Feldnavigation
sowie verständlichere Beschriftungen (Titelbild, Produktionskarte, Originalfundstellen).
Kein neuer Assistent, keine neue Schrittlogik oder Speicherung: die nächste Aufgabe
stammt ausschließlich aus den bestehenden offenen Prüfproblemen. Der Sprung öffnet
bestehende Details und fokussiert das Feld; er entscheidet und speichert nichts.
Bei laufender/unklarer Vorbereitung, gesperrtem Entwurf oder Speicherfehler wird
keine konkurrierende Aufgabenführung angezeigt. Alle Inhalte und Aktionen bleiben
zugänglich, die abschließende Produktionswirkung wird direkt am Freigabebutton erklärt.
Ziel: verständlicher nächster Schritt. Nachbar: vorhandene Prüfungen, Belege und
manuelle Entscheidungen. Wirkung: nur Navigation und Sprache, keine automatische
Entscheidung. Die bestehende Referenz und Komponenten werden weiterverwendet;
keine neue visuelle Richtung, Fremdkomponenten oder externe Gestaltungsvorlagen.

Diese zusätzliche Vorschau besteht beide vorhandenen UI-Läufe (komplexe lokale
Kopie und synthetisches Beispiel), einschließlich Sprung zum ausgeklappten offenen
Hinweis ohne Entwurfsänderung. Produktnummern, Originalbelege, 21 Dateizugriffe,
Speichern/Neuladen und Konflikt-/Freigabesicherungen bleiben geprüft. Build und
TypeScript bestanden; Desktop/Mobil angesehen. Noch nicht veröffentlicht.

## Zeichnungsnavigation – minimale Korrektur vom 02.12.2026

Die Abschlussprüfung zeigte einen konkreten Sonderfall: Nach bestätigten Maßen
wurde die Referenzzeichnung einzeln abgewählt. Die bestehende Freigabeprüfung
verlangte korrekt die erneute Bestätigung, aber deren Sprungziel fehlte im DOM.
Der vorhandene Bestätigungsbereich trägt jetzt die bestehende Prüfpunkt-ID und
ist programmatisch fokussierbar. Der gemeinsame Navigationspfad klappt damit
auch diesen Bereich auf und setzt den Fokus. Entscheidungs- und Speicherlogik
bleiben unverändert; die Bestätigung bleibt eine gesonderte bewusste Aktion.

Der bestehende UI-Smoke deckt den Sonderfall ab: bestätigen, Referenz abwählen,
Details schließen, zum offenen Punkt springen, Fokus und unveränderten Entwurf
prüfen, danach ausdrücklich erneut bestätigen. Die Freigabesicherung muss vor
der Bestätigung halten; Navigation und Bestätigung lösen keine Provideraktion aus.
Der Rückweg ist ein gezieltes Zurücknehmen dieser UI-Korrektur ohne Datenmigration.

Abschlussnachweis: beide vollständigen UI-Läufe (synthetisch und komplexe lokale
Kopie) einschließlich der neuen Fokus-/Erhalt-/Bestätigungsprüfung bestanden,
keine Browserfehler und kein horizontaler Überlauf bei 390 px. Vollständige
Quote-Suite: 1.990 bestanden, zwei bestehende Skips, keine Fehler (1.992 gesamt;
lokal TAP-Reporter). Produktions-Build, TypeScript und Diff-Prüfung bestanden.
Keine echten Entwurfs-, Nachrichten- oder Produktionsaktionen. Veröffentlichung
und anschließender Live-Nachweis stehen weiter aus.

## Prüfhinweise vor Dateiverwaltung – Minimalfix vom 02.12.2026

Lokal umgesetzt; Veröffentlichung und zeitgemessener Mitarbeitertest offen.
Direkt nach der Bestellgrundlage erscheinen offene inhaltliche Rückfragen,
vorhandene Befunde aktueller Zeichnungen und die interne Prüfnote als vollständig
lesbarer Text. Historische Kartenblöcke bleiben im bisherigen Sammelbereich;
ersetzte Zeichnungen werden nicht als aktuelle Befunde wiederholt. Die Notiz
bleibt wörtlich erhalten und ist ausdrücklich keine automatisch interpretierte
Entscheidungsliste. Ihre Bearbeitung öffnet dasselbe bestehende Eingabefeld.

Die nächste Aufgabe priorisiert notwendige Fehlerkorrekturen, danach offene
inhaltliche Entscheidungen, danach aktuelle Zeichnungen vor sonstigen Dateien.
Der Zeichnungssprung fokussiert die bestehende Prüfsektion einschließlich
Originalverweis und Belegen. „Noch erforderliche Angaben und Dateiauswahl“
bezeichnet jetzt präzise die vorhandene technische Validierungsliste.

Ziel: vorhandene Erkenntnisse ohne versteckten Notizscrollbereich auffindbar
machen. Nachbar: Speicherung, Konflikte, manueller Kartentext, alle vorhandenen
Entscheidungen und Freigabeprüfungen bleiben unverändert. Wirkung: nur Darstellung
und Fokusnavigation; Lesen/Navigation speichern und bestätigen nichts. Kein
PDF-Viewer, keine neue KI-Analyse, keine API-/Schema-/Workflowänderung.

Der vorhandene UI-Smoke prüft zusätzlich vollständigen Notizerhalt, aktuelle
Zeichnungsbefunde, Zeichnungsnavigation vor älteren Bildern, unveränderte
Entwurfsdaten/Schreibanzahl bei Navigation und Neuladen, 390/1440 px sowie einen
einfachen Fall ohne leeren Warnbereich oder zusätzliche Freigabevoraussetzung.
Eine optionale lokale Referenzdatei über SALES_VERGABE_UI_OVERVIEW_FIXTURE
prüft den gemeldeten Entwurf; Kundendaten werden nicht eingecheckt. Vorhandene
Speicher-, Konflikt-, manuelle-Text- und Freigabeszenarien bleiben im selben Test.
Ein automatisierter Klicktest beweist keine menschliche Prüfung in 60 Sekunden.
Rückweg: nur diesen UI-/Test-/Dokumentationsdiff zurücknehmen; keine Datenrücksetzung.

Verifikation am 02.12.2026: 72 fokussierte Tests bestanden; vollständige Quote-Suite
2.001 Tests, davon 1.999 bestanden und zwei bestehende Skips. Unter Node 24
benötigt der vorhandene QC-Unterprozesstest den TAP-Reporter; der erste Lauf
scheiterte nur an dessen erwarteter Reporter-Ausgabe, der erneute vollständige
Lauf mit NODE_OPTIONS=--test-reporter=tap bestand. Keine Änderung dieses Tests.
Beide vollständigen UI-Läufe (synthetisch und mit lokaler PIZZA-Kopie) bestanden,
ohne Browserfehler; Ansichten bei 390/1440 px zusätzlich visuell kontrolliert.
TypeScript, Produktions-Build, acht bestehende Deploy-Tests und Diff-Prüfung
bestanden. Kein echter Entwurf oder Auftrag wurde für diese Prüfung verändert.

## Gruppierte lokale Vorschau vom 02.12.2026

Auf ausdrücklichen Wunsch nach einer ruhigeren Vorschau folgt auf den obigen
Minimalfix eine reine Anordnungsänderung. Veröffentlichung ist nicht beauftragt.
Bestellgrundlage und vorhandene aktuelle Zeichnungsprüfung stehen am Desktop
nebeneinander, auf schmalen Bildschirmen untereinander. Die Zeichnungsbefunde und
ihre bestehenden Bestätigungen bleiben dort sichtbar; im Überblick verweist ein
Link auf dieselbe Sektion, statt die Befunde nochmals auszuschreiben.

Produktionskartentext, manueller Textabgleich/Wiederherstellung und Produktionsliste
stehen im gemeinsamen Bereich „Produktionsangaben“. Wenn ein manueller Textabgleich
erforderlich ist, öffnet sich dieser Bereich. Die Dateigruppe zeigt Gesamtzahl und
noch erforderliche Entscheidungen bereits im eingeklappten Zustand. Bisherige
Kartenabsprachen sind offen, solange ihre Entscheidungen fehlen, und danach
einklappbar. Die vorhandenen Einzel- und Sammelentscheidungen bleiben erhalten.

Die zuvor stets ausgeschriebene interne Notiz liegt jetzt vollständig im Bereich
„Prüfnote und Belege“, gemeinsam mit Originalkarte und Korrespondenz. Bei vorhandenem
Notiztext steht im Überblick ausdrücklich „Zusätzliche interne Prüfnote vorhanden“
mit direktem Öffnen. Keine Kürzung, Zusammenfassung, Interpretation oder neue
Erledigt-Markierung; freie Notizen können weitere Sachfragen enthalten und müssen
mitgelesen werden. Das Verfahren behauptet keine vollständige strukturierte Liste
aller fachlichen Fragen. Das vorhandene Eingabefeld und seine Validierung bleiben.

Ziel: Vergleich und Entscheidungen vor langen Hintergrundtexten, alle Funktionen
erreichbar. Nachbar: Entwurfsdaten, Speicher-/Konfliktverhalten, manueller englischer
Text, Dateiauswahl, Zahlungs-/Freigabeprüfung und Übergabe. Wirkung: nur Layout und
Öffnen bestehender Details; kein externer Effekt. Umfang bleibt Prüfkomponente,
vorhandener UI-Smoke und diese Bereichsdokumentation. Keine API-/Schemaänderung.
Rückweg: gezielter Revert des Darstellungsdiffs ohne Datenrücksetzung.

Kritische Gegenprüfung: Freie Notizen lassen sich nicht verlustfrei als vermeintlich
vollständige Drei-Punkte-Liste darstellen. Deshalb zeigt die Vorschau ihren
Vorhandensein-Hinweis und direkten Volltextzugang; automatische Kürzung unterbleibt.
Pflichtentscheidungen behalten sichtbare Hinweise und bestehende Sprungziele.
Ein zeitgemessener Mitarbeitertest bleibt erforderlich für das 60-Sekunden-Ziel.

Verifikation dieser gruppierten Vorschau: vollständige Quote-Suite mit TAP-Reporter
2.005 Tests, 2.003 bestanden, zwei bestehende Skips; beide vollständigen UI-Smokes
(synthetisch und mit lokaler aktueller PIZZA-Kopie) bestanden. Zusätzlich geprüft:
Bestellung/Zeichnung bei 390/1440 px, sichtbarer Notizhinweis, unveränderter Volltext,
direkte Öffnung und Bearbeitung, alle Dateiauswahlen, unveränderter Zeichnungslink,
Produktionsliste, manueller englischer Text/Wiederherstellung, Originalbeschreibung,
Korrespondenz und Tastaturöffnung. Navigation und Neuladen verändern den Entwurf
nicht. Keine JavaScript-Laufzeitfehler in den beiden Testseiten. Produktions-Build,
TypeScript, acht bestehende Deploy-Tests und Diff-Prüfung bestanden. Die fachliche
Logik vor dem Rendern und sämtliche bisherigen Ereignisbehandler blieben erhalten;
hinzu kam nur der Sprung zum vollständigen Notiztext. Keine produktiven Aktionen.
