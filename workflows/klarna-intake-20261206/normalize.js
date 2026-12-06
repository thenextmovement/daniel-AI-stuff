
const orders = $input.all().flatMap(item => {
  const payload = item.json || {};
  if (Array.isArray(payload.orders)) return payload.orders;
  return payload.id && payload.name ? [payload] : [];
});
const state = $getWorkflowStaticData('global');
state.completed = state.completed || {};
state.pendingOnlinePayments = state.pendingOnlinePayments || {};
state.paymentPolicyAlerts = state.paymentPolicyAlerts || {};
const ONLINE_GATEWAYS = new Set(['paypal','mollie - credit card','mollie - klarna pay later.']);
// Klarna checkout variants use the normal paid-only online billing path.
const isOnlineGateway = value => ONLINE_GATEWAYS.has(value) || /^(?:mollie\s*-\s*)?klarna(?:\s+(?:pay\s+(?:now|later)|slice\s+it))?\.?$/.test(value);
const OFFLINE_GATEWAYS = new Set(['manual']);
const safetyCutoverMs = Date.parse('2026-09-05T10:51:56.323Z');
const cents = value => Math.round(Number(value || 0) * 100);
const text = value => String(value || '').trim();
const attr = (order, matcher) => {
  const row = (Array.isArray(order.note_attributes) ? order.note_attributes : []).find(entry => matcher.test(text(entry.name)));
  return text(row?.value);
};
const address = (value, fallbackEmail='') => {
  const source = value || {};
  const firstName = text(source.first_name);
  const lastName = text(source.last_name);
  return {
    company:text(source.company),
    name:text(source.name) || [firstName,lastName].filter(Boolean).join(' '),
    firstName,
    lastName,
    street:[text(source.address1),text(source.address2)].filter(Boolean).join(', '),
    zip:text(source.zip),
    city:text(source.city),
    country:text(source.country_code || source.country),
    phone:text(source.phone),
    email:text(source.email || fallbackEmail)
  };
};
const properties = line => Array.isArray(line?.properties) ? line.properties : [];
const neonSize = line => {
  const rows = properties(line);
  const area = rows.find(row => /^(bereich|produktbereich|category)$/i.test(text(row?.name)))?.value;
  let size = '';
  if (/(?:led[\s-]*leuchtschild|neonschild|neon\s*sign)/i.test(text(area))) {
    const description = rows.find(row => /^(beschreibung|description)$/i.test(text(row?.name)))?.value;
    const match = text(description).match(/(?:größe|groesse|grösse)\s*:\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*cm\b/i);
    if (match) size = match[1] + ' x ' + match[2] + ' cm';
  }
  return size;
};
const output = [];
for (const order of orders) {
  try {
  const orderName = text(order.name).toUpperCase();
  if (!/^#NEONT\d+$/.test(orderName)) continue;
  if (order._ticket247Route === 'ALERT') {
    output.push({json:order});
    continue;
  }
  const numericShopifyOrderId = text(order.id).replace(/^gid:\/\/shopify\/Order\//i,'');
  const sourceOfferId = attr(order,/^NEONTRIP Offer ID$/i);
  const shopifyOrderId = sourceOfferId ? numericShopifyOrderId : (text(order.admin_graphql_api_id) || 'gid://shopify/Order/' + numericShopifyOrderId);
  const rawFinancialStatus = text(order.financial_status).toLowerCase();
  const gatewayNames = (Array.isArray(order.payment_gateway_names) ? order.payment_gateway_names : [])
    .map(value => text(value).toLowerCase())
    .filter(Boolean);
  const legacyGateway = text(order.gateway).toLowerCase();
  if (!gatewayNames.length && legacyGateway) gatewayNames.push(legacyGateway);
  const uniqueGateways = [...new Set(gatewayNames)].sort();
  const gatewaysKnown = uniqueGateways.every(value => isOnlineGateway(value) || OFFLINE_GATEWAYS.has(value));
  const paymentRoute = !gatewaysKnown ? 'UNKNOWN' : uniqueGateways.some(isOnlineGateway) ? 'ONLINE' : 'VORKASSE';
  const hasRefund = Array.isArray(order.refunds) && order.refunds.length > 0;
  const isCancelled = Boolean(order.cancelled_at);
  const shopifyPaymentObserved = rawFinancialStatus === 'paid';
  if (paymentRoute === 'UNKNOWN') {
    const signature = numericShopifyOrderId + ':' + uniqueGateways.join('|');
    if (!state.paymentPolicyAlerts[signature]) {
      state.paymentPolicyAlerts[signature] = new Date().toISOString();
      output.push({json:{
        _ticket247Route:'ALERT',
        alertType:'UNKNOWN_GATEWAY',
        shopifyOrderId:numericShopifyOrderId,
        shopifyOrderName:orderName,
        gatewayNames:uniqueGateways,
        financialStatus:rawFinancialStatus
      } });
    }
    continue;
  }
  if (paymentRoute === 'ONLINE' && !shopifyPaymentObserved && !hasRefund && !isCancelled) {
    const existing = state.pendingOnlinePayments[numericShopifyOrderId];
    if (existing) {
      existing.shopifyOrderName = orderName;
      existing.gatewayNames = uniqueGateways;
      existing.lastSeenAt = new Date().toISOString();
    } else {
      const now = Date.now();
      state.pendingOnlinePayments[numericShopifyOrderId] = {
        shopifyOrderId:numericShopifyOrderId,
        shopifyOrderName:orderName,
        gatewayNames:uniqueGateways,
        firstSeenAt:new Date(now).toISOString(),
        lastSeenAt:new Date(now).toISOString(),
        attempts:0,
        alerted:false,
        nextCheckAt:new Date(now + 60*60*1000).toISOString()
      };
    }
    continue;
  }
  if (paymentRoute === 'ONLINE') delete state.pendingOnlinePayments[numericShopifyOrderId];
  // A completed paid import is not a new order after a refund/cancellation.
  // Financial events remain with the existing Shopify event adapter.
  if ((hasRefund || isCancelled) && state.completed[text(order.id) + ':paid']) continue;
  const transitionKey = shopifyPaymentObserved ? 'paid' : 'created';
  const fingerprint = text(order.id) + ':' + transitionKey;
  if (state.completed[fingerprint]) continue;
  const orderUpdatedMs = Date.parse(order.updated_at || order.processed_at || order.created_at || '');
  if (Number.isFinite(orderUpdatedMs) && orderUpdatedMs < safetyCutoverMs) continue;
  const email = text(attr(order,/rechnungs.?e.?mail|invoice.?email/i) || order.email || order.contact_email || order.customer?.email).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('FATAL_shopify_order_invoice_email_missing:' + orderName);
  const billingAddress = address(order.billing_address || order.shipping_address, email);
  const deliveryAddress = address(order.shipping_address || order.billing_address, email);
  billingAddress.invoiceEmail = email;
  billingAddress.projectNumber = attr(order,/projekt.?nummer|project.?number/i);
  billingAddress.vatId = attr(order,/ust.?id|umsatzsteuer|vat.?id/i) || text(order._shopifyCustomerTaxId);
  const lineItems = [];
  const lineIndex = new Map();
  const decimalCents = value => {
    const raw = text(value).replace(/\s/g,'');
    const normalized = raw.includes(',') ? raw.replace(/\./g,'').replace(',','.') : raw;
    return cents(normalized);
  };
  const shopifyTotalGrossCents = cents(order.current_total_price ?? order.total_price);
  const shopifyVatCents = cents(order.current_total_tax ?? order.total_tax);
  const noteTotals = text(order.note).match(/Netto:\s*([\d.,]+)\s*\/\s*MwSt:\s*([\d.,]+)\s*\/\s*Brutto:\s*([\d.,]+)/i);
  let noteTaxFallback = null;
  if (shopifyVatCents === 0 && noteTotals && deliveryAddress.country === 'DE' && order.tax_exempt !== true) {
    const noteNetCents = decimalCents(noteTotals[1]);
    const noteVatCents = decimalCents(noteTotals[2]);
    const noteGrossCents = decimalCents(noteTotals[3]);
    const lineRows = Array.isArray(order.line_items) ? order.line_items : [];
    const allTaxable = lineRows.every(line => line.taxable !== false);
    const computedVatCents = noteGrossCents - Math.round(noteGrossCents / 1.19);
    if (allTaxable && Math.abs(noteGrossCents - shopifyTotalGrossCents) <= 1 && noteNetCents + noteVatCents === noteGrossCents && noteVatCents > 0 && Math.abs(computedVatCents - noteVatCents) <= 1) {
      noteTaxFallback = { netCents:shopifyTotalGrossCents-noteVatCents, vatCents:noteVatCents, grossCents:shopifyTotalGrossCents };
    }
  }
  const addLine = ({title,section,quantity,unitNetCents,unitGross}) => {
    const normalizedQuantity = Math.max(1, Number(quantity || 1));
    const exactUnitGross = Number(unitGross);
    if (!Number.isFinite(exactUnitGross) || exactUnitGross < 0) throw new Error('shopify_order_line_gross_invalid:' + orderName);
    const grossKey = Math.round(exactUnitGross * 1000000);
    const key = JSON.stringify([title,section,unitNetCents,grossKey]);
    const existing = lineIndex.get(key);
    if (existing) {
      existing.quantity += normalizedQuantity;
      existing.normalizedQuantity += normalizedQuantity;
      return;
    }
    const item = {title,section,quantity:normalizedQuantity,normalizedQuantity,unitPriceNet:unitNetCents/100,unitPriceGross:exactUnitGross};
    lineIndex.set(key,item);
    lineItems.push(item);
  };
  for (const line of (Array.isArray(order.line_items) ? order.line_items : [])) {
    const quantity = Math.max(1, Number(line.quantity || 1));
    const gross = cents(line.price) * quantity - (Array.isArray(line.discount_allocations) ? line.discount_allocations.reduce((sum,row)=>sum+cents(row.amount),0) : 0);
    const explicitTax = Array.isArray(line.tax_lines) ? line.tax_lines.reduce((sum,row)=>sum+cents(row.price),0) : 0;
    const tax = explicitTax || (noteTaxFallback && gross > 0 ? gross - Math.round(gross / 1.19) : 0);
    const baseTitle = text(line.title || line.name || 'Position');
    const size = neonSize(line);
    const title = size && !/\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?\s*cm\b/i.test(baseTitle) ? baseTitle + ' – ' + size : baseTitle;
    addLine({title,section:'produkt',quantity,unitNetCents:Math.round((gross-tax)/quantity),unitGross:gross/quantity/100});
  }
  for (const shipping of (Array.isArray(order.shipping_lines) ? order.shipping_lines : [])) {
    const gross = cents(shipping.discounted_price ?? shipping.price);
    const tax = Array.isArray(shipping.tax_lines) ? shipping.tax_lines.reduce((sum,row)=>sum+cents(row.price),0) : 0;
    addLine({title:text(shipping.title || shipping.code || 'Versand'),section:'versand',quantity:1,unitNetCents:gross-tax,unitGross:gross/100});
  }
  if (!lineItems.length) throw new Error('shopify_order_line_items_missing:' + orderName);
  const totalGrossCents = noteTaxFallback?.grossCents ?? shopifyTotalGrossCents;
  const vatCents = noteTaxFallback?.vatCents ?? shopifyVatCents;
  const subtotalNetCents = totalGrossCents - vatCents;
  const itemNetCents = lineItems.reduce((sum,row)=>sum+cents(row.unitPriceNet)*Number(row.normalizedQuantity||1),0);
  const difference = subtotalNetCents - itemNetCents;
  if (difference) {
    let reconciliationIndex = -1;
    for (let index=lineItems.length-1; index>=0; index-=1) {
      if (lineItems[index].section === 'produkt' && Number(lineItems[index].normalizedQuantity) === 1) {
        reconciliationIndex = index;
        break;
      }
    }
    if (reconciliationIndex < 0) reconciliationIndex = lineItems.findIndex(row => Number(row.normalizedQuantity) === 1);
    if (reconciliationIndex >= 0) {
      const row = lineItems[reconciliationIndex];
      row.unitPriceNet = (cents(row.unitPriceNet) + difference) / 100;
    } else {
      const row = lineItems[lineItems.length - 1];
      const quantity = Number(row.normalizedQuantity);
      const originalUnit = cents(row.unitPriceNet);
      const wholeUnitAdjustment = Math.trunc(difference / quantity);
      const remainder = difference - wholeUnitAdjustment * quantity;
      const adjustedUnit = originalUnit + wholeUnitAdjustment;
      row.unitPriceNet = adjustedUnit / 100;
      if (remainder) {
        row.quantity = quantity - 1;
        row.normalizedQuantity = quantity - 1;
        lineItems.push({...row,quantity:1,normalizedQuantity:1,unitPriceNet:(adjustedUnit+remainder)/100});
      }
    }
  }
  const itemGrossCents = Math.round(lineItems.reduce((sum,row)=>sum+Number(row.unitPriceGross||0)*100*Number(row.normalizedQuantity||1),0));
  if (itemGrossCents !== totalGrossCents) throw new Error('shopify_order_line_gross_total_mismatch:' + orderName);
  const vatId = text(billingAddress.vatId).toUpperCase().replace(/[^A-Z0-9]/g,'');
  const shopifyTaxId = text(order._shopifyCustomerTaxId).toUpperCase().replace(/[^A-Z0-9]/g,'');
  const shopifyValidatedReverseCharge = Boolean(vatId && shopifyTaxId === vatId && order.tax_exempt === true && shopifyVatCents === 0);
  const vatValidation = vatId ? {checked:shopifyValidatedReverseCharge,valid:shopifyValidatedReverseCharge,normalizedVatId:vatId,countryCode:vatId.slice(0,2),source:shopifyValidatedReverseCharge?'shopify_customer_tax_settings':undefined} : null;
  const customerName = text(order.customer?.first_name || deliveryAddress.firstName) + ' ' + text(order.customer?.last_name || deliveryAddress.lastName);
  const manualPaidRawAmount = order.current_total_price ?? order.total_price;
  const manualPaidSourceAmountCents = ['string','number'].includes(typeof manualPaidRawAmount) && String(manualPaidRawAmount).trim() && Number.isFinite(Number(manualPaidRawAmount))
    ? Math.round(Number(manualPaidRawAmount) * 100) : null;
  const manualPaidSourceCurrency = typeof order.currency === 'string' && /^[a-z]{3}$/i.test(order.currency.trim()) ? order.currency.trim().toUpperCase() : null;
  const normalized = {
    _ticket247Route:'PROCESS',
    fingerprint,
    source:'shopify-universal',
    sourceEventId:'shopify-universal:' + text(order.id) + ':' + transitionKey,
    shopifyOrderId,
    shopifyOrderName:orderName,
    invoiceEmail:email,
    projectNumber:billingAddress.projectNumber || null,
    customer:{name:customerName.trim() || billingAddress.name || deliveryAddress.name,company:billingAddress.company || deliveryAddress.company,email,phone:text(order.customer?.phone || deliveryAddress.phone)},
    billingAddress,
    deliveryAddress,
    lineItems,
    totals:{subtotalNet:subtotalNetCents/100,vatAmount:vatCents/100,totalGross:totalGrossCents/100,currency:text(order.currency || 'EUR').toUpperCase()},
    vatValidation,
    acceptedAt:order.created_at || order.processed_at || new Date().toISOString(),
    initialFinancialStatus:(order.cancelled_at || (Array.isArray(order.refunds)&&order.refunds.length)) ? 'paid' : rawFinancialStatus,
    shopifyPaymentObserved,
    paymentRoute,
    manualShopifyPaidObserved:paymentRoute === 'VORKASSE' && shopifyPaymentObserved,
    ...(paymentRoute === 'VORKASSE' && shopifyPaymentObserved ? {
      manualPaidSourceAmountCents,
      manualPaidSourceCurrency,
      sourceRevision:{
        updatedAt:typeof order.updated_at === 'string' ? order.updated_at : undefined,
        financialStatus:typeof order.financial_status === 'string' ? order.financial_status : undefined,
        cancelledAt:order.cancelled_at === null || typeof order.cancelled_at === 'string' ? order.cancelled_at : undefined,
        refundCount:Array.isArray(order.refunds) ? order.refunds.length : undefined,
        manualPaidObserved:paymentRoute === 'VORKASSE' && shopifyPaymentObserved,
        paymentRoute
      }
    } : {})
  };
  output.push({ json: normalized });
  } catch (error) {
    const message = String(error?.message || '');
    const errorCode = message.split(':')[0];
    const knownValidation = new Set(['FATAL_shopify_order_invoice_email_missing','shopify_order_line_gross_invalid','shopify_order_line_items_missing','shopify_order_line_gross_total_mismatch']);
    if (!knownValidation.has(errorCode)) throw error;
    output.push({json:{
      _ticket247Route:'ALERT',alertType:'ORDER_NORMALIZATION_FAILED',
      shopifyOrderId:text(order.id),shopifyOrderName:text(order.name).toUpperCase(),
      financialStatus:text(order.financial_status),errorCode,
      sourceUpdatedAt:text(order.updated_at)
    }});
  }
}
return output;