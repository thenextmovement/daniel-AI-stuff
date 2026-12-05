# Purchase commitments — 5 December 2026

This changes only the buying-intent odds adjustment and its explanation. Existing baseline features, non-buying adjustments, ranking weights and confirmed callback precedence remain.

## Evidence and selection
Read-only Supabase customer_email_messages inbound previews with an explicit A/N offer number; external sender; candidate phrases around beauftragen, bestellen, Angebot annehmen, Auftrag erteilen, machen wir, passt so or einverstanden. 123 candidate messages inspected before joining outcomes. 35 adjudicated purchase-intent messages include explicit decisions with technical/order-process questions, but exclude vague interest, price-dependent hypothetical purchases, quoted old messages, post-purchase administration and rejection. Previews are incomplete: this is not exhaustive email research.

The SQL records the selected message-ID hashes. Match an exact offer number and exact sender/offer recipient; require exactly one request; use its earliest signal and earliest evidenced offer send. 22 matched requests. Exclude one signal before the first documented send and one after a recorded acceptance: 20 cases remain, 16 later tracked acceptances. No repeated messages count twice. Four cases have no tracked acceptance; this is not proof that they never bought elsewhere in our systems.

Endpoint is the first offer_accepted event. Censor at 2026-12-05 00:00 UTC and 30 days after signal. Include incomplete-day observed closes, never incomplete-day failures. Amounts are missing in this matched sample and remain unknown, not zero. There is no supported per-segment, price or phone-specific commitment coefficient.

## Fit and runtime
scripts/train_voice_commitments.ts fits one ridge-regularized coefficient (penalty 1) against fixed baseline daily log-odds. Historical request age, inquiry lag, buyer type, previous orders/requests and first view known at signal time provide the baseline. Baseline industry is unknown in the fit because no supported industry group is present. Existing 30-day signal decay is retained; not learned. In production the learned log-odds lift is tempered by evidence confidence and age. Other baseline factors and live view-count adjustment still apply. The 1/3/5-day cumulative conditional forecasts determine rank at 50/30/20 percent, except confirmed due callbacks.

Reproduce: execute scripts/voice_commitments_cohort.sql read-only, save the resulting anonymized rows under {cutoff,cases} in scripts/voice-commitments-cohort.json, then run:
node --import tsx scripts/train_voice_commitments.ts scripts/voice-commitments-cohort.json src/lib/ops/voice-commitments-model.json

Small manually adjudicated sample; no independent holdout calibration. Off-system purchases and incomplete previews limit reliability. The UI must describe model-assisted estimates, not certainties or an 80% universal chance. Purchase intent is a separate evidence label and summary; percentages refer only to ordering within the next 24 hours, 3 or 5 days while still open. No causal claim about calls.
