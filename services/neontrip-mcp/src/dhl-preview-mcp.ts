import {pickupSchema} from "./dhl-booking.js";
import {registerDhlBookingTools} from "./dhl-booking-mcp.js";
import {readFileSync} from "node:fs";
import {randomUUID,createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {resolve,dirname} from "node:path";
import {z} from "zod";
import {ResourceTemplate,type McpServer} from "@modelcontextprotocol/server";
import {registerAppTool,registerAppResource} from "@modelcontextprotocol/ext-apps/server";
import {draftSchema,type Draft,type PreviewStore,type Offer,type Preview} from "./dhl-preview.js";
import type {Identity} from "./types.js";
import type {AuditSink} from "./audit.js";
export const DHL_UI_URI="ui://neontrip/dhl-preview-"+createHash("sha256").update(readDhlUi()).digest("hex").slice(0,16)+".html";
export type DhlPreviewContext={booking?:import("./dhl-booking.js").BookingService;onPreview?:(preview:Preview)=>void;store:PreviewStore;rates:(draft:Draft)=>Promise<{offers:Offer[];warnings:string[]}>};
const reference=z.object({previewId:z.uuid(),version:z.number().int().positive()}).strict();
const prepare=z.object({draft:draftSchema,previous:reference.optional()}).strict();
const confirmation=reference.extend({offerId:z.string().min(1).max(200),pickup:pickupSchema.optional()}).strict();
export function readDhlUi(){
 const directory=dirname(fileURLToPath(import.meta.url));
 return readFileSync(resolve(directory,directory.endsWith("/dist/src")?"../ui/dhl-preview.html":"../dist/ui/dhl-preview.html"),"utf8");
}
export async function runDhlPreviewTool(context:DhlPreviewContext,owner:string,name:string,args:unknown){
 try{
  let result:unknown;
  if(name==="dhl_prepare_preview"){
   const {draft,previous}=prepare.parse(args);
   const p=context.store.put(owner,draft,previous?{id:previous.previewId,version:previous.version}:undefined);
   let rates:{offers:Offer[];warnings:string[]};
   try{rates=await context.rates(draft);}catch{rates={offers:[],warnings:["DHL-Tarife konnten nicht bestätigt werden. Bitte Zugang und Versanddaten prüfen."]};}
   result=context.store.setOffers(owner,p.id,p.version,rates.offers,rates.warnings);
  }else if(name==="dhl_show_preview"){
   const p=reference.parse(args);result=context.store.get(owner,p.previewId,p.version);
  }else if(name==="dhl_confirm_preview"){
   const p=confirmation.parse(args);result={...context.store.confirm(owner,p.previewId,p.version,p.offerId),pickup:p.pickup??null,pickupStatus:"not_requested"};
  }else throw new Error("Unbekannte Vorschau-Aktion.");
  if (name!=="dhl_confirm_preview") { if(context.booking)(result as Preview).bookingEnabled=true;context.onPreview?.(result as Preview); }
  return {content:[{type:"text" as const,text:JSON.stringify(result)}],structuredContent:result as Record<string,unknown>};
 }catch{
  return {isError:true,content:[{type:"text" as const,text:"Vorschau nicht bestätigt: Daten ungültig, geändert oder abgelaufen. Bitte neu vorbereiten."}]};
 }
}
export function registerDhlPreviewTools(server:McpServer,identity:Identity,context:DhlPreviewContext,audit:AuditSink){
 for(const [name,schema,description] of [
  ["dhl_prepare_preview",prepare,"Standardabsender: NEONTRIP, Bilker Allee 29, 40219 Düsseldorf, DE, +4921154257240. draft.shipper weglassen, außer der Nutzer wünscht ausdrücklich einen anderen Absender. DHL-Vorschau mit vollständigen Adressen, Außenmaßen, Bruttogewicht und 1–3 Versandterminen vorbereiten. Abholort und Hinweis über draft.pickupPreferences ändern; instructions als leeren String setzen, um den Hinweis zu löschen. Fehlende Daten erfragen. Bei Änderungen previous mit ID/Version übergeben. Keine Sendung oder Abholung wird durch dieses Tool gebucht. Die alte DHL-Nummer ist optional. Nur wenn angegeben, draft.relabel.incomingTrackingNumber mit der vollständigen zehnstelligen Nummer und source (trello, user oder photo) ergänzen. Ohne Nummer draft.relabel weglassen; Buchung bleibt möglich und das Label erhält keinen Zusatz. Nicht wegen einer fehlenden alten Nummer nachfragen oder die Buchung blockieren. Das optionale Feld Trello-DHL-Nummer im Formular kann ausgefüllt, geändert oder geleert werden. Nie die neue ausgehende Nummer verwenden oder eine Nummer erfinden. Bei Shopify shopifyOrderId und orderName zuordnen. Shopify über shopify_find_orders lesen, alte DHL-Nummer aus der passenden Trello-Karte, Chat oder lesbarem Foto übernehmen und Zuordnung prüfen. Das neue Label erhält nur ... plus die letzten fünf Ziffern. Für Buchung bookingDetails mit eindeutiger Auftragsreferenz und englischer Inhaltsbeschreibung ergänzen; bei Zollsendungen vollständige Zolldaten. Buchung nur durch menschliche Bestätigung im Formular."],
  ["dhl_show_preview",reference,"Aktuelle DHL-Vorschau als interaktives Formular öffnen. Adresse, Paket, Versandtag, Lieferprognose und Kundentarif prüfen. Buchung nur nach menschlicher Bestätigung im Formular, sofern freigeschaltet."],
  ["dhl_confirm_preview",confirmation,"Gewähltes Angebot ausschließlich testweise bestätigen. Es wird nichts gebucht und kein Label erzeugt."],
 ] as const){
  registerAppTool(server,name,{description,inputSchema:schema,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:name!=="dhl_prepare_preview",openWorldHint:name==="dhl_prepare_preview"},_meta:{ui:{resourceUri:DHL_UI_URI}}},async(args:unknown)=>{
   const start=Date.now();const result=await runDhlPreviewTool(context,identity.clientId,name,args);
   audit({timestamp:new Date().toISOString(),correlationId:randomUUID(),clientId:identity.clientId,actor:identity.actor,role:identity.role,capability:name,outcome:result.isError?"failure":"success",durationMs:Date.now()-start});
   return result;
  });
 }
 if(context.booking)registerDhlBookingTools(server,identity,context.booking,audit,DHL_UI_URI);
 // Tool catalogs are cached by open chats. Keep older versioned UI addresses readable.
 server.registerResource("DHL Versandvorschau (bestehende Chats)",new ResourceTemplate("ui://neontrip/dhl-preview-{hash}.html",{list:undefined}),{mimeType:"text/html;profile=mcp-app"},async(uri,variables)=>{
  if(typeof variables.hash!=="string"||!/^[a-f0-9]{16}$/.test(variables.hash))throw new Error("Invalid DHL UI version");
  return {contents:[{uri:uri.href,mimeType:"text/html;profile=mcp-app",text:readDhlUi(),_meta:{"openai/ui":{availableDisplayModes:["inline","fullscreen"],preferredDisplayMode:"inline"},ui:{csp:{connectDomains:[],resourceDomains:[]}}}}]};
 });
 for(const uri of [DHL_UI_URI,"ui://neontrip/dhl-preview.html"])registerAppResource(server,uri===DHL_UI_URI?"DHL Versandvorschau":"DHL Versandvorschau (Kompatibilität)",uri,{},async()=>({contents:[{uri,mimeType:"text/html;profile=mcp-app",text:readDhlUi(),_meta:{"openai/ui":{availableDisplayModes:["inline","fullscreen"],preferredDisplayMode:"inline"},ui:{csp:{connectDomains:[],resourceDomains:[]}}}}]}));
}
