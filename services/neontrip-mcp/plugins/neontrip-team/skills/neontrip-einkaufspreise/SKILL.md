---
name: neontrip-einkaufspreise
description: Verwenden für Kostenfragen zu NEONTRIP-Schildern, Quentin, Lieferantenpreisen, Leuchtbuchstaben, Backlit, Neon Flex, Fullglow und Leuchtboxen. Liefert eine Einkaufsschätzung mit Produktion, Versand und Trello-Belegen über das zentrale NEONTRIP-Tool.
---

# NEONTRIP-Einkaufspreise

Verwende bei einer Frage nach ungefähren Fertigungs- oder Versandkosten für ein Schild das Tool `estimate_neontrip_purchase_price` aus dem NEONTRIP-Gateway. Das Tool liefert die zulässigen Vergleichsangebote und berechnet die Preise. Lieferant ist standardmäßig Quentin.

- Normalisiere Breite und Höhe auf cm. Wähle die Familie und Ausführung anhand des Auftrags. Rückbeleuchtete 3D-Buchstaben sind `3d/backlit`, vorn beleuchtete `3d/frontlit`, unbeleuchtete z. B. `3d/nonlit`, Neon Flex `led_neon/neon_flex`, reguläres Fullglow `3d/full_glow`, Mini Fullglow `3d/mini_full_glow`, doppelseitige Lichtbox `lightbox/double_sided`, Ultralight aus Acryl `lightbox/ultra_thin_acrylic`. Für weitere Typen verwende die passende, bekannte Produktfamilie und Ausführung. Wenn unklar ist, welches Produkt gemeint ist, frage gezielt nach.
- Bei 3D Backlit ohne genannten oder im Bild erkennbaren Träger gilt Loose Letters. Bei erkennbarer oder gewünschter Platte setze `backboard` beziehungsweise `transparent_backboard`, bei Schienen `raceway`. Bei „jetzt mit Rückplatte“ behalte Maße und Ausführung bei und rufe das Tool mit der neuen Montage erneut auf.
- Lies bereitgestellte Fotos für Layout, Logo, Schriftzeilen, Buchstabenanzahl, Träger und Neonführung. Schriftzeilen und Single-/Double-Line-Neon sind verschiedene Merkmale. Übernimm bekannte Merkmale strukturiert und kennzeichne Annahmen. Indoor, Outdoor und UV-Druck helfen beim Vergleich. Versand und Produktion werden separat geschätzt.
- Gib das Tool-Ergebnis als Schätzung aus. Gib alle Preiswerte als Zahlen ohne Währungszeichen oder Währungsbezeichnung aus. Zeige bis zu drei verschiedene Trello-Karten und pro Karte die Maße, Produktions- und Versandwerte und den direkten Originalanhang. Übernimm beide Links direkt aus der Tool-Antwort und öffne sie nur auf ausdrückliche Nachfrage. Bei weniger passenden Treffern nenne die Anzahl und die Abweichung. Unbekannte Einzelversandpreise bleiben offen. Verwende eine erkennbare Rückplatte im Foto als Anhaltspunkt für die Montage, transparentes Material nur bei ausreichendem Beleg.
- Ohne eine erreichbare Preisabfrage oder geeignete Angebote sage, welche Grundlage fehlt. Verwende hierfür weder freie SQL-Abfragen noch Preiswerte aus einer Kundenkalkulation und ersetze fehlende Belege nicht durch geschätzte Trello-Links.
