import test from "node:test";
import assert from "node:assert/strict";
import {listRecentPhoneCalls} from "../../src/lib/ops/voice-recent-calls";
for(const assigned of [false,true]) test(`free call history preserves explicit customer association: ${assigned}`,async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const customer="11111111-1111-4111-8111-111111111111";
 let directoryReads=0;
 try {
  process.env.SUPABASE_URL="https://db.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic";
  globalThis.fetch=async input=>{
   const url=new URL(String(input));
   if(url.pathname.endsWith("voice_pilot_calls"))return Response.json([{id:"free",stage:"free",customer_id:assigned?customer:null,request_id:null,phone:"+4930123456",created_at:"2026-12-10T10:00:00Z"}]);
   if(url.pathname.endsWith("voice_customer_directory")){directoryReads++;return Response.json([{id:customer,request_id:"22222222-2222-4222-8222-222222222222",name:"Synthetic",phone:"+4930123456"}]);}
   return Response.json([]);
  };
  const calls=await listRecentPhoneCalls();
  assert.equal(calls.length,1);
  if(assigned){assert.equal(calls[0].contact?.customerId,customer);assert.equal(calls[0].contact?.requestId,null);}
  else assert.equal(calls[0].contact,null);
  assert.equal(directoryReads,assigned?1:0);
 } finally {globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});
