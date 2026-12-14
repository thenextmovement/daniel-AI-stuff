import {App} from "@modelcontextprotocol/ext-apps";
import type {Preview} from "../dhl-preview.js";
import {mountPreview} from "./dhl-preview-view.js";
const root=document.querySelector<HTMLElement>("#app")!;
const app=new App({name:"NEONTRIP DHL Vorschau",version:"0.1.0"},{availableDisplayModes:["inline","fullscreen"]});
const local=window.parent===window && ["127.0.0.1","localhost"].includes(location.hostname);
async function call(name:string,args:Record<string,unknown>){
 const result=local
  ? await fetch("/pilot/tool",{method:"POST",headers:{"content-type":"application/json","x-dhl-pilot":"1"},body:JSON.stringify({name,arguments:args})}).then(r=>r.json())
  : await app.callServerTool({name,arguments:args});
 if(result.isError)throw new Error(result.content?.find((c:any)=>c.type==="text")?.text??"Aktion fehlgeschlagen.");
 return result._meta?.dhlResult ?? result.structuredContent;
}
const view=mountPreview(root,args=>call("dhl_confirm_preview",args),async args=>{const p=await call("dhl_prepare_preview",args) as Preview;currentKey=p.id+":"+p.version+":"+p.offers.map(o=>o.id).join();return p;},{review:args=>call("dhl_review_booking",args),book:confirmationToken=>call("dhl_book_shipment",{confirmationToken}),track:reference=>call("dhl_track_shipment",{reference}),label:async(reference,index)=>{
 const doc=await call("dhl_get_label",{reference,index});
 const result=await app.downloadFile({contents:[{type:"resource",resource:{uri:"file:///DHL-"+encodeURIComponent(reference)+"-"+(index+1)+".pdf",mimeType:"application/pdf",blob:doc.content}}]});
 if(result.isError)throw Error("Download nicht bestätigt.");
}});
let currentKey="";
function display(value:unknown){
 const p=value as Preview;
 if(p?.mode!=="preview"||!p.draft||!Array.isArray(p.offers))return;
 const key=p.id+":"+p.version+":"+p.offers.map(o=>o.id).join();
 if(key!==currentKey){currentKey=key;view.render(p);}
}
if(local){
 const notice=document.createElement("p");notice.className="local-notice";notice.textContent="Lokaler Pilot im Codex-Browser · direkte MCP-App-Einbettung noch nicht bestätigt";document.body.prepend(notice);
 const poll=()=>fetch("/pilot/current",{headers:{"x-dhl-pilot":"1"}}).then(r=>r.json()).then(display).catch(()=>{});
 void poll();setInterval(poll,1500);
}else{
 const toolbar=document.createElement("div");toolbar.style.cssText="max-width:850px;margin:0 auto 12px";
 const expand=document.createElement("button");expand.textContent="Groß öffnen";expand.type="button";expand.disabled=true;
 const hint=document.createElement("p");hint.className="hint";hint.setAttribute("role","status");toolbar.append(expand,hint);root.before(toolbar);
 const syncDisplay=()=>{const context=app.getHostContext();const full=context?.displayMode==="fullscreen";expand.textContent=full?"Zurück zum Chat":"Groß öffnen";expand.disabled=!context?.availableDisplayModes?.includes(full?"inline":"fullscreen");hint.textContent=expand.disabled?"Dieser Host bietet für diese Maske keine vergrößerte Ansicht an.":"";};
 app.onhostcontextchanged=syncDisplay;
 expand.addEventListener("click",async()=>{const mode=app.getHostContext()?.displayMode==="fullscreen"?"inline":"fullscreen";expand.disabled=true;try{const result=await app.requestDisplayMode({mode});syncDisplay();if(result.mode!==mode)hint.textContent="Der Host hat die Ansicht nicht vergrößert.";}catch{syncDisplay();hint.textContent="Die Ansicht konnte nicht vergrößert werden.";}});
 app.ontoolresult=result=>display(result.structuredContent);
 void app.connect().then(syncDisplay).catch(()=>{root.textContent="Diese Oberfläche konnte sich nicht mit dem MCP-Host verbinden. Bitte die Vorschau im Chat erneut öffnen.";});
}
