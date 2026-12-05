import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyPaid } from './proof.mjs';
const candidate={orderId:'123',orderName:'#NEONT123',amountCents:10000,invoiceId:'456',invoiceNumber:'#NEONT123',token:'abc'};
const shop={id:123,name:'#NEONT123',financial_status:'paid',total_outstanding:'0.00',total_price:'100.00',currency:'EUR',cancelled_at:null,test:false};
const inv={id:456,number:'#NEONT123',type:'INVOICE',amount:10000,paid_amount:10000,paid_at:'2026-12-05',currency:'EUR',is_draft:false,cancel_id:null};
const ledger={page:1,pages:1,total:0,items:[]};
const run=(s={},i={},l=ledger,c=candidate)=>verifyPaid(c,{...shop,...s},{...inv,...i},l);
test('exact paid closes',()=>assert.equal(run().basis,'EXACT_INVOICE_PAID'));
test('overpayment does not reopen paid principal',()=>assert.equal(run({}, {paid_amount:10500}).basis,'EXACT_INVOICE_PAID'));
for(const [name,s,i] of [['partial',{financial_status:'partially_paid',total_outstanding:'1.00'},{}],['wrong order',{id:124},{}],['cancelled',{cancelled_at:'2026-12-04'},{}],['test',{test:true},{}],['wrong invoice',{}, {id:457}],['draft',{}, {is_draft:true}],['wrong currency',{}, {currency:'USD'}],['unpaid',{}, {paid_amount:5000,paid_at:null}],['missing amount',{total_outstanding:null},{}]]) test(name,()=>assert.equal(run(s,i).eligible,false));
test('approved skonto only with matching recorded amounts and marked-paid invoice',()=>{let c={...candidate,settlement:{sourceTask:'approved',settlementType:'SKONTO',invoiceGrossCents:10000,receivedCents:9700,skontoCents:300}};assert.equal(run({}, {paid_amount:9700},ledger,c).basis,'APPROVED_SETTLEMENT');assert.equal(run({}, {paid_amount:9600},ledger,c).eligible,false);assert.equal(run({}, {paid_amount:9700,paid_at:null},ledger,c).eligible,false);});
test('separate fee cannot reopen fully booked principal',()=>{let l={page:1,pages:1,total:2,items:[{id:1,document_id:456,amount:10000,is_overdue_fee:false},{id:2,document_id:456,amount:-500,is_overdue_fee:true}]};assert.equal(run({}, {paid_amount:9500,paid_at:null},l).basis,'BOOKED_PRINCIPAL');assert.equal(run({}, {paid_amount:9500}, {...l,pages:2}).eligible,false);assert.equal(run({}, {paid_amount:9500}, {...l,items:[l.items[0],{...l.items[1],is_overdue_fee:false}]}).eligible,false);});

test('approved skonto may match reduced Shopify total, without accepting unrelated differences',()=>{let c={...candidate,settlement:{sourceTask:'approved',settlementType:'SKONTO',invoiceGrossCents:10000,receivedCents:9700,skontoCents:300}};let p=run({total_price:'97.00'},{paid_amount:9700},ledger,c);assert.equal(p.basis,'APPROVED_SETTLEMENT');assert.equal(p.shopify.amountCents,9700);assert.equal(run({total_price:'96.00'},{paid_amount:9700},ledger,c).eligible,false);assert.equal(run({total_price:'97.00'}).eligible,false);});
