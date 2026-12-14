import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const pagination=JSON.parse(readFileSync(new URL('../workflows/dunning/shopify-pagination.json',import.meta.url)));
const bank=JSON.parse(readFileSync(new URL('../workflows/dunning/bank-sync-schedule.json',import.meta.url)));
const evaluate=(expression,headers)=>new Function('$response','return ('+expression.slice(3,-2).trim()+')')({headers});
for(const key of ['link','Link']) {
 test('follows next page with '+key,()=>{
 const headers={[key]:'<https://galaxybuzzdk.myshopify.com/admin/api/2026-07/orders.json?page_info=next>; rel="next"'};
 assert.equal(evaluate(pagination.parameters.nextURL,headers),'https://galaxybuzzdk.myshopify.com/admin/api/2026-07/orders.json?page_info=next');
 assert.equal(evaluate(pagination.parameters.completeExpression,headers),false);
 });
 test('stops at last page with '+key,()=>{
 const headers={[key]:'<https://galaxybuzzdk.myshopify.com/admin/api/2026-07/orders.json?page_info=previous>; rel="previous"'};
 assert.equal(evaluate(pagination.parameters.nextURL,headers),'');
 assert.equal(evaluate(pagination.parameters.completeExpression,headers),true);
 });
}
test('missing link stops safely',()=>{assert.equal(evaluate(pagination.parameters.nextURL,{}),'');assert.equal(evaluate(pagination.parameters.completeExpression,{}),true);});
test('bank sync interval remains below 45 minute freshness limit every day',()=>{
 assert.deepEqual(bank.rule.interval,[{field:'cronExpression',expression:'0 */30 * * * *'}]);
});
