import type {DhlRateConfig} from './dhl-rates.js';
import type {ShipmentInput,ShipmentResponse} from './dhl-booking.js';
const EU=new Set('AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '));
export function shipmentBody(input:ShipmentInput,accountNumber:string){
 const {draft:d,offer:o,details:b,pickup}=input;
 if(d.shipper.countryCode!=='DE')throw Error('Dieser Versandzugang unterstützt Absender in Deutschland.');
 const needsCustoms=!EU.has(d.receiver.countryCode);
 if(needsCustoms!==d.customsDeclarable)throw Error('Zollpflicht bitte im Chat korrigieren. Sondergebiete benötigen eine gesonderte Prüfung.');
 if(d.customsDeclarable&&!b.customs)throw Error('Zolldaten fehlen: Rechnung, Warenpositionen, HS-Code, Ursprungsland und Nettogewicht im Chat ergänzen.');
 if(b.customs){
  const total=b.customs.items.reduce((sum,i)=>sum+i.unitPrice*i.quantity,0);
  if(!d.declaredValue||Math.abs(total-d.declaredValue.amount)>0.01)throw Error('Summe der Warenpositionen stimmt nicht mit dem Warenwert überein.');
  if(b.customs.items.reduce((sum,i)=>sum+i.netWeightKg,0)>d.parcels.reduce((sum,p)=>sum+p.weightKg,0))throw Error('Nettogewicht darf Bruttogewicht nicht überschreiten.');
 }
 if(pickup&&pickup.readyByTime!==new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Berlin'}).format(new Date(o.shippingDate)))throw Error('Abholbeginn weicht vom Tarif ab. Bitte Versandzeit im Chat ändern und Tarife neu abfragen.');
 if(!['N','I','O','1','P','U','K','T','Y','W','H','E','D'].includes(o.productCode))throw Error('Dieses Spezialprodukt ist für automatische Buchung nicht freigegeben.');
 const address=(a:DraftAddress)=>({postalAddress:{postalCode:a.postalCode,cityName:a.city,countryCode:a.countryCode,addressLine1:a.addressLines[0],...(a.addressLines[1]?{addressLine2:a.addressLines[1]}:{}),...(a.addressLines[2]?{addressLine3:a.addressLines[2]}:{})},contactInformation:{fullName:a.name,companyName:a.company??a.name,phone:a.phone,...(a.email?{email:a.email}:{})}});
 return {plannedShippingDateAndTime:o.shippingDate.replace(/\.\d+(?=Z|[+-])/,'').replace(/(Z|[+-]\d\d:\d\d)$/,(offset)=>' GMT'+(offset==='Z'?'+00:00':offset)),pickup:pickup?{isRequested:true,closeTime:pickup.closeTime,location:pickup.location??"Frontdoor",...((pickup.instructions??"Bitte mit LKW").trim()?{specialInstructions:[{value:(pickup.instructions??"Bitte mit LKW").trim()}]}:{})}:{isRequested:false},productCode:o.productCode,...(o.localProductCode?{localProductCode:o.localProductCode}:{}),accounts:[{typeCode:'shipper',number:accountNumber}],customerReferences:[{typeCode:'CU',value:b.reference}],customerDetails:{shipperDetails:address(d.shipper),receiverDetails:address(d.receiver)},outputImageProperties:{encodingFormat:'pdf',imageOptions:[{typeCode:'label',templateName:'ECOM26_84_A4_001'},...(d.customsDeclarable?[{typeCode:'invoice',isRequested:true,invoiceType:'commercial',templateName:'COMMERCIAL_INVOICE_P_10'}]:[])]},content:{packages:d.parcels.map(p=>({weight:p.weightKg,dimensions:{length:p.lengthCm,width:p.widthCm,height:p.heightCm}})),isCustomsDeclarable:d.customsDeclarable,description:b.description,unitOfMeasurement:'metric',incoterm:'DAP',...(d.customsDeclarable&&b.customs?{declaredValue:d.declaredValue!.amount,declaredValueCurrency:d.declaredValue!.currency,exportDeclarations:[{incoterm:'DAP',invoice:{number:b.customs.invoiceNumber,date:b.customs.invoiceDate},exportReason:b.customs.exportReason,lineItems:b.customs.items.map((i,n)=>({number:n+1,description:i.description,price:i.unitPrice,quantity:{value:i.quantity,unitOfMeasurement:'PCS'},commodityCodes:[{typeCode:'outbound',value:i.hsCode}],manufacturerCountry:i.originCountry,weight:{netValue:i.netWeightKg}}))}]}:{})}};
}
type DraftAddress=ShipmentInput['draft']['shipper'];
export function createDhlShippingApi(config:DhlRateConfig,fetchImpl:typeof fetch=fetch){
 const base='https://express.api.dhl.com/mydhlapi'+(config.environment==='test'?'/test':'');
 async function request(path:string,body?:unknown):Promise<any>{
  const response=await fetchImpl(base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(25000),headers:{authorization:'Basic '+Buffer.from(config.username+':'+config.password).toString('base64'),'content-type':'application/json',accept:'application/json','x-version':'3.4.1'},...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok)throw Error('DHL-Anfrage abgelehnt (HTTP '+response.status+'). Versanddaten und Zugang prüfen.');
  const reader=response.body?.getReader();if(!reader)throw Error('Leere DHL-Antwort.');
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>20000000){await reader.cancel();throw Error('DHL-Antwort zu groß.');}chunks.push(value);}}finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 return {
  async validate(input:ShipmentInput){const result=await request('/shipments?validateDataOnly=true',shipmentBody(input,config.accountNumber));if(result.shipmentTrackingNumber)throw Error('Unerwartete Sendungsnummer bei reiner Validierung. Manuell prüfen.');},
  async create(input:ShipmentInput):Promise<ShipmentResponse>{return request('/shipments',shipmentBody(input,config.accountNumber));},
  async tracking(awb:string){if(!/^\d{10}$/.test(awb))throw Error('Ungültige Sendungsnummer.');const result=await request('/shipments/'+awb+'/tracking');return {shipments:result.shipments??[],checkedAt:new Date().toISOString()};},
 };
}
