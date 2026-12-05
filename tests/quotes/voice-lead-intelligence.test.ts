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

function websiteResearch(){
 const url='https://example.com/services?utm_source=openai';
 return {...research,evidence_provenance_valid:false,firmographic_json:{industry:'Augenheilkunde / Arztpraxis',email_domain:'example.com'},evidence_json:[{type:'web_search',url,used_for:'segment_role',evidence_code:'verified_direct_business'}],classifier_json:{
  classifier_version:'segment_classifier_v7_20260821_treatment_shadow',prompt_version:'segment_prompt_v7_20260821_treatment_shadow',treatment_contract:'treatment_focus_v2_20260821_always_on',segment:'NT-9',decision:'classified',confidence:0.86,risk_flags:[],
  db_validation:{contract_match:true,mapping_integrity:true,input_hash_current:true,context_tags_valid:true,evidence_semantics_shape_valid:true},
  domain_facts:{email_domain:'example.com',is_valid_dns_host:true,is_freemail:false,is_shared_provider:false,domain_lookup_allowed:true},
  evidence_provenance:{valid:true,validator_version:'n8n_cx8_validator_v4',research_contract:'segment_research_v2_20260820_domain_filter',research_performed:true,research_response_id:'resp_verified',research_call_id:'ws_verified',research_call_count:1,research_call_status:'completed',classifier_tool_call_count:0,research_query:'site:example.com Unternehmen Leistungen Kundenprojekte Standorte Impressum',validated_positive_evidence_codes:['verified_direct_business'],verified_sources:[{url,source_type:'web_search_call',source_ref:'ws_verified',research_response_ref:'resp_verified',validated_positive_evidence_codes:['verified_direct_business']}]}
 }};
}
test('website-proven industry does not require the separate legacy business declaration',()=>{
 const result=summarizeLeadIntelligence(lead,websiteResearch(),[],[]);
 assert.equal(result.industry,'Arztpraxis');
 assert.deepEqual(result.sources,['https://example.com/services']);
});
test('industry research rejects missing, stale, conflicting and unbound provenance',()=>{
 const changes=[
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.evidence_provenance.valid=false;},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.db_validation.input_hash_current=false;},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.evidence_provenance.verified_sources[0].source_ref='ws_other';},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.evidence_provenance.verified_sources[0].research_response_ref='resp_other';},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.evidence_provenance.verified_sources[0].url='https://other.example/services';},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.evidence_provenance.verified_sources[0].validated_positive_evidence_codes=[];},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.domain_facts.is_freemail=true;},
  (r:ReturnType<typeof websiteResearch>)=>{r.classifier_json.confidence=0.4;},
  (r:ReturnType<typeof websiteResearch>)=>{r.risk_flags=['conflicting_evidence'];},
  (r:ReturnType<typeof websiteResearch>)=>{r.request_id='different-request';},
 ];
 for(const change of changes){const r=websiteResearch();change(r);assert.equal(summarizeLeadIntelligence(lead,r,[],[]).industry,null);}
});
