import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeLeadIntelligence,type Research} from '../../src/lib/ops/voice-lead-intelligence';
const lead={id:'request',customerId:'customer',requestCreatedAt:'2026-12-04T10:00:00Z',email:'person@example.com'};
const research:Research={request_id:'request',status:'shadow',reasoning_short:'Website describes exhibition construction.',firmographic_json:{industry:'Messebauer',email_domain:'example.com'},evidence_json:[{type:'web_search',url:'https://example.com/services?utm_source=openai'}],evidence_provenance_valid:true,risk_flags:[]};
test('only attributable validated domain evidence becomes an industry label',()=>{
 assert.equal(summarizeLeadIntelligence(lead,research,[],[]).industry,'Messebauer');
 assert.deepEqual(summarizeLeadIntelligence(lead,research,[],[]).sources,['https://example.com/services']);
 for(const changed of [{evidence_provenance_valid:false},{status:'needs_review'},{risk_flags:['conflicting_evidence']},{firmographic_json:{industry:'Messebauer',email_domain:'other.com'}},{evidence_json:[{type:'web_search',url:'javascript:alert(1)'}]}]) assert.equal(summarizeLeadIntelligence(lead,{...research,...changed},[],[]).industry,null);
});
test('repeat buyer requires a distinct real noncancelled earlier order for the same customer',()=>{
 const order={shopify_order_id:'1',customer_id:'customer',created_at:'2026-11-01T10:00:00Z',is_test:false,cancelled_at:null,current_total_price:100};
 const result=summarizeLeadIntelligence(lead,undefined,[],[order,order,{...order,shopify_order_id:'2',is_test:true},{...order,shopify_order_id:'3',cancelled_at:'2026-11-02'},{...order,shopify_order_id:'4',customer_id:'other'},{...order,shopify_order_id:'5',created_at:'2026-12-05'},{...order,shopify_order_id:'6',current_total_price:0}]);
 assert.equal(result.previousOrders,1);
});
test('prior inquiry is not a purchase and excludes current, future, duplicates and tests',()=>{
 const old={id:'old',customer_id:'customer',created_at:'2026-11-01',status:'new'};
 const result=summarizeLeadIntelligence(lead,undefined,[old,old,{...old,id:'request'},{...old,id:'test',status:'internal_test'},{...old,id:'future',created_at:'2026-12-05'},{...old,id:'other',customer_id:'other'}],[]);
 assert.equal(result.previousRequests,1);assert.equal(result.previousOrders,0);
});
