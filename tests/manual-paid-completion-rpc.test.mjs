import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const p=JSON.parse(fs.readFileSync(new URL('../workflows/manual-paid/completion-rpc.patch.json',import.meta.url)));
const prepare=p.operations[0].updates['parameters.jsCode'], verify=p.operations[2].updates['parameters.jsCode'];
const claim={jobId:'11111111-1111-4111-8111-111111111111',leaseToken:'test-only',executionId:'1234',inputGeneration:1,inputFingerprint:'a'.repeat(64),bindingFingerprint:'b'.repeat(64)};
const proof={easybillDocumentId:'123',easybillNumber:'#NEONT4874',invoiceAmountCents:167671,paidCents:167671,expectedAmountCents:167671,currency:'EUR'};
const run=input=>new Function('$input','$',prepare)({first:()=>({json:input})},()=>{throw Error('unexpected lookup')});
test('exact completion maps valid lease and proof without mutating payment',()=>{
 const x=run({_manualPaidReconcile:claim,_manualPaidOutcome:'EXACT_INVOICE_PAID',_manualPaidProof:proof})[0].json;
 assert.equal(x.completionRpc.p_job_id,claim.jobId);
 assert.equal(x.completionRpc.p_lease_token,claim.leaseToken);
 assert.equal(x.completionRpc.p_result.leaseToken,undefined);
 assert.deepEqual(x.completionRpc.p_result.proof,proof);
 assert.equal(p.operations[1].updates.retryOnFail,false);
});
test('invalid proof/claim fail closed before RPC',()=>{
 for(const bad of [{...proof,paidCents:1},{...proof,currency:'USD'},{...proof,easybillDocumentId:'bad'}])
 assert.throws(()=>run({_manualPaidReconcile:claim,_manualPaidOutcome:'EXACT_INVOICE_PAID',_manualPaidProof:bad}),/COMPLETION_INVALID/);
 assert.throws(()=>run({_manualPaidReconcile:{...claim,leaseToken:''},_manualPaidOutcome:'NOT_MANUAL_PAID'}),/COMPLETION_INVALID/);
 assert.throws(()=>run({_manualPaidReconcile:claim,_manualPaidOutcome:'REVIEW_REQUIRED'}),/ALERT_MISSING/);
});
test('only exact successful durable RPC result confirms completion',()=>{
 const expected=run({_manualPaidReconcile:claim,_manualPaidOutcome:'EXACT_INVOICE_PAID',_manualPaidProof:proof})[0].json;
 const check=x=>new Function('$input','$',verify)({first:()=>({json:x})},()=>({first:()=>({json:expected})}));
 const body={jobId:claim.jobId,status:'DONE',disposition:'RECORDED',outcome:'EXACT_INVOICE_PAID'};
 assert.equal(check({statusCode:200,body})[0].json.manualPaidCompletion,'RECORDED');
 for(const response of [{statusCode:502,body},{statusCode:200,body:{...body,jobId:'wrong'}},{statusCode:200,body:{...body,outcome:'NOT_MANUAL_PAID'}},{statusCode:200,body:{ok:true}},{statusCode:200,body:null}])
 assert.throws(()=>check(response),/COMPLETION_UNCONFIRMED/);
});
