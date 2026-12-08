import test from "node:test";
import assert from "node:assert/strict";
import {getVoiceDeclineOffer} from "../../src/lib/ops/voice-hot-leads";
const requestId="11111111-1111-4111-8111-111111111111";
const customerId="22222222-2222-4222-8222-222222222222";
test("decline targets the explicitly selected linked offer and rejects foreign or accepted offers",async()=>{
 const original=globalThis.fetch,env={...process.env};
 let status="SENT",count=1,reference=requestId,card:string|null=null,candidateCard:string|null=null;
 const offer={id:"offer_test",offerNumber:"TEST-1",trelloCardId:null,status:"SENT",totalGross:100,currency:"EUR",createdAt:"2026-12-01T10:00:00Z",sentAt:null,viewedAt:null,closed:false};
 try{
  Object.assign(process.env,{SUPABASE_URL:"https://db.invalid",SUPABASE_SERVICE_ROLE_KEY:"test",NEONTRIP_OFFERS_BASE_URL:"https://offers.invalid",NEONTRIP_OFFERS_INTERNAL_API_KEY:"test"});
  globalThis.fetch=async input=>{
   const u=new URL(String(input));
   if(u.hostname==="db.invalid")return Response.json([{id:"11111111-1111-4111-8111-111111111111",request_id:requestId,customer_id:customerId,trello_card_id:candidateCard,offer_ids:["offer_test","offer_other"]}]);
   if(u.pathname.endsWith("/voice-leads"))return Response.json({results:[offer,...(count===2?[{...offer,id:"offer_other"}]:[])],nextCursor:null});
   return Response.json({offer:{offerId:"offer_test",offerNumber:"TEST-1",status,updatedAt:"2026-12-01T10:00:00.000Z",acceptedAt:null,acceptance:null,documentReference:"Anfrage "+reference,trelloCardId:card,offer:{customerCompany:"Test GmbH"}}});
  };
  assert.equal((await getVoiceDeclineOffer(customerId,requestId,"offer_test")).offerId,"offer_test");
  await assert.rejects(()=>getVoiceDeclineOffer(customerId,requestId,"wrong"));
  reference="99999999-9999-4999-8999-999999999999";await assert.rejects(()=>getVoiceDeclineOffer(customerId,requestId,"offer_test"));
  reference="";assert.equal((await getVoiceDeclineOffer(customerId,requestId,"offer_test")).offerId,"offer_test");
  candidateCard="aabbccddeeff001122334455";card=candidateCard;
  assert.equal((await getVoiceDeclineOffer(customerId,requestId,"offer_test")).offerId,"offer_test");
  card="ffeeddccbbaa554433221100";await assert.rejects(()=>getVoiceDeclineOffer(customerId,requestId,"offer_test"));
  reference=requestId;await assert.rejects(()=>getVoiceDeclineOffer(customerId,requestId,"offer_test"));
  card=candidateCard+":special:123";assert.equal((await getVoiceDeclineOffer(customerId,requestId,"offer_test")).offerId,"offer_test");
  card=null;candidateCard=null;
  count=2;assert.equal((await getVoiceDeclineOffer(customerId,requestId,"offer_test")).offerId,"offer_test");
  count=1;status="ACCEPTED";await assert.rejects(()=>getVoiceDeclineOffer(customerId,requestId,"offer_test"));
  status="LOST";await assert.rejects(()=>getVoiceDeclineOffer(customerId,requestId,"offer_test"));
  assert.equal((await getVoiceDeclineOffer(customerId,requestId,"offer_test",true)).status,"LOST");
 }finally{globalThis.fetch=original;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
