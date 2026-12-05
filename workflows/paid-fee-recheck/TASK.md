# PAID-FEE-RECHECK-20261205: Fully booked principal and separate overdue fees

| Field | Value |
|---|---|
| Project | PROJ-001 / NEONTRIP |
| Owner | Rahim / Codex |
| Repository | thenextmovement/daniel-AI-stuff |
| Production branch | main |
| Task branch | codex/ticket-20261205-paid-fee-recheck |
| Worktree | /home/rahim/worktrees/neontrip-ops/ticket-20261205-paid-fee-recheck |
| Base | b7e6213f0bd00482891252ac39607ef079dd1966 |
| Components | n8n 6NZnfGpyfUVikqpf: Select Unique Qonto Payment and new terminal routing gate |
| Preview | Isolated JavaScript behavior tests; no payment replay |
| Authorization | User asks repair, prevention, archive; standing tested publication authorization |

## Findings and scope

#NEONT3948 principal EUR1473.22 is already booked exactly once (Easybill3403915585/payment3266438270). A negative fee entry of EUR5 reduces reported paid_amount to146822 cents. The previous overpayment rule intentionally did not accept previously booked amounts, so it raised QONTO_REFERENCED_OVERPAYMENT on the EUR1514.22 bank credit.

Read-only provider check confirms complete two-row ledger, Qonto-ID/date/reference binding, Shopify PAID/zero outstanding. Principal is distinguished from separate fees; EUR41 remains unallocated, EUR5 fee and dunning pause remain unchanged. No new payment, refund, customer contact or historical replay.

## Change

Before selecting new payments, prove already-booked principal from the complete one-page Easybill ledger: unique IDs, matching document, exact summed principal, negative explicitly classified fee entries, net total equal to live invoice paid_amount, every principal row bound to a completed EUR Qonto credit with exact order reference/date and sufficient bank amount. Require all qualified bank credits to be explained. Unknown rows/negative corrections/incomplete pages fall through to existing review rules.

The existing EXACT_INVOICE_PAID contract now carries explicit COMPLETE_PAYMENT_LEDGER_PRINCIPAL basis, reported net paid amount, separate outstanding fee amount and row proof. It confirms invoice principal only; it does not claim fees have been paid. Canonical completion uses existing durable endpoint. Legacy queue is removed only after the same proof and stores evidence in completedManualPaid. New terminal gate prevents posting or alert nodes from running for canonical proof. All other nodes/settings/credentials/schedules remain unchanged.

## Verification

Baseline failed two positive regressions as expected. Tests cover principal/fee separation, legacy completion, incomplete ledger, wrong documents/IDs/dates/references, negative corrections, duplicate IDs, foreign currency, pending bank credit, insufficient amounts, existing new-payment paths and terminal routing. Rebase, diff review, PR and live readback are required before finish. Alert routing and deduplication are preserved; support@neontrip.de is verified. No claim is made for the nonworking hyphenated domain.
