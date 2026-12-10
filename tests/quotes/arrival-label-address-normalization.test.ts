import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { houseNumberFromAddressSupplement, type ShopifyShippingAddressEvidence } from "../../src/lib/ops/arrival-labels/domain";
import { POST as claim } from "../../src/app/api/internal/arrival-labels/browser-purchases/claim/route";

const address: ShopifyShippingAddressEvidence = {name:"Ada Beispiel",company:null,address1:"Musterstraße",address2:"8",zip:"10115",city:"Berlin",provinceCode:null,country:"Germany",countryCodeV2:"DE"};
const JOB="11111111-1111-4111-8111-111111111111", CASE="22222222-2222-4222-8222-222222222222", RUN="33333333-3333-4333-8333-333333333333";
const GID="gid://shopify/Order/1234567890", TOKEN="test-token-"+"a".repeat(40), WORKER="test-address-worker";

test("isolated German house number moves losslessly, including a letter suffix",()=>{
  for(const number of ["8","8a","8 A","12345"]){
    const result=houseNumberFromAddressSupplement({...address,address2:number});
    assert.deepEqual(result,{address1:`Musterstraße ${number}`,address2:""});
    assert.equal(houseNumberFromAddressSupplement({...address,...result}),null,"replay does not change it again");
  }
});
test("existing house numbers and meaningful or ambiguous supplements stay unchanged",()=>{
  for(const supplement of ["Hinterhaus","Wohnung 8","8, Hinterhaus","8/2","8-10","0","123456","8a b",""]){
    assert.equal(houseNumberFromAddressSupplement({...address,address2:supplement}),null);
  }
  for(const street of ["Musterstraße 8","Straße des 17. Juni","Postfach","Packstation","Postfiliale","", "123"]){
    assert.equal(houseNumberFromAddressSupplement({...address,address1:street}),null);
  }
  assert.equal(houseNumberFromAddressSupplement({...address,countryCodeV2:"AT"}),null);
  assert.equal(houseNumberFromAddressSupplement(null),null);
});

