import test from 'node:test';
import assert from 'node:assert/strict';
import {createDhlShippingApi,shipmentBody} from '../src/dhl-shipping-api.js';
import {draft,offer} from './fixtures/dhl-preview.js';
const input={draft,offer,details:{reference:'TEST-1',description:'LED sign'}};
test('validation always sets validateDataOnly; booking and tracking use fixed endpoints and no recipient notifications',async()=>{
 const calls:any[]=[];const api=createDhlShippingApi({environment:'test',username:'u',password:'p',accountNumber:'123456789'},(async(url,options)=>{calls.push({url,options});return Response.json({});}) as typeof fetch);
 await api.validate(input);await api.create(input);await api.tracking('1234567890');
 assert.equal(calls[0].url,'https://express.api.dhl.com/mydhlapi/test/shipments?validateDataOnly=true');assert.equal(calls[1].url,'https://express.api.dhl.com/mydhlapi/test/shipments');
 const body=JSON.parse(calls[1].options.body);assert.deepEqual(body.pickup,{isRequested:false});assert.equal(body.content.description,'LED sign');assert.equal(body.outputImageProperties.encodingFormat,'pdf');assert.equal(body.shipmentNotification,undefined);assert.equal(calls[2].options.method,'GET');
});
test('customs data and pickup timing are mandatory and cannot silently diverge from selected tariff',()=>{
 assert.throws(()=>shipmentBody({...input,draft:{...draft,receiver:{...draft.receiver,countryCode:'CH'}}},'123456789'));
 assert.throws(()=>shipmentBody({...input,pickup:{readyByTime:'08:00',closeTime:'18:00'}},'123456789'));
 const customs={invoiceNumber:'INV-1',invoiceDate:'2026-12-03',exportReason:'Sale',items:[{description:'LED sign',quantity:1,unitPrice:200,hsCode:'940542',originCountry:'CN',netWeightKg:1}]};
 const body=shipmentBody({...input,draft:{...draft,receiver:{...draft.receiver,countryCode:'CH'},customsDeclarable:true,declaredValue:{amount:200,currency:'EUR'}},details:{...input.details,customs}},'123456789');
 assert.equal(body.content.exportDeclarations?.[0]?.incoterm,'DAP');assert.equal(body.content.exportDeclarations?.[0]?.lineItems[0]?.manufacturerCountry,'CN');
});

test('pickup location and instructions reach DHL; explicitly cleared notes stay omitted',()=>{
 const pickup={readyByTime:'10:00',closeTime:'18:00'};
 assert.deepEqual(shipmentBody({...input,pickup},'123456789').pickup,{isRequested:true,closeTime:'18:00',location:'Frontdoor',specialInstructions:[{value:'Bitte mit LKW'}]});
 assert.deepEqual(shipmentBody({...input,pickup:{...pickup,location:'Backdoor',instructions:''}},'123456789').pickup,{isRequested:true,closeTime:'18:00',location:'Backdoor'});
 const custom=shipmentBody({...input,pickup:{...pickup,location:'Reception',instructions:'Bitte klingeln'}},'123456789').pickup;assert.ok('specialInstructions' in custom);assert.deepEqual(custom.specialInstructions,[{value:'Bitte klingeln'}]);
});
