# NEONTRIP dunning source repair, 11 December 2026

Scope: PROJ-001; Rahim authorized restoring the existing guarded dunning automation. No paid/held cases may be contacted; no duplicate messages. No sender replay or payment writes.

## Changes
- Workflow sEP7CFh1qr6EpO0V, Read All Live Pending Shopify Orders: replace two pagination expressions producing n8n "invalid syntax". Preserve full responses, API version verification, scopes, completeness checks and all other nodes.
- Workflow FyZCGkPNoA6EQI3N, Bank Sync Schedule: every 30 minutes. OPS rejects bank evidence older than 45 minutes; previous two-hour weekday / daily weekend schedule necessarily became stale. The existing paginated incremental sync, checkpoint, upsert verification and failure notifier remain intact.
- DUNNING_MANUAL_SEND_ENABLED governs the manual OPS button only. No change to it or the automatic sender.

## Validation
The original Shopify expression reproduced "invalid syntax" in an isolated read-only n8n probe. Replacement returned two HTTP 200 pages, API 2026-07, 376 distinct orders, and no terminal next link. Full Shopify/Easybill intake then returned success with 185 invoices, 315 proformas, 29 preliminary candidates. No customer send or payment booking in the probe. Early Easybill inconsistent page totals remain fail-closed and recover on subsequent consistent reads.
Run node --test tests/dunning-source-config.test.mjs. Runtime publication must compare fresh node version and preserve every unrelated field. Verify natural runs and then delete the temporary probe.

## Natural runtime verification
The scheduled 13:00 Berlin bank sync succeeded (5165 rows, execution 15619325). The scheduled 13:05 intake succeeded with complete Shopify and Easybill coverage. Both published versions were read back and compared; the temporary read-only probe was deleted and its absence verified.

## Dashboard grace alignment
OPS incorrectly offered #NEONT4858 before the existing sender's Umdasch 45-calendar-day grace. The dashboard now uses the same customer IDs, company/domain identification and Berlin weekday boundary, without shortening an existing later schedule. For the 27 November invoice the earliest date is 11 January 2027 at 09:00 Berlin. The automatic sender itself is unchanged.

Validation: domain regression suite 58/58 passed, including no early send eligibility, eligibility after the boundary, known IDs, subdomains and lookalike-domain rejection. Source configuration tests and pause/continuation safeguards also passed. Recent mail audit: 22 distinct stage locks and 22 corresponding Outlook sent messages since 28 November; no duplicates observed. This proves sending, not recipient reading.
