import test from 'node:test';
import assert from 'node:assert/strict';
import {findShippingOrders,parseShippingOrderSearch} from '../../src/lib/ops/dhl-shopify-orders';
const env={SHOPIFY_SHOP_DOMAIN:'galaxybuzzdk.myshopify.com',SHOPIFY_ADMIN_API_ACCESS_TOKEN:'test-only',SHOPIFY_ADMIN_API_VERSION:'2026-10'};
test('order lookup accepts only our links, exact order numbers and bounded newest lists',()=>{
 assert.deepEqual(parseShippingOrderSearch({reference:'#NEONT4948'}),{first:5,query:'name:NEONT4948',exactName:'#NEONT4948'});
 assert.equal(parseShippingOrderSearch({reference:'https://admin.shopify.com/store/galaxybuzzdk/orders/8783521382667'}).id,'gid://shopify/Order/8783521382667');
 assert.equal(parseShippingOrderSearch({limit:'5'}).first,5);
 for(const input of [{reference:'https://evil.test/orders/1'},{reference:'name:* OR *'},{limit:'21'},{limit:'0'}])assert.throws(()=>parseShippingOrderSearch(input));
});
test('live Shopify read is bounded and returns shipping data with missing fields instead of inventing them',async()=>{
 const calls:any[]=[];
 const result=await findShippingOrders({},env,async(url,init)=>{calls.push({url,init});return Response.json({data:{orders:{nodes:[{id:'gid://shopify/Order/1',name:'#NEONT1',createdAt:'2026-12-11T10:00:00Z',cancelledAt:null,test:false,displayFulfillmentStatus:'UNFULFILLED',shippingAddress:{name:'Customer',address1:'Street 1',address2:null,zip:'12345',city:'Berlin',countryCodeV2:'DE',phone:null},lineItems:{nodes:[{title:'Sign',quantity:1}],pageInfo:{hasNextPage:false}}}],pageInfo:{hasNextPage:false,endCursor:null}}}});});
 assert.equal(calls.length,1);assert.match(calls[0].url,/^https:\/\/galaxybuzzdk.myshopify.com\/admin\/api\/2026-10\/graphql.json$/);
 assert.equal(calls[0].init.redirect,'error');assert.ok(!JSON.parse(calls[0].init.body).query.includes('mutation'));
 assert.equal(result.orders[0].receiver?.phone,null);assert.ok(result.orders[0].missingFields.includes('phone'));
 assert.equal(result.source,'shopify_live');
});
test('Shopify errors and wrong shop never masquerade as an empty successful list',async()=>{
 await assert.rejects(findShippingOrders({},env,async()=>Response.json({errors:[{message:'secret details'}]})),/shopify_read_failed/);
 await assert.rejects(findShippingOrders({},{...env,SHOPIFY_SHOP_DOMAIN:'other.myshopify.com'},async()=>{throw Error('must not fetch');}),/shopify_not_configured/);
 await assert.rejects(findShippingOrders({},env,async()=>new Response('no',{status:401})),/shopify_read_failed/);
});
test('order name matches exactly and an ID lookup uses the order query',async()=>{
 const order={id:'gid://shopify/Order/1',name:'#NEONT10',createdAt:'2026-12-11T10:00:00Z',cancelledAt:null,test:false,displayFulfillmentStatus:'UNFULFILLED',shippingAddress:null,lineItems:{nodes:[],pageInfo:{hasNextPage:false}}};
 const result=await findShippingOrders({reference:'#NEONT1'},env,async()=>Response.json({data:{orders:{nodes:[order],pageInfo:{hasNextPage:false,endCursor:null}}}}));assert.deepEqual(result.orders,[]);
 let body:any;const exact=await findShippingOrders({reference:'1'},env,async(_url,init)=>{body=JSON.parse(String(init?.body));return Response.json({data:{order}});});
 assert.deepEqual(body.variables,{id:'gid://shopify/Order/1'});assert.match(body.query,/order\(id:\$id\)/);assert.deepEqual(exact.orders[0].missingFields,['shippingAddress']);
});
