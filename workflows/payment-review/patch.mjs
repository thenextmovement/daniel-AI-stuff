const read = 'Read Open Payment Reviews', build = 'Build Daily Payment Review';
const lookup = 'Check Payment Review Settlements';
export function patch(workflow) {
  const node = name => workflow.nodes.find(n => n.name === name);
  const edit = (name, before, after) => {
    const p = node(name).parameters;
    if (p.jsCode.split(before).length !== 2) throw Error('Unexpected source: ' + name);
    p.jsCode = p.jsCode.replace(before, () => after);
  };
  // Keep the boundary after the fourth digit before stripping separators.
  edit('Validate & Extract', 'let match = compactOrderReference.match(neonRegex);', String.raw`const bounded = [...orderReference.matchAll(/(?:^|[^A-Z0-9])(?:PF[\s_#-]*|R[\s_#-]*)?N[\s_-]*E[\s_-]*O[\s_-]*N[\s_-]*T?[\s_#-]*(\d(?:[\s_-]*\d){3})(?![A-Z0-9])/gi)];
  const numbers = [...new Set(bounded.map(m => m[1].replace(/\D/g,'')))];
  let match = numbers.length === 1 ? [null, numbers[0]] : compactOrderReference.match(neonRegex);`);
  // Preserve HTTP retries. n8n may wrap a 500 as ERR_BAD_RESPONSE.
  edit('Legacy: Classify Missing Case', "  ['', 'BILLING_PAYMENT_FAILED'].includes(String(previous.billingFailureCode || '').toUpperCase());", `  (['', 'BILLING_PAYMENT_FAILED'].includes(String(previous.billingFailureCode || '').toUpperCase()) ||
   (/\\b500\\b/.test(previous.billingFailureDetail || '') && /\\bbilling_payment_failed\\b/i.test(previous.billingFailureDetail || '')));`);
  // Reusing a finalized invoice must not enqueue another customer delivery.
  edit('Legacy: Prepare Existing Invoice Case', 'p_snapshot:{customerEmailSuppressed:previous.overpaymentAccepted===true', 'p_snapshot:{customerEmailSuppressed:true');
  edit('Validate Billing v2 Payment', "  ['PAID', 'INVOICED', 'DELIVERED'].includes(billingCaseStatus);", `  matchStatus === 'MATCHED' &&
  (['PAID', 'INVOICED', 'DELIVERED'].includes(billingCaseStatus) ||
   (billingCaseStatus === 'INVOICE_PENDING' && payment.receivedCents === payment.invoiceGrossCents &&
    Number.isSafeInteger(payment.receivedCents) && payment.receivedCents > 0));`);
  const verify = JSON.parse(JSON.stringify(node(read)));
  verify.id = '3de22383-7401-41c5-84cb-e90012b26a4b';
  verify.name = lookup;
  verify.position = [2560, 3350];
  verify.parameters.url = "={{ 'https://klibiejfisijpagzkxls.supabase.co/rest/v1/billing_payments?select=provider_transaction_id,amount_cents,currency,match_status,easybill_projection_status,billing_cases!inner(shopify_order_name,paid_at,status,cancelled_at,refunded_at,total_gross_cents,currency,billing_payments(provider,amount_cents,currency,match_status,shopify_projection_status,easybill_projection_status))&provider=eq.QONTO&provider_transaction_id=in.(' + ($json.body.map(r => String(r.source_ref).slice(6)).filter(id => /^[a-zA-Z0-9_-]{1,100}$/.test(id)).join(',') || 'none') + ')' }}";
  workflow.nodes.push(verify);
  workflow.connections[lookup] = workflow.connections[read];
  workflow.connections[read] = {main:[[{node:lookup,type:'main',index:0}]]};
  edit(build, 'const response = $input.first().json;', `const response = $('Read Open Payment Reviews').first().json;
const result = $input.first().json;
if (Number(result.statusCode) !== 200 || !Array.isArray(result.body)) throw Error('QONTO_SETTLEMENT_CHECK_UNCONFIRMED');
const settled = new Map(result.body.map(p => ['qonto:' + p.provider_transaction_id, p]));
function confirmed(row) {
  const p = settled.get(row.source_ref), c = p?.billing_cases, payments = c?.billing_payments;
  if (!c?.paid_at || c.cancelled_at || c.refunded_at || !['INVOICED','DELIVERED','PAID'].includes(c.status)) return false;
  const m = row.metadata || {};
  if (m.possible_order && '#' + String(m.possible_order).replace(/^#/,'') !== c.shopify_order_name) return false;
  return p.match_status === 'MATCHED' && p.easybill_projection_status === 'DONE' &&
    m.currency === 'EUR' && c.currency === 'EUR' && p.currency === 'EUR' &&
    Math.round(Number(m.amount) * 100) === p.amount_cents && Array.isArray(payments) &&
    payments.every(x => x.provider === 'QONTO' && x.currency === 'EUR' && x.match_status === 'MATCHED' &&
      x.easybill_projection_status === 'DONE' && ['PENDING','DONE'].includes(x.shopify_projection_status)) &&
    payments.some(x => x.shopify_projection_status === 'DONE') &&
    payments.reduce((s,x) => s + x.amount_cents,0) === c.total_gross_cents;
}`);
  edit(build, "r.incident_type === 'payment_review' &&", "r.incident_type === 'payment_review' && !confirmed(r) &&");
  return workflow;
}
