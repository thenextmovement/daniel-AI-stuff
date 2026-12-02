import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const patch=JSON.parse(fs.readFileSync(new URL('../workflows/qonto/employee-insurance-refunds.patch.json',import.meta.url)));
const code=name=>patch.operations.find(x=>x.updates['parameters.jsCode'].includes(name))?.updates['parameters.jsCode'];
const validate=patch.operations[0].updates['parameters.jsCode'];
const run=(code,input,webhook=input)=>new Function('$input','$',code)({first:()=>({json:input})},()=>({first:()=>({json:webhook})}));
const aok={id:'aok-test',side:'credit',amount:966.43,label:'AOK Rheinland/Hamburg',reference:'003300934829 OB-73397455 EUR 966,43- ERSTATTUNG DIFFERENZBETRAG ZUR SCHAETZUNG 11.2026'};
test('payroll insurance reimbursement suppresses initial mail and incident',()=>{
 assert.equal(run(validate,{body:{data:aok}})[0].json.reason,'employee_insurance_refund');
 assert.equal(run(validate,{body:{data:aok}})[0].json.sendEmail,false);
 assert.deepEqual(run(patch.operations[1].updates['parameters.jsCode'],{raw_transaction:aok}),[]);
});
test('insurer buying signs or unclear payments still require processing',()=>{
 for(const reference of ['NEONT4835 Erstattung Differenzbetrag zur Schätzung','Rechnung Schild Erstattung Differenzbetrag zur Schätzung','Zahlung ohne weitere Angaben']) {
  assert.notEqual(run(validate,{...aok,reference})[0].json.reason,'employee_insurance_refund');
 }
 assert.notEqual(run(validate,{...aok,label:'Campari Deutschland GmbH'})[0].json.reason,'employee_insurance_refund');
});
test('insurance reference with umlauts is recognized; unknown payer is not suppressed',()=>{
 assert.equal(run(validate,{...aok,reference:'Erstattung Differenzbetrag zur Schätzung'})[0].json.reason,'employee_insurance_refund');
 assert.notEqual(run(validate,{...aok,label:''})[0].json.reason,'employee_insurance_refund');
});
test('daily review omits resolved non-sales insurance but retains customer payment',()=>{
 const row={id:'insurance',incident_type:'payment_review',status:'open',source_ref:'qonto:test',metadata:{payer:aok.label,reference:aok.reference}};
 const daily=patch.operations[2].updates['parameters.jsCode'];
 assert.deepEqual(run(daily,{statusCode:200,body:[row]}),[]);
 const customer={...row,id:'customer',metadata:{payer:'Campari',reference:'Payment of invoices'}};
 assert.deepEqual(run(daily,{statusCode:200,body:[row,customer]})[0].json.caseIds,['customer']);
});
test('bank debits and PayPal handling preserved',()=>{
 assert.equal(run(validate,{...aok,side:'debit'})[0].json.reason,'not_credit');
 assert.equal(run(validate,{...aok,label:'PayPal Europe'})[0].json.reason,'paypal_balance_payout');
});
