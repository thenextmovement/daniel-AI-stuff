# PAID-AUTO-CLOSE-20261205

## Pflichtangaben
- Projekt: PROJ-001 / NEONTRIP; verantwortlich Rahim; Agent Codex.
- Repo thenextmovement/daniel-AI-stuff; Produktion main.
- Branch codex/ticket-20261205-paid-auto-close; Worktree /home/rahim/worktrees/neontrip-ops/ticket-20261205-paid-auto-close auf neontrip-dev-01 als rahim.
- Basis 4c3088b0e08b914f41ed3317ff7164b33dcfd20a.
- Scope: bestehender n8n Zahlungsabgleich 6NZnfGpyfUVikqpf, zusätzlicher periodischer Live-Abschlusszweig; atomare Supabase-Abschluss-RPCs, Wiederaufnahmeschutz und isolierte Tests.
- Shopify galaxybuzzdk.myshopify.com; Supabase klibiejfisijpagzkxls; n8n fuajob.online Owner JauOm7m3X0at6YVL/support@neontrip.de verifiziert.
- Autorisierung: Nutzer fordert automatischen Abschluss nach Bestätigung beider Anbieter; getestete scoped Veröffentlichung laut stehender Freigabe. Keine Zahlung/Rechnung/Erstattung/Kundenmail erzeugen, keine Gebühren ändern.
- Preview: n8n-Ausfuehrung 14960881 erfolgreich: bezahlter Fall CLOSED, unbezahlter Fall ausgeschlossen; isolierter Testworkflow anschliessend geloescht und NOT_FOUND verifiziert.
- Tests: 13/13 Provider-Proof-Tests; isoliertes PostgreSQL 17 mit echten Billing-/Mahn-Migrationen: Abschluss, Wiederholung, aktiver Claim, konkurrierende Aenderung, Wiedereintritt, Revisionswechsel, Skonto/Gebuehren und ACL bestanden. Finanzdaten unveraendert.
- Live-Release: nur die beiden SQL-Funktionen-Migrationen und additions.json in bestehendem Workflow 6NZnfGpyfUVikqpf; keine Ops-App-Veroeffentlichung. Bestehende Nodes/Credentials/Settings/StaticData erhalten. Fehlerworkflow M4uG1HAtN9Zggxww bleibt erhalten.
- Freigabe: stehende Nutzerautorisierung fuer exakt diesen getesteten Umfang. GitHub-Pruefungen und codex-predeploy vor Release erforderlich.

## Akzeptanz
Beide Anbieter live verifiziert; keine bloße Spiegelbestätigung. Mahn-/Altfall-/Zahlungsprüfzustand atomar schließen, Historie erhalten, vorhandene Sperren nicht lösen. Wiederholungen idempotent, aktive Claims und geänderte Identität blockieren. Fehler über vorhandenen Support-Fehlerworkflow. Teilzahlungen und unbestätigte Fälle bleiben offen.

## Live-Nachbesserung: API-Budget
- Erster Live-Lauf14962307: Easybill429 bei109 gebuendelten Rechnungsreads; kein Abschluss geschrieben. Neuen Triggerzweig temporaer abgekoppelt, Originalworkflow aktiv erhalten.
- Folgezweig codex/ticket-20261205-paid-auto-close-rate, Basis67cba562c8a2ac49a59c9d442532bb5419655f90, eigener bestehender Worktree.
- Pakete100 statt200, Easybill-Abstand2000ms, kein Journalabruf bei bereits voll bezahlter Rechnung (derselbe strenge Provider-Proof bleibt).
