import {z} from 'zod';
import type {McpServer} from '@modelcontextprotocol/server';
import {registerAppTool} from '@modelcontextprotocol/ext-apps/server';
import {randomUUID} from 'node:crypto';
import {bookingReviewSchema,type BookingService} from './dhl-booking.js';
import type {Identity} from './types.js';
import type {AuditSink} from './audit.js';
const ref=z.object({reference:z.string().min(1).max(35)}).strict();
export const DHL_BOOKING_TOOLS=['dhl_review_booking','dhl_book_shipment','dhl_get_shipment','dhl_get_label','dhl_track_shipment'];
export function registerDhlBookingTools(server:McpServer,identity:Identity,service:BookingService,audit:AuditSink){
 const tools=[
  {name:'dhl_review_booking',schema:bookingReviewSchema,appOnly:true,description:'Nur Formular: aktuellen Preis und Versanddaten prüfen und einmalige Bestätigung vorbereiten. Keine Buchung.',run:(args:any)=>service.review(identity.clientId,args)},
  {name:'dhl_book_shipment',schema:z.object({confirmationToken:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),appOnly:true,description:'Nur nach menschlichem Klick auf kostenpflichtig buchen im Formular. Bucht die unveränderten bestätigten Daten einmalig. Bei unklarem Ergebnis niemals wiederholen.',run:(args:any)=>service.book(identity.clientId,args.confirmationToken)},
  {name:'dhl_get_shipment',schema:ref,description:'Dauerhaften Status eines eigenen Buchungsversuchs anhand der Auftragsreferenz prüfen. Bei pending/unknown nicht erneut buchen.',run:(args:any)=>service.get(identity.clientId,args.reference)},
  {name:'dhl_get_label',schema:ref.extend({index:z.number().int().min(0).max(99).default(0)}),description:'Bereits erzeugtes DHL PDF-Dokument abrufen. Erzeugt keine neue Sendung.',run:(args:any)=>service.label(identity.clientId,args.reference,args.index)},
  {name:'dhl_track_shipment',schema:ref,description:'Aktuellen DHL-Trackingstatus einer eigenen gebuchten Sendung anhand der Auftragsreferenz abfragen.',run:(args:any)=>service.track(identity.clientId,args.reference)},
 ];
 for(const tool of tools)registerAppTool(server,tool.name,{description:tool.description,inputSchema:tool.schema,annotations:{readOnlyHint:tool.name!=='dhl_book_shipment',destructiveHint:tool.name==='dhl_book_shipment',idempotentHint:true,openWorldHint:true},_meta:{ui:{resourceUri:'ui://neontrip/dhl-preview.html',...(tool.appOnly?{visibility:['app' as const]}:{})}}},async(args:any)=>{
  const start=Date.now();let outcome:'success'|'failure'='success';
  try{const result=await tool.run(args);if(tool.name==='dhl_get_label'){const doc=result as {content:string};return {content:[{type:'resource' as const,resource:{uri:'file:///DHL-'+encodeURIComponent(args.reference)+'-'+(args.index+1)+'.pdf',mimeType:'application/pdf',blob:doc.content}}],_meta:{dhlResult:result}};}return {content:[{type:'text' as const,text:tool.appOnly?'Ergebnis im Versandformular verfügbar.':JSON.stringify(result)}],...(tool.appOnly?{_meta:{dhlResult:result}}:{structuredContent:result as Record<string,unknown>})};}
  catch(error){outcome='failure';return {isError:true,content:[{type:'text' as const,text:error instanceof Error&& !/ENOENT|EEXIST|EACCES|JSON|Unexpected/.test(error.message)?error.message:'Versandstatus nicht verfügbar oder Auftragsreferenz bereits verwendet. Bitte prüfen; nicht erneut buchen.'}]};}
  finally{audit({timestamp:new Date().toISOString(),correlationId:randomUUID(),clientId:identity.clientId,actor:identity.actor,role:identity.role,capability:tool.name,outcome,durationMs:Date.now()-start});}
 });
}
