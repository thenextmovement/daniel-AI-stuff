import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {AddressInfo} from 'node:net';
import {createGatewayApp} from '../src/server.js';
import type {GatewayConfig} from '../src/config.js';
test('existing shipping identities read Shopify through fixed Ops route; failures alert and unscoped callers are denied',async(t)=>{
 const token='shipping-orders-test';const cfg:GatewayConfig={env:'test',host:'127.0.0.1',port:8787,publicUrl:new URL('http://127.0.0.1:8787/mcp'),allowedHosts:['127.0.0.1'],allowedOrigins:[],identities:[{clientId:'fabienne',actor:'Fabienne',role:'operator',tokenSha256:createHash('sha256').update(token).digest('hex'),scopes:['system:read','shipping:preview'],expiresAt:Math.floor(Date.now()/1000)+3600}],requiredServices:[],requestTimeoutMs:1000,maxResponseBytes:1500000,requestsPerMinute:100,allowDecisionCustomerEmail:false,ops:{baseUrl:new URL('https://ops.example.test'),accessClientId:'test',accessClientSecret:'test'},offers:{baseUrl:new URL('https://offers.example.test'),apiKey:'test'}};
 let fail=false;const calls:{url:string;init:any}[]=[];
 const {app,close}=createGatewayApp({config:cfg,audit:()=>{},fetchImpl:async(url,init)=>{
  calls.push({url:String(url),init});
  if(String(url).includes('/mcp-alerts'))return Response.json({ok:true,failureNotification:{status:'provider_accepted',deliveryConfirmed:false}});
  return fail?Response.json({error:'shopify_read_failed'},{status:503}):Response.json({source:'shopify_live',orders:[{name:'#NEONT4948'}]});
 }});
 const listener=app.listen(0,'127.0.0.1');await new Promise<void>(r=>listener.once('listening',r));
 t.after(async()=>{await close();await new Promise<void>(r=>listener.close(()=>r()));});
 const rpc=async(method:string,params:any)=>{const r=await fetch('http://127.0.0.1:'+(listener.address() as AddressInfo).port+'/mcp',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json,text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const raw=await r.text();return JSON.parse(raw.startsWith('event:')?raw.split('\n').find(l=>l.startsWith('data: '))!.slice(6):raw);};
 const tools=await rpc('tools/list',{});assert.ok(tools.result.tools.some((x:any)=>x.name==='shopify_find_orders'));
 const result=await rpc('tools/call',{name:'shopify_find_orders',arguments:{reference:'#NEONT4948',limit:1}});
 assert.equal(result.result.structuredContent.data.orders[0].name,'#NEONT4948');
 assert.match(calls[0].url,/^https:\/\/ops.example.test\/api\/internal\/shipping-orders\?limit=1&reference=%23NEONT4948$/);assert.equal(calls[0].init.method,'GET');
 fail=true;const failure=await rpc('tools/call',{name:'shopify_find_orders',arguments:{limit:1}});assert.equal(failure.result.isError,true);
 assert.equal(failure.result.structuredContent.failureNotification.status,'provider_accepted');
 assert.equal(calls.filter(c=>c.url.includes('/mcp-alerts')).length,1);
 cfg.identities[0].scopes=['system:read'];const denied=await rpc('tools/call',{name:'shopify_find_orders',arguments:{limit:1}});assert.ok(denied.error||denied.result?.isError);
 const hidden=await rpc('tools/list',{});assert.ok(!hidden.result.tools.some((x:any)=>x.name==='shopify_find_orders'));
});
