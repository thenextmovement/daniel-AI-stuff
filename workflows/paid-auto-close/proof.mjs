// Live provider evidence only. Never creates or alters a payment.
export function verifyPaid(candidate, shop, invoice, ledger) {
 const text=v=>String(v??'');
 const money=v=>typeof v==='string' && /^\d+(?:\.\d{1,2})?$/.test(v) ? Math.round(Number(v)*100) : null;
 const safe=v=>Number.isSafeInteger(v)&&v>=0;
 const no=(reason)=>({eligible:false,reason});
 if(text(shop?.id)!==candidate.orderId || shop?.name!==candidate.orderName || shop.financial_status!=='paid' ||
    money(shop.total_outstanding)!==0 || shop.currency!=='EUR' || shop.cancelled_at!==null || shop.test!==false ||
    !safe(candidate.amountCents) || candidate.amountCents<=0) return no('SHOPIFY_NOT_CONFIRMED');
 if(!invoice || !/^\d+$/.test(text(invoice.id)) || (candidate.invoiceId && text(invoice.id)!==candidate.invoiceId) ||
    invoice.number!==(candidate.invoiceNumber||candidate.orderName) || invoice.type!=='INVOICE' ||
    invoice.is_draft!==false || invoice.cancel_id!=null || invoice.currency!=='EUR' ||
    invoice.amount!==candidate.amountCents || !safe(invoice.paid_amount)) return no('EASYBILL_NOT_CONFIRMED');
 let basis=null;
 if(invoice.paid_at && invoice.paid_amount>=invoice.amount) basis='EXACT_INVOICE_PAID';
 const s=candidate.settlement;
 if(!basis && invoice.paid_at && s && ['SKONTO','WAIVER'].includes(s.settlementType) && s.sourceTask &&
    s.invoiceGrossCents===invoice.amount && s.receivedCents===invoice.paid_amount &&
    safe(s.allowanceCents??s.skontoCents) && s.receivedCents+(s.allowanceCents??s.skontoCents)===invoice.amount &&
    (!s.easybillDocumentId||text(s.easybillDocumentId)===text(invoice.id)) &&
    (!s.shopifyOrderId||s.shopifyOrderId===candidate.orderId)) basis='APPROVED_SETTLEMENT';
 const rows=ledger?.items;
 if(!basis && Array.isArray(rows) && Number(ledger.page)===1 && Number(ledger.pages)===1 &&
    Number(ledger.total)===rows.length && rows.length>1) {
   const ids=new Set();let principal=0,fees=0,valid=true;
   for(const p of rows){
    if(!/^\d+$/.test(text(p.id))||ids.has(text(p.id))||text(p.document_id)!==text(invoice.id)||!Number.isSafeInteger(p.amount)){valid=false;break;}
    ids.add(text(p.id));
    if(p.is_overdue_fee===true&&p.amount<0) fees-=p.amount;
    else if(p.is_overdue_fee===false&&p.amount>0) principal+=p.amount;
    else {valid=false;break;}
   }
   if(valid&&safe(principal)&&safe(fees)&&fees>0&&principal===invoice.amount&&principal-fees===invoice.paid_amount) basis='BOOKED_PRINCIPAL';
 }
 if(!basis)return no('EASYBILL_NOT_PAID');
 if(money(shop.total_price)!==candidate.amountCents && !(basis==='APPROVED_SETTLEMENT' && money(shop.total_price)===s.receivedCents))return no('SHOPIFY_AMOUNT_NOT_CONFIRMED');
 return {eligible:true,basis,shopify:{id:candidate.orderId,name:shop.name,status:'paid',outstandingCents:0,amountCents:money(shop.total_price),currency:'EUR',cancelledAt:null},
 invoice:{id:text(invoice.id),number:invoice.number,type:invoice.type,amountCents:invoice.amount,paidCents:invoice.paid_amount,paidAt:invoice.paid_at||null,currency:'EUR',isDraft:false,cancelId:null},
 payments: basis==='BOOKED_PRINCIPAL'?rows.map(p=>({id:text(p.id),documentId:text(p.document_id),amount:p.amount,isOverdueFee:p.is_overdue_fee})):[]};
}
