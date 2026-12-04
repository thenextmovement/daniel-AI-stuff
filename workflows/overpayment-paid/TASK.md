# NEONTRIP: Überzahlungen als bezahlt behandeln

| Feld | Wert |
| --- | --- |
| Projekt | PROJ-001 / NEONTRIP |
| Ticket | ticket-20261204-overpayment-paid |
| Owner | Rahim / Codex |
| Arbeitsort | rahim@neontrip-dev-01 |
| Worktree | /home/rahim/worktrees/neontrip-ops/ticket-20261204-overpayment-paid |
| Branch | codex/ticket-20261204-overpayment-paid |
| Basis | 0bddde5a552eb69f381809661fd75bfc6ac55510 |
| Produktion | thenextmovement/daniel-AI-stuff main; n8n 2fRdyqdyVDMWwH4O und 6NZnfGpyfUVikqpf; Supabase klibiejfisijpagzkxls |

## Ziel und Abnahme

Eindeutig referenzierte Qonto-Überzahlung mit bestätigter Zahleridentität zählt als vollständig bezahlt. Bankbetrag bleibt unverändert gespeichert, Easybill-Projektion ist auf die Hauptforderung begrenzt. Kein Überzahlungsalarm, keine Rückerstattung, keine durch diesen Vorgang ausgelöste Kundennachricht. Bestehende Dubletten-, Fremdwährungs-, Storno-, Referenz- und Identitätsprüfungen bleiben wirksam.

Der automatische manuelle Shopify-Abgleich erweitert ausschließlich den eindeutigen Einzelzahlungspfad ohne bereits gebuchte Easybill-Teilzahlung. Mehrere mögliche Zahlungen und ungeklärte Teilbuchungen bleiben wegen fehlender Zuordnungssicherheit in Prüfung.

## Abgrenzung

Keine historischen Zahlungen wiederholen. Insbesondere #NEONT3948 bleibt in seiner bestehenden Mahnsperre; die vom Shopify-Connector gesperrte manuelle Bezahlaktion wird nicht umgangen. Keine Änderung an Mahnabläufen, Steuerprüfung, PayPal-Eigenüberträgen, Kundenanschreiben oder anderen Unternehmen.

## Prüfung und Auslieferung

- Node-Verhaltenstests mit synthetischen Zahlungen, einschließlich negativem Test vor Änderung.
- Echte PostgreSQL-Funktionstests in einem wegwerfbaren Container ohne Netzwerk und ohne echte Kundendaten; vorheriger Fehler OVERPAID nachgewiesen.
- Exakte Live-Baseline vor Migration und n8n-Änderung prüfen; nur benannte Parameter ändern.
- SQL-Migration ändert nur drei Funktionsdefinitionen, keine historischen Daten.
- Auslieferung und Readback werden im Chat dokumentiert.