type Options={ normal?:boolean; duplicate?:boolean; resumed?:boolean; noJob?:boolean; auditFail?:boolean; rejected?:boolean; timeoutSaved?:boolean; readFail?:boolean; drift?:boolean; cancelled?:boolean; refunded?:boolean; manualNote?:boolean };
async function scenario(options:Options={}){
  const keys=["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","SHOPIFY_SHOP_DOMAIN","SHOPIFY_ADMIN_API_ACCESS_TOKEN","SHOPIFY_ADMIN_API_VERSION","ARRIVAL_LABEL_BROWSER_WORKER_API_TOKEN"];
  const previous=keys.map(k=>process.env[k]), oldFetch=globalThis.fetch;
  Object.assign(process.env,{SUPABASE_URL:"https://db.example.invalid",SUPABASE_SERVICE_ROLE_KEY:"test-only",SHOPIFY_SHOP_DOMAIN:"galaxybuzzdk.myshopify.com",SHOPIFY_ADMIN_API_ACCESS_TOKEN:"test-only",SHOPIFY_ADMIN_API_VERSION:"2026-07",ARRIVAL_LABEL_BROWSER_WORKER_API_TOKEN:TOKEN});
  const calls:string[]=[];let writes=0,reads=0;let persisted={...address,...(options.normal?{address1:"Musterstraße 8",address2:null}:{})};
  const updates:Record<string,unknown>[]=[];
  globalThis.fetch=async (input,init)=>{
    const url=new URL(String(input));const body=init?.body?JSON.parse(String(init.body)):{};
    if(url.pathname.endsWith("rpc/arrival_labels_claim_browser_purchase")){
      calls.push("claim");return Response.json(options.noJob?[]:[{id:JOB,case_id:CASE,shopify_order_id:GID,shopify_order_name:"#NEONT123",status:options.resumed?"dispatching":"claimed",parcel_kind:"main",reuse_existing_dpd_tracking:options.duplicate?"01476816066100":null,lease_owner:WORKER,order_url:"https://admin.shopify.com/store/galaxybuzzdk/apps/dpd-versand-services/fulfillments/create?id=1234567890&shop=galaxybuzzdk.myshopify.com",easydpd_product_label:"B2C",label_format:"Einzeln auf A6",package_weight_grams:500,maximum_purchase_cents:1500,incoming_dhl_tracking_number:"2262381833",incoming_dhl_last_six:"381833"}]);
    }
    if(url.pathname.endsWith("arrival_label_cases")){calls.push("audit-context");return Response.json([{run_id:RUN}]);}
    if(url.pathname.endsWith("arrival_label_events")){
      calls.push("audit");assert.equal(body.case_id,CASE);assert.equal(body.event_type,"shipping_address_house_number_correction");assert.deepEqual(body.payload.before,{address1:"Musterstraße",address2:"8"});
      if(options.auditFail)throw new Error("private audit failure");return new Response(null,{status:204});
    }
    if(url.pathname.endsWith("rpc/arrival_labels_update_browser_purchase")){calls.push("safe-error");updates.push(body);return Response.json([{id:JOB,status:"retryable_error"}]);}
    if(url.pathname.endsWith("graphql.json")){
      assert.equal(init?.cache,"no-store");
      if(body.query.startsWith("mutation")){
        calls.push("mutation");writes++;
        assert.deepEqual(body.variables.input,{id:GID,shippingAddress:{address1:"Musterstraße 8",address2:""}});
        if(!options.rejected)persisted={...persisted,...body.variables.input.shippingAddress};
        if(options.timeoutSaved)throw new Error("private timeout after save");
        return Response.json({data:{orderUpdate:{order:options.rejected?null:{id:GID},userErrors:options.rejected?[{message:"private provider error"}]:[]}}});
      }
      calls.push("read");reads++;
      if(options.readFail)throw new Error("private Shopify error");
      return Response.json({data:{order:{id:GID,name:"#NEONT123",cancelledAt:options.cancelled?"2026-12-01T10:00:00Z":null,displayFulfillmentStatus:"UNFULFILLED",displayFinancialStatus:options.refunded?"REFUNDED":"PAID",note:options.manualNote?"Paket öffnen":null,tags:[],customAttributes:[],shippingLines:{nodes:[]},shippingAddress:{...persisted,...(options.drift&&reads>1?{zip:"99999"}:{})}}}});
    }
    throw new Error(`unexpected ${url.pathname}`);
  };
  try{
    const response=await claim(new NextRequest("https://ops.example.invalid/api/internal/arrival-labels/browser-purchases/claim",{method:"POST",headers:{Authorization:`Bearer ${TOKEN}`,"Content-Type":"application/json","X-Neontrip-Browser-Worker":WORKER},body:JSON.stringify({workerId:WORKER,mode:"live"})}));
    return {response,payload:response.status===204?null:await response.json(),calls,writes,reads,updates};
  }finally{globalThis.fetch=oldFetch;keys.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i];});}
}

test("claim corrects Shopify before returning EasyDPD URL, audits first and verifies readback",async()=>{
  const result=await scenario();assert.equal(result.response.status,200);assert.equal(result.payload.job.id,JOB);
  assert.deepEqual(result.calls,["claim","read","audit-context","audit","mutation","read"]);assert.equal(result.writes,1);assert.deepEqual(result.updates,[]);
});
test("ordinary addresses are read once and never written",async()=>{
  const result=await scenario({normal:true});assert.equal(result.response.status,200);assert.equal(result.writes,0);assert.deepEqual(result.calls,["claim","read"]);
});
test("missing work, reprints and resumed post-dispatch jobs never write addresses",async()=>{
  for(const options of [{noJob:true},{duplicate:true},{resumed:true}]){const r=await scenario(options);assert.equal(r.writes,0);assert.equal(r.reads,0);}
});
test("timeout after saved correction reconciles with a read instead of repeating mutation",async()=>{
  const r=await scenario({timeoutSaved:true});assert.equal(r.response.status,200);assert.equal(r.writes,1);assert.equal(r.reads,2);
});
test("provider errors and mismatching readback never return an order URL",async()=>{
  for(const options of [{rejected:true},{drift:true},{readFail:true},{auditFail:true},{cancelled:true},{refunded:true},{manualNote:true}]){
    const r=await scenario(options);assert.equal(r.response.status,204);assert.equal(r.payload,null);assert.equal(r.updates.length,1);assert.equal(r.updates[0].p_result,"retryable_error");
    assert.doesNotMatch(JSON.stringify(r.updates),/private/);assert.ok(r.writes<=1);
    if(options.auditFail||options.cancelled||options.refunded||options.manualNote)assert.equal(r.writes,0);
  }
});
