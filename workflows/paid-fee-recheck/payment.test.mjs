import fs from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const file=process.env.BASELINE?'baseline.json':'candidate.json';
const {node}=JSON.parse(fs.readFileSync(new URL(file,import.meta.url)));
const qid='00000000-0000-4000-8000-000000000001';
const ctx={action:'CONTINUE',shopifyOrderName:'#NEONT9001',shopifyOrderId:'999999999',shopifyCreatedAt:'2026-01-01',customerCompany:'Test Studio',customerName:'Test Payer',amountCents:147322,easybillAmountCents:147322,easybillNumber:'#NEONT9001',easybillCurrency:'EUR',easybillDocumentId:'1234',easybillPaidCents:146822,easybillRemainingCents:500,_manualPaidReconcile:{jobId:'test'}};
const tx={id:qid,amount_cents:151422,currency:'EUR',status:'completed',side:'credit',settled_at:'2026-12-01',reference:'NEONT9001',counterparty_name:'Test Payer'};
const ledger={page:1,pages:1,total:2,items:[{id:1,document_id:1234,amount:-500,is_overdue_fee:true,payment_at:'2026-01-01'},{id:2,document_id:1234,amount:147322,is_overdue_fee:false,payment_at:'2026-12-01',notice:'Qonto-ID '+qid}]};
function run(edit=()=>{},legacy=false) {
 const c=structuredClone(ctx),t=structuredClone(tx),l=structuredClone(ledger),state={pendingManualPaid:{[c.shopifyOrderId]:{}},manualPaidAlerts:{existing:true}};
 if(legacy)delete c._manualPaidReconcile;
 edit(c,t,l);
 const result=new Function('$','$input','$getWorkflowStaticData',node.parameters.jsCode)(name=>({first:()=>({json:c}),all:()=>[{json:t}]}),{first:()=>({json:l})},()=>state);
 return {r:result[0]?.json,state,result};
}
test('already booked principal with fee is terminal without payment or mail',()=>{const {r}=run();assert.equal(r._manualPaidOutcome,'EXACT_INVOICE_PAID');assert.equal(r._manualPaidProof.paidCents,147322);assert.equal(r._manualPaidProof.easybillReportedPaidCents,146822);assert.equal(r._manualPaidProof.outstandingFeeCents,500);assert.equal(r.qontoPaymentsToBook,undefined);assert.equal(r.action,'PRINCIPAL_ALREADY_PAID')});
test('legacy queue completes once and retains alert deduplication',()=>{const {state,result}=run(()=>{},true);assert.equal(result.length,0);assert.equal(state.pendingManualPaid['999999999'],undefined);assert.equal(state.completedManualPaid['999999999'].paidCents,147322);assert.equal(state.completedManualPaid['999999999'].outstandingFeeCents,500);assert.equal(state.manualPaidAlerts.existing,true)});
for (const [name,edit] of [
 ['incomplete pages',(c,t,l)=>l.pages=2],['missing ledger row',(c,t,l)=>l.total=3],
 ['unknown negative payment',(c,t,l)=>l.items[0].is_overdue_fee=false],
 ['wrong document',(c,t,l)=>l.items[1].document_id=2222],
 ['duplicate payment id',(c,t,l)=>l.items[1].id=1],
 ['missing Qonto ID',(c,t,l)=>l.items[1].notice=''],
 ['wrong Qonto ID',(c,t,l)=>l.items[1].notice='Qonto-ID 00000000-0000-4000-8000-000000000002'],
 ['conflicting order reference',(c,t,l)=>t.reference='NEONT9001 NEONT9002'],
 ['pending bank credit',(c,t,l)=>t.status='pending'],['foreign currency',(c,t,l)=>t.currency='USD'],
 ['wrong payment date',(c,t,l)=>l.items[1].payment_at='2026-11-30'],
 ['net ledger does not match invoice',(c,t,l)=>c.easybillPaidCents=146821],
 ['principal not fully paid',(c,t,l)=>{l.items[1].amount=147000;c.easybillPaidCents=146500;}],
 ['positive fee entry',(c,t,l)=>{l.items[0].amount=500;c.easybillPaidCents=147822;}],
 ['bank amount smaller than allocated',(c,t,l)=>t.amount_cents=147000],
 ['missing explicit fee flag',(c,t,l)=>delete l.items[0].is_overdue_fee],
 ])test(name+' cannot complete principal',()=>assert.notEqual(run(edit).r?._manualPaidOutcome,'EXACT_INVOICE_PAID'));
test('new strongly identified overpayment still takes existing posting path',()=>{const {r}=run((c,t,l)=>{c.customerCompany='Test Payer';c.easybillPaidCents=0;c.easybillRemainingCents=147322;l.total=0;l.items=[];});assert.equal(r.action,'CONTINUE');assert.equal(r.overpaymentAccepted,true);assert.equal(r.qontoPaymentsToBook[0].amountCents,151422)});
test('new overpayment by unrelated payer remains blocked',()=>{const {r}=run((c,t,l)=>{c.easybillPaidCents=0;c.easybillRemainingCents=147322;l.total=0;l.items=[];});assert.equal(r.action,'ALERT')});
test('new exact payment still takes existing posting path',()=>{const {r}=run((c,t,l)=>{c.easybillPaidCents=0;c.easybillRemainingCents=147322;t.amount_cents=147322;l.total=0;l.items=[];});assert.equal(r.action,'CONTINUE');assert.equal(r.qontoAmountToBookCents,147322)});
test('terminal routing bypasses all posting and email nodes',()=>{const p=JSON.parse(fs.readFileSync(new URL('./candidate.json',import.meta.url)));assert.deepEqual(p.connections['Already Booked Principal Terminal?'].main.map(a=>a.map(x=>x.node)),[['Prepare Manual Paid Reconciliation Completion'],['Qonto Match Unique?']]);const expression=p.terminalNode.parameters.conditions.conditions[0].leftValue;assert.equal(new Function('$json','return '+expression.slice(3,-2))(run().r),true);assert.equal(new Function('$json','return '+expression.slice(3,-2))({action:'CONTINUE'}),false)});
