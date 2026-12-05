// A negative overdue-fee entry reduces paid_amount even after principal is fully paid.
// Complete only from the full provider ledger and exact, already-booked bank IDs.
const ledgerResponse = $input.first()?.json || {};
const principalLedger = ledgerResponse.body ?? ledgerResponse;
const principalRows = Array.isArray(principalLedger.items) ? principalLedger.items : [];
let principalProofValid = Number(principalLedger.page) === 1 && Number(principalLedger.pages) === 1 &&
  Number(principalLedger.total) === principalRows.length && principalRows.length > 1 &&
  ctx.easybillCurrency === 'EUR' && Number(ctx.easybillAmountCents) === Number(ctx.amountCents) &&
  text(ctx.easybillNumber) === text(ctx.shopifyOrderName) &&
  /^[0-9]+$/.test(text(ctx.easybillDocumentId));
let principalPaidCents = 0, outstandingFeeCents = 0, ledgerNetCents = 0;
const principalPaymentIds = new Set(), principalBankIds = new Set(), principalPaymentProof = [];
for (const payment of principalRows) {
  const amount = Number(payment.amount), paymentId = text(payment.id);
  if (!Number.isSafeInteger(amount) || !paymentId || principalPaymentIds.has(paymentId) ||
      text(payment.document_id) !== text(ctx.easybillDocumentId)) { principalProofValid = false; break; }
  principalPaymentIds.add(paymentId);
  ledgerNetCents += amount;
  if (payment.is_overdue_fee === true && amount < 0) {
    outstandingFeeCents -= amount;
    continue;
  }
  if (payment.is_overdue_fee !== false || amount <= 0) { principalProofValid = false; break; }
  const bankIds = [...text(payment.notice).matchAll(/\bQonto-ID\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/gi)].map(m=>m[1].toLowerCase());
  const matches = bankIds.length === 1 ? exactReference.filter(q=>q.refExact && !q.conflictingRef && text(q.id).toLowerCase()===bankIds[0]) : [];
  const bank = matches[0];
  if (matches.length !== 1 || principalBankIds.has(bankIds[0]) || amount > bank.amountCents ||
      !/^\d{4}-\d{2}-\d{2}$/.test(text(payment.payment_at)) ||
      text(payment.payment_at) !== text(bank.settledAt).slice(0,10)) { principalProofValid = false; break; }
  principalBankIds.add(bankIds[0]);
  principalPaidCents += amount;
  principalPaymentProof.push({paymentId,qontoId:bank.id,allocatedPrincipalCents:amount,bankAmountCents:bank.amountCents,paymentAt:text(payment.payment_at)});
}
if (principalProofValid && Number.isSafeInteger(principalPaidCents) && Number.isSafeInteger(outstandingFeeCents) &&
    principalPaidCents === Number(ctx.amountCents) && outstandingFeeCents > 0 &&
    ledgerNetCents === Number(ctx.easybillPaidCents) &&
    Number(ctx.easybillRemainingCents) === outstandingFeeCents && principalBankIds.size === exactReference.length) {
  const proof = {easybillDocumentId:text(ctx.easybillDocumentId),easybillNumber:text(ctx.easybillNumber),
    invoiceAmountCents:Number(ctx.amountCents),expectedAmountCents:Number(ctx.amountCents),paidCents:principalPaidCents,
    currency:'EUR',basis:'COMPLETE_PAYMENT_LEDGER_PRINCIPAL',easybillReportedPaidCents:ledgerNetCents,
    outstandingFeeCents,principalPayments:principalPaymentProof};
  if (ctx._manualPaidReconcile) return [{json:{...ctx,action:'PRINCIPAL_ALREADY_PAID',
    reasonCode:'INVOICE_PRINCIPAL_PAID_SEPARATE_FEES_OPEN',_manualPaidOutcome:'EXACT_INVOICE_PAID',_manualPaidProof:proof}}];
  const state = $getWorkflowStaticData('global');
  state.pendingManualPaid = state.pendingManualPaid || {};
  state.completedManualPaid = state.completedManualPaid || {};
  delete state.pendingManualPaid[ctx.shopifyOrderId];
  state.completedManualPaid[ctx.shopifyOrderId] = {completedAt:new Date().toISOString(),...proof};
  return [];
}
