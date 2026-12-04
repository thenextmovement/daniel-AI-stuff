
const claimed = ($('Claim Billing Job').first().json.body ?? $('Claim Billing Job').first().json).claimed;
if (!claimed?.job || !claimed?.billingCase) return [{json:{hasJob:false} }];
const job = claimed.job;
const billingCase = claimed.billingCase;
const originalInvoice = claimed.originalInvoice || null;
const address = billingCase.billing_address || {};
const delivery = billingCase.delivery_address || {};
const customer = billingCase.customer || {};
const aliases = {Deutschland:'DE',Germany:'DE',Österreich:'AT',Oesterreich:'AT',Austria:'AT',Schweiz:'CH',Switzerland:'CH'};
const country = value => { const raw=String(value||'').trim(); return /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : aliases[raw] || raw; };
const taxOption = billingCase.tax_treatment === 'EU_B2B_REVERSE_CHARGE' ? 'IG' : billingCase.tax_treatment === 'EXPORT_THIRD_COUNTRY' ? 'AL' : 'NULL';
const documentType = {CREATE_PROFORMA:'PROFORMA_INVOICE',CREATE_INVOICE:'INVOICE',CREATE_CREDIT:'CREDIT',CREATE_CANCELLATION:'STORNO'}[job.job_type];
if (!documentType) throw new Error('unsupported_billing_job_type:' + job.job_type);
const documentNumber = String(job.payload?.documentNumber || '');
if (!/^((PF|GS|ST)-)?NEONT\d+(-\d+)?$/.test(documentNumber.replace(/^#/,''))) throw new Error('invalid_document_number');
const customerNumber = 'NT-' + String(billingCase.shopify_order_name || '').replace(/[^A-Za-z0-9]/g,'');
const name = String(address.name || [address.firstName,address.lastName].filter(Boolean).join(' ') || customer.name || 'Kunde').trim();
const company = String(address.company || customer.company || name).trim();
const names = name.split(/\s+/);
const firstName = String(address.firstName || names.slice(0,-1).join(' ') || '').trim();
const lastName = String(address.lastName || names.slice(-1)[0] || company).trim();
const invoiceEmail = String(billingCase.customer_email || address.invoiceEmail || customer.email || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoiceEmail) || invoiceEmail.length > 254) throw new Error('billing_invoice_email_invalid');
const projectNumber = String(billingCase.project_number || address.projectNumber || '').trim();
if (projectNumber.length > 100 || /[<>\r\n]/.test(projectNumber)) throw new Error('billing_project_number_invalid');
const configuredVatPercent = Number(billingCase.original_vat_rate ?? billingCase.totals?.originalVatRate);
const effectiveVatPercent = Math.round((Number(billingCase.vat_cents||0) / Math.max(Number(billingCase.subtotal_net_cents||1),1))*10000)/100;
const vatPercent = billingCase.tax_exempt
  ? 0
  : Number.isFinite(configuredVatPercent)
    ? configuredVatPercent
    : billingCase.tax_treatment === 'DE_STANDARD'
      ? 19
      : effectiveVatPercent;
const sourceItems = Array.isArray(billingCase.line_items) ? billingCase.line_items : [];
let useGrossCalculation = !billingCase.tax_exempt && sourceItems.length > 0 && sourceItems.every((item)=>Number.isFinite(Number(item.unitPriceGross)) && Number(item.unitPriceGross) >= 0);
let items = sourceItems.flatMap((item)=>{
  const section = String(item.section||'').trim().toLowerCase();
  const title = String(item.title||'').trim();
  let description = title;
  if (section === 'versand') {
    const normalizedTitle = title.toLowerCase();
    if (normalizedTitle.includes('standardlieferung')) description = 'Standardlieferung';
    else if (normalizedTitle.includes('eilauftrag')) description = 'Eilauftrag';
    else if (normalizedTitle.includes('express')) description = 'Express';
    else description = title;
  }
  const position = {
    description:description.slice(0,4000),
    quantity:Number(item.normalizedQuantity || item.quantity || 1),
    unit:'Stück',
    ...(useGrossCalculation
      ? {single_price_gross:Number(item.unitPriceGross)*100}
      : {single_price_net:Math.round(Number(item.unitPriceNet || 0)*100)}),
    vat_percent:vatPercent
  };
  if (useGrossCalculation && item.lineGross !== undefined && item.lineGross !== null) {
    const lineGross = Number(item.lineGross);
    const quantity = position.quantity;
    if (!Number.isFinite(lineGross) || lineGross < 0 || !Number.isFinite(quantity) || quantity <= 0) throw new Error('billing_line_gross_invalid');
    const lineGrossCents = Math.round(lineGross * 100);
    if (Number.isSafeInteger(quantity)) {
      const lower = Math.floor(lineGrossCents / quantity);
      const upperCount = lineGrossCents - lower * quantity;
      const allocated = [];
      if (quantity - upperCount > 0) allocated.push({...position,quantity:quantity-upperCount,single_price_gross:lower});
      if (upperCount > 0) allocated.push({...position,quantity:upperCount,single_price_gross:lower+1});
      return allocated;
    }
    return [{...position,single_price_gross:lineGrossCents/quantity}];
  }
  return [position];
});
if (useGrossCalculation && ['CREATE_PROFORMA','CREATE_INVOICE'].includes(job.job_type)) {
  const projectedGrossCents = Math.round(items.reduce((sum,item)=>sum+item.single_price_gross*item.quantity,0));
  const roundingDeltaCents = Number(billingCase.total_gross_cents) - projectedGrossCents;
  if (!Number.isSafeInteger(roundingDeltaCents) || Math.abs(roundingDeltaCents) > 2) throw new Error('billing_document_line_gross_total_mismatch');
  // Approved 2-cent line-rounding allowance; keep the authoritative order total exact.
  if (roundingDeltaCents !== 0) {
    const index = items.findIndex(item => Number.isSafeInteger(item.quantity) && item.quantity > 0 &&
      Number.isSafeInteger(item.single_price_gross) && item.single_price_gross + roundingDeltaCents >= 0);
    if (index < 0) throw new Error('billing_document_line_gross_total_mismatch');
    const item = items[index];
    const adjusted = {...item, quantity:1, single_price_gross:item.single_price_gross + roundingDeltaCents};
    items.splice(index, 1, ...(item.quantity > 1 ? [{...item, quantity:item.quantity - 1}, adjusted] : [adjusted]));
  }
}
if(job.job_type==='CREATE_CREDIT') {
  if(!originalInvoice?.easybill_document_id) throw new Error('credit_original_invoice_missing');
  const refundLines=Array.isArray(job.payload?.refundLineItems)?job.payload.refundLineItems:[];
  items=refundLines.length?refundLines.map((item)=>({description:String(item.title||item.description||'Erstattung').slice(0,4000),quantity:Number(item.quantity||1),unit:'Stück',single_price_net:Math.round(Number(item.unitPriceNet||item.netAmount||0)*100),vat_percent:Number(item.vatPercent||vatPercent)})):[{description:'Erstattung zu '+String(billingCase.shopify_order_name||''),quantity:1,unit:'Stück',single_price_net:Number(job.payload.netCents||0),vat_percent:Number(job.payload.netCents||0)>0?Math.round((Number(job.payload.vatCents||0)/Number(job.payload.netCents))*10000)/100:0}];
  // Refund lines are net-priced; do not inherit the original invoice's calculation mode.
  useGrossCalculation = false;
  const refundNetCents = Number(job.payload?.netCents);
  const refundVatCents = Number(job.payload?.vatCents);
  const refundGrossCents = Number(job.payload?.grossCents ?? job.payload?.amountCents);
  // Preserve the exact booked refund, including one-cent partial-refund rounding.
  if (items.length === 1 && items[0].quantity === 1 &&
      [refundNetCents, refundVatCents, refundGrossCents].every(value => Number.isSafeInteger(value) && value >= 0) &&
      refundNetCents + refundVatCents === refundGrossCents &&
      items[0].single_price_net === refundNetCents &&
      Math.round(refundGrossCents / (1 + items[0].vat_percent / 100)) === refundNetCents) {
    const {single_price_net, ...creditItem} = items[0];
    items = [{...creditItem, single_price_gross:refundGrossCents}];
    useGrossCalculation = true;
  }
}
if(job.job_type==='CREATE_CANCELLATION'&&!originalInvoice?.easybill_document_id) throw new Error('cancellation_original_invoice_missing');
const dueInDays = billingCase.payment_method === 'KAUF_AUF_RECHNUNG' ? Number(billingCase.payment_terms_days || 14) : 0;
const paidInvoice = job.job_type === 'CREATE_INVOICE' && Boolean(billingCase.paid_at);
const cashAllowancePercent = Number(billingCase.cash_allowance_percent || 0);
const cashAllowanceDays = Number(billingCase.cash_allowance_days || 0);
const hasCashAllowance = Number.isFinite(cashAllowancePercent) && cashAllowancePercent > 0 && cashAllowancePercent < 100 && Number.isInteger(cashAllowanceDays) && cashAllowanceDays > 0;
const cashAllowanceText = hasCashAllowance ? String(cashAllowancePercent).replace('.', ',') + ' % Skonto bei Zahlung innerhalb von ' + cashAllowanceDays + ' Tagen.' : '';
const paymentText = paidInvoice
  ? 'Zahlung vollständig erhalten. Es ist keine weitere Zahlung erforderlich. Die Produktion ist zur Bearbeitung freigegeben.'
  : billingCase.payment_method === 'VORKASSE'
    ? 'Zahlbar sofort. Mit unserer Auftragsbestätigung beginnt die Produktion Ihres individuellen Auftrags bereits. Der Auftrag ist verbindlich. Sollte die Zahlung nicht rechtzeitig eingehen, kann die Produktion vor Fertigstellung pausiert werden. Dadurch kann sich der Liefertermin verschieben.'
    : 'Zahlbar innerhalb von ' + dueInDays + ' Tagen nach Erhalt der Ware.';
// Calculation only: an estimate must not silently become an actual supply date.
function resolveDeliveryDate({ order = {}, paidAt, invoiceDate, actualDeliveryDate }) {
  const dateOnly = value => {
    if (typeof value !== 'string') return null;
    let s = value.trim(), m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (m) s = `${m[3]}-${m[2]}-${m[1]}`;
    if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(s)) return null;
    if (s.includes('T')) {
      const stamp = new Date(s);
      if (!Number.isFinite(stamp.getTime())) return null;
      s = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Berlin'}).format(stamp);
    }
    const d = new Date(s + 'T12:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s ? s : null;
  };
  const actual = dateOnly(actualDeliveryDate);
  if (actual) return {date:actual, estimated:false, source:'actual_delivery'};
  const paid = dateOnly(paidAt), base = paid || dateOnly(invoiceDate);
  if (!base) throw new Error('delivery_date_base_missing');
  const calendarAdd = (base, count) => {
    const d = new Date(base+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+count);
    return d.toISOString().slice(0,10);
  };
  const holiday = day => {
    const y=Number(day.slice(0,4));
    const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
    const easter=`${y}-${String(Math.floor(n/31)).padStart(2,'0')}-${String(n%31+1).padStart(2,'0')}`;
    return ['01-01','05-01','10-03','12-25','12-26'].includes(day.slice(5)) || [-2,1,39,50].some(offset=>calendarAdd(easter,offset)===day);
  };
  const add = (count,unit) => {
    if (unit==='weeks') return calendarAdd(base,count*7);
    if (unit==='days') return calendarAdd(base,count);
    let current=base, left=count;
    while(left){current=calendarAdd(current,1);const weekday=new Date(current+'T12:00:00Z').getUTCDay();if(weekday!==0&&weekday!==6&&!holiday(current))left--;}
    return current;
  };
  const candidates=[];
  const relevant = /lieferzeit|liefertermin|wunschtermin|wunschdatum|lieferdatum|delivery.?date|delivery.?time|lead.?time|versand|shipping.?time|shipping/i;
  const read = (raw, key='', fromTitle=false) => {
    if(typeof raw!=='string') return;
    const s=raw.replace(/<[^>]*>/g,' ').trim();
    const context=key+' '+s;
    if(!relevant.test(context) && !(fromTitle && /standardversand|expressversand|standardlieferung|eilauftrag/i.test(s))) return;
    for(const token of s.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{2}\.\d{2}\.\d{4}\b/g)||[]){
      const date=dateOnly(token);if(date&&date>=base)candidates.push({date,source:'product_date',minimum:false});
    }
    // A duration in a keyed field may inherit its unit from the key.
    const input=/\b(?:Werktag|Arbeitstag|Tag|Woche|business day|working day|day|week)/i.test(s)?s:s+' '+(key.match(/Werktage?|Arbeitstage?|Kalendertage?|Tage?|Wochen?|business days?|working days?|days?|weeks?/i)?.[0]||'');
    const duration=/(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*(Werktage?n?|Arbeitstage?n?|Kalendertage?n?|Tage?n?|Wochen?|business days?|working days?|days?|weeks?)/ig;
    for(const match of input.matchAll(duration)){
      const count=Number(match[2]||match[1]);if(count<1||count>365)continue;
      const unit=/werk|arbeit|business|working/i.test(match[3])?'workdays':/woche|week/i.test(match[3])?'weeks':'days';
      candidates.push({date:add(count,unit),source:'product_duration',count,unit,minimum:/mindestens|minimum|at least/i.test(s)});
    }
  };
  for(const item of order.line_items || []){
    // Shopify shipping_lines are intentionally not consulted.
    read(item.title||item.name||'', '',true);
    for(const prop of item.properties||[])read(prop.value,String(prop.name||prop.key||''));
  }
  candidates.sort((a,b)=>b.date.localeCompare(a.date));
  const result=candidates[0]||{date:add(3,'weeks'),source:'fallback_3_weeks',count:3,unit:'weeks',minimum:false};
  return {...result,estimated:true,baseDate:base,baseSource:paid?'payment':'invoice_provisional',
    note:`Voraussichtliche Lieferung${result.minimum?' frühestens':''}: ${result.date.split('-').reverse().join('.')}.`+(!paid?' Vorläufig berechnet ab Rechnungsdatum; abhängig vom Zahlungseingang.':' Berechnet ab Zahlungseingang.'),
    workdayConvention:'Montag–Freitag, ohne bundesweite deutsche Feiertage'};
}

let deliveryEstimate = null;
if (documentType === 'INVOICE') {
  const response = $json.body ?? $json;
  const order = response.order;
  const expected = String(billingCase.shopify_order_id || '').replace(/^gid:\/\/shopify\/Order\//,'');
  if (!order || String(order.id) !== expected) throw new Error('billing_delivery_shopify_order_unavailable');
  const invoiceDate = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Berlin'}).format(new Date());
  deliveryEstimate = resolveDeliveryDate({order, paidAt:billingCase.paid_at, invoiceDate, actualDeliveryDate:billingCase.delivered_at});
}

const documentText = [deliveryEstimate?.estimated ? deliveryEstimate.note : '', projectNumber ? 'Projektnummer: ' + projectNumber : '', ...(documentType === 'CREDIT' ? ['Für diese Gutschrift ist keine Zahlung erforderlich.'] : [cashAllowanceText, paymentText])].filter(Boolean).join('\n\n');
const documentLabel = documentType==='PROFORMA_INVOICE'?'Pro-forma-Rechnung':documentType==='CREDIT'?'Gutschrift':documentType==='STORNO'?'Stornobeleg':'Rechnung';
const initialProforma = job.job_type === 'CREATE_PROFORMA' && Number(job.payload?.revision || 0) === 0;
const portalUrl = String(job.payload?.portalUrl || '').trim();
if (initialProforma && !/^https:\/\/rechnung\.neontrip\.de\/[A-Za-z0-9_-]+$/.test(portalUrl)) throw new Error('billing_portal_url_missing');
return [{json:{
  hasJob:true,
  job,
  billingCase,
  invoiceEmail,
  projectNumber,
  documentLabel,
  customerNumber,
  customerPayload:{number:customerNumber,company_name:company,last_name:lastName,first_name:firstName,street:String(address.street||''),zip_code:String(address.zip||address.zipCode||''),city:String(address.city||''),country:country(address.country||delivery.country),emails:[invoiceEmail],vat_identifier:billingCase.vat_id||null,tax_options:taxOption,delivery_company_name:String(delivery.company||delivery.contactCompany||company),delivery_first_name:String(delivery.firstName||delivery.contactName||''),delivery_last_name:String(delivery.lastName||''),delivery_street:String(delivery.street||''),delivery_zip_code:String(delivery.zip||delivery.zipCode||''),delivery_city:String(delivery.city||''),delivery_country:country(delivery.country)},
  documentNumber,
  deliveryEstimate,
  documentPayload:{...(documentType === 'INVOICE' ? {file_format_config:[{type:'default'},{type:'zugferd2_5_en16931'}],advanced_data_fields:[{identifier:'BT-22',value:[deliveryEstimate?.estimated ? deliveryEstimate.note : '',paidInvoice ? 'Zahlung vollständig erhalten. Es ist keine weitere Zahlung erforderlich.' : ''].filter(Boolean).join('\n\n') || 'Rechnung zum bestätigten Auftrag.'}]} : {}),...(deliveryEstimate ? {service_date:{type:"DELIVERY",date:deliveryEstimate.date} } : {}),type:documentType,number:documentNumber,order_number:String(billingCase.shopify_order_name||''),buyer_reference:projectNumber,external_id:job.idempotency_key,currency:billingCase.currency||'EUR',due_in_days:dueInDays,cash_allowance:hasCashAllowance?cashAllowancePercent:undefined,cash_allowance_days:hasCashAllowance?cashAllowanceDays:undefined,cash_allowance_text:hasCashAllowance?cashAllowanceText:undefined,customer_id:null,ref_id:originalInvoice?.easybill_document_id?Number(originalInvoice.easybill_document_id):undefined,items,vat_option:taxOption,vat_country:country(billingCase.tax_treatment==='EU_B2C_OSS'?delivery.country:(address.country||delivery.country)),shipping_country:country(delivery.country),title:documentLabel+' '+String(billingCase.shopify_order_name||''),text:documentText,bank_debit_form:paidInvoice?null:undefined,payment_link_enabled:paidInvoice?false:undefined,calc_vat_from:useGrossCalculation?1:0}
} }];