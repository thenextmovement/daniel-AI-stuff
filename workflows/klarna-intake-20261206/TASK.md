# REPAIR-20261206-KLARNA-4930 / Issue 383
## Pflichtangaben
PROJ-001; Rahim; Codex. Repo thenextmovement/daniel-AI-stuff; production main.
Branch codex/ticket-20261206-klarna-intake; worktree /home/rahim/worktrees/neontrip-ops/ticket-20261206-klarna-intake.
Base c64e16563a0c2981c5578d417fa17a7a279168fc.
Scope: n8n evaWllMchZnV4xTh, Normalize Unseen Shopify Orders only, regression tests and exact order verification.
Accounts verified: SSH rahim@neontrip-dev-01/GitHub thenextmovement; n8n fuajob.online owner JauOm7m3X0at6YVL; Shopify galaxybuzzdk.myshopify.com; Supabase klibiejfisijpagzkxls; Outlook support@neontrip.de.
User request and standing release authorization cover tested localized repair and archive of received watchdog alert. No unrelated app deployment or manual customer messages.
## Evidence
Order8764708585739/#NEONT4930 paid480EUR, VAT76.64EUR, successful SALE10433734181131 via Mollie - Klarna Pay Now. No billing case. Existing normalization silently skips unknown paid Klarna.
## Verification
12 regression cases pass; original live code fails 5. Tests included in standard test:quotes CI. Actual order simulation: old code emits zero rows; fixed code emits one ONLINE paid payload, gross480/VAT76.64EUR. Existing Easybill exact invoice lookup returns zero documents. Release and live verification recorded in control workspace ACTIVE-CONTEXT.md.
