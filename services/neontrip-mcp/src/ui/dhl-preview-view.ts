import type {Draft,Preview,Offer} from "../dhl-preview.js";
export type Confirmation={previewId:string;version:number;offerId:string;pickup?:{readyByTime:string;closeTime:string;location?:string;instructions?:string}};
export type BookingActions={review:(args:Record<string,unknown>)=>Promise<any>;book:(token:string)=>Promise<any>;label:(reference:string,index:number)=>Promise<void>;track:(reference:string)=>Promise<any>};
export function mountPreview(root:HTMLElement,confirm:(args:Confirmation)=>Promise<unknown>,update?:(args:{draft:Draft;previous?:{previewId:string;version:number}})=>Promise<Preview>,booking?:BookingActions){
 const doc=root.ownerDocument;let preview:Preview|undefined;let selected="";let busy=false;let editing=false;let disposed=false;let expiredTimer:ReturnType<typeof setTimeout>|undefined;
 const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string,cls?:string)=>{
  const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
 };
 const status=el("p","","status");status.setAttribute("role","status");
 const button=el("button","Auswahl testweise bestätigen – keine Buchung","confirm-preview");button.type="button";button.disabled=true;
 const pickupEnabled=el("input");pickupEnabled.type="checkbox";pickupEnabled.checked=true;
 const ready=el("select"),close=el("select");ready.setAttribute("aria-label","Abholzeit von");close.setAttribute("aria-label","Abholzeit bis");
 const pickupLocation=el("select");pickupLocation.setAttribute("aria-label","Abholort");
 for(const value of ["Frontdoor","Backdoor","Reception"]){const option=el("option",value);option.value=value;pickupLocation.append(option);}
 const pickupInstructions=el("input");pickupInstructions.type="text";pickupInstructions.maxLength=75;pickupInstructions.setAttribute("aria-label","Abholhinweis");
 const pickupPreferences=()=>({location:pickupLocation.value as "Frontdoor"|"Backdoor"|"Reception",instructions:pickupInstructions.value});
 const pickupDate=el("select");pickupDate.setAttribute("aria-label","Abholdatum");
 const deadline=el("input");deadline.type="date";deadline.setAttribute("aria-label","Zustellung am");let ratesDirty=false;
 const dateButton=el("button","Zustelldatum ändern","delivery-date-button");dateButton.type="button";dateButton.setAttribute("aria-expanded","false");
 const calendar=el("div",undefined,"delivery-calendar");calendar.hidden=true;calendar.setAttribute("role","group");calendar.setAttribute("aria-label","Zustellung am wählen");deadline.hidden=true;
 let calendarMonth="";
 function drawCalendar(){
  calendar.replaceChildren();const month=new Date(calendarMonth+"-01T12:00:00Z");
  const heading=el("div",undefined,"calendar-heading");const previous=el("button","‹");const next=el("button","›");
  previous.type=next.type="button";previous.setAttribute("aria-label","Vorheriger Monat");next.setAttribute("aria-label","Nächster Monat");
  const shift=(amount:number)=>{const target=new Date(calendarMonth+"-01T12:00:00Z");target.setUTCMonth(target.getUTCMonth()+amount);calendarMonth=target.toISOString().slice(0,7);drawCalendar();};
  previous.addEventListener("click",()=>shift(-1));next.addEventListener("click",()=>shift(1));
  heading.append(previous,el("strong",new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric",timeZone:"UTC"}).format(month)),next);
  calendar.append(el("p","Zustellung am","hint"),heading);
  const days=el("div",undefined,"calendar-days");for(const name of ["Mo","Di","Mi","Do","Fr","Sa","So"])days.append(el("small",name));
  for(let i=0;i<(month.getUTCDay()+6)%7;i++)days.append(el("span"));
  const choose=(value:string)=>{deadline.value=value;deadline.dispatchEvent(new doc.defaultView!.Event("change"));};
  while(month.toISOString().startsWith(calendarMonth)){
   const value=month.toISOString().slice(0,10);const day=el("button",String(month.getUTCDate()));day.type="button";day.dataset.date=value;day.setAttribute("aria-label",value);day.setAttribute("aria-pressed",String(value===deadline.value));day.disabled=value<deadline.min;
   day.addEventListener("click",()=>choose(value));days.append(day);month.setUTCDate(month.getUTCDate()+1);
  }
  const clear=el("button","Alle Zustelltage");clear.type="button";clear.addEventListener("click",()=>choose(""));
  calendar.append(days,clear);
 }
 dateButton.addEventListener("click",()=>{
  calendar.hidden=!calendar.hidden;dateButton.setAttribute("aria-expanded",String(!calendar.hidden));
  if(!calendar.hidden){calendarMonth=(deadline.value||deadline.min).slice(0,7);drawCalendar();calendar.querySelector<HTMLButtonElement>('.calendar-days button:not(:disabled)')?.focus();}
 });
 calendar.addEventListener("keydown",event=>{if(event.key==="Escape"){calendar.hidden=true;dateButton.setAttribute("aria-expanded","false");dateButton.focus();}});
 const refresh=el("button","Tarife für diesen Termin laden","refresh-rates");refresh.type="button";
 const berlin=(value:Date)=>{
  const parts=new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Europe/Berlin"}).formatToParts(value);
  const get=(type:string)=>parts.find(p=>p.type===type)!.value;
  return {date:get("year")+"-"+get("month")+"-"+get("day"),time:get("hour")+":"+get("minute")};
 };
 function syncPickupDates(){
  const previous=pickupDate.value;const today=berlin(new Date()).date;
  const day=new Date(today+"T12:00:00Z");pickupDate.replaceChildren();
  for(let i=0;i<14;i++){
   const value=day.toISOString().slice(0,10);
   const label=new Intl.DateTimeFormat("de-DE",{weekday:"short",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"UTC"}).format(day);
   const option=el("option",label);option.value=value;pickupDate.append(option);day.setUTCDate(day.getUTCDate()+1);
  }
  pickupDate.value=Array.from(pickupDate.options).some(o=>o.value===previous)?previous:today;
 }
 const shippingTime=(date=pickupDate.value)=>{
  if(!pickupDate.value||!ready.value)return "";
  const offset=new Intl.DateTimeFormat("en",{timeZone:"Europe/Berlin",timeZoneName:"longOffset"}).formatToParts(new Date(date+"T12:00:00Z")).find(p=>p.type==="timeZoneName")!.value.replace("GMT","");
  return date+"T"+ready.value+":00"+offset;
 };
 const cutoffPassed=(cutoff?:string)=>Boolean(cutoff&&berlin(new Date()).date+"T"+berlin(new Date()).time+":00">=cutoff);
 const windows=()=>preview?.offers.filter(o=>berlin(new Date(o.shippingDate)).date===pickupDate.value).map(o=>o.pickupWindow).filter(w=>w?.available&&!cutoffPassed(w.cutoff))??[];
 function syncTimes(){
  const now=berlin(new Date());const bounds=windows();
  const values=new Set<string>();for(let h=0;h<24;h++)for(const m of ["00","30"])values.add(String(h).padStart(2,"0")+":"+m);
  for(const w of bounds){values.add(w!.earliest);values.add(w!.latest);}
  for(const select of [ready,close]){
   const previous=select.value;
   const allowed=[...values].sort().filter(t=>(pickupDate.value>now.date||pickupDate.value===now.date&&t>now.time)&&(!pickupEnabled.checked||bounds.some(w=>t>=w!.earliest&&(select===ready?t<w!.latest:t<=w!.latest))));
   select.replaceChildren();for(const t of allowed){const option=el("option",t);option.value=t;select.append(option);}
   select.value=allowed.includes(previous)?previous:select===ready?(allowed[0]??""):(allowed.at(-1)??"");
  }
 }
 const dayClosed=()=>Boolean(pickupEnabled.checked&&preview?.offers.some(o=>berlin(new Date(o.shippingDate)).date===pickupDate.value&&o.pickupWindow)&&!windows().length);
 const pickupAllowed=()=>!pickupEnabled.checked||windows().some(w=>ready.value>=w!.earliest&&ready.value<close.value&&close.value<=w!.latest);
 const matches=(value:string)=>Date.parse(value)===Date.parse(shippingTime());
 const validSchedule=()=>Boolean(pickupDate.value&&pickupDate.value>=berlin(new Date()).date&&Date.parse(shippingTime())>Date.now()&&pickupAllowed());
 const scheduleError=()=>pickupEnabled.checked&&!windows().length?(dayClosed()?"DHL meldet für diesen Tag kein verfügbares Abholfenster mehr. Bitte einen anderen Abholtag wählen.":"Für diesen Tag liegen keine bestätigten Abholzeiten vor. Bitte Tarife laden oder einen anderen Abholtag wählen."):pickupEnabled.checked&&ready.value>=close.value?"Die Abholzeit bis muss nach der Abholzeit von liegen. Bitte die Endzeit später wählen oder die Startzeit vorziehen.":"Die Abholzeit liegt in der Vergangenheit oder ist unvollständig. Bitte einen zukünftigen Termin wählen.";
 const offerPickupAllowed=(o:Offer)=>!pickupEnabled.checked||Boolean(o.pickupWindow?.available&&!cutoffPassed(o.pickupWindow.cutoff)&&ready.value>=o.pickupWindow.earliest&&close.value<=o.pickupWindow.latest);
 const eligible=(o:Offer)=>!ratesDirty&&(deadline.value?Boolean(o.deliveryDate&&o.deliveryDate.slice(0,10)===deadline.value&&berlin(new Date(o.shippingDate)).time===ready.value&&Date.parse(o.shippingDate)>Date.now()):matches(o.shippingDate));
 const pickupHint=el("p","Wunschfenster am Absenderort · noch nicht von DHL geprüft.","hint");
 const updateButton=()=>{button.disabled=busy||editing||!selected||!preview||Date.now()>=preview.expiresAt||!validSchedule()||!preview.offers.some(o=>o.id===selected&&matches(o.shippingDate)&&eligible(o)&&offerPickupAllowed(o));};
 const updatePickup=()=>{
  dateButton.disabled=deadline.disabled=ready.disabled=pickupDate.disabled=pickupEnabled.disabled=busy||editing;
  pickupLocation.disabled=pickupInstructions.disabled=close.disabled=busy||editing||!pickupEnabled.checked;
  for(const option of Array.from(close.options))option.disabled=pickupEnabled.checked&&!windows().some(w=>ready.value>=w!.earliest&&option.value>ready.value&&option.value<=w!.latest);
  for(const option of Array.from(ready.options))option.disabled=pickupEnabled.checked&&!windows().some(w=>option.value>=w!.earliest&&option.value<close.value&&close.value<=w!.latest);
  for(const select of [ready,close])if(!select.value){
   const placeholder=el("option",busy&&ratesDirty?"Wird geladen …":"Keine bestätigten Zeiten");placeholder.value="";placeholder.disabled=true;
   select.replaceChildren(placeholder);select.selectedIndex=0;select.disabled=true;
  }
  refresh.disabled=busy||editing||!update||pickupDate.value<berlin(new Date()).date||dayClosed();
  refresh.textContent=busy?"Tarife werden geladen …":"Tarife für diesen Termin laden";
  const numberField=root.querySelector<HTMLInputElement>('[aria-label="Trello-DHL-Nummer"]');if(numberField)numberField.disabled=busy||!update||(editing&&root.querySelector<HTMLButtonElement>(".relabel-reference button[type=button]")?.hidden===true);
  root.querySelectorAll<HTMLInputElement>('input[name="offer"]').forEach(r=>{r.disabled=busy||editing||!validSchedule()||!preview?.offers.some(o=>o.id===r.value&&eligible(o)&&offerPickupAllowed(o));});
  pickupHint.textContent=busy&&ratesDirty?"Abholzeiten und Tarife für den gewählten Tag werden bei DHL geladen …":!validSchedule()?scheduleError():pickupEnabled.checked?"Wunschfenster am Absenderort. Verfügbarkeit der Abholung wird vor der Buchung von DHL geprüft.":"Keine zusätzliche Abholung vorgesehen – etwa wenn der Fahrer ohnehin kommt.";
  updateButton();
 };
 for(const field of [ready,close])field.addEventListener("focus",()=>{const before=ready.value;syncTimes();if(before!==ready.value){ratesDirty=true;selected="";}updatePickup();});
 const clearSelection=()=>{selected="";root.querySelectorAll<HTMLInputElement>('input[name="offer"]').forEach(r=>{r.checked=false;r.disabled=true;});updatePickup();};
 for(const field of [pickupDate,ready])field.addEventListener("change",()=>{if(field===pickupDate){syncTimes();clearSelection();}if(field===ready&&preview?.offers.some(o=>matches(o.shippingDate))&&!ratesDirty){updatePickup();return;}ratesDirty=true;updatePickup();queueMicrotask(()=>{if(!disposed&&ratesDirty)void refreshRates();});});
 deadline.addEventListener("change",()=>{if(preview)render(preview,true);ratesDirty=true;clearSelection();status.textContent="Zustelldatum geändert. Angebote werden aktualisiert …";void refreshRates();});
 for(const field of [close,pickupEnabled])field.addEventListener("change",()=>{if(field===pickupEnabled)syncTimes();updatePickup();status.textContent=validSchedule()?"":scheduleError();if(ratesDirty)queueMicrotask(()=>{if(!disposed&&ratesDirty)void refreshRates();});});
 async function refreshRates(){
  if(busy||editing||!preview||!update)return;
  if(pickupDate.value<berlin(new Date()).date){status.textContent=scheduleError();return;}
  // When a day has no capabilities yet, probe rates once; never present this probe as a selectable pickup time.
  const probe=pickupEnabled.checked&&!windows().length;
  if(!probe&&!validSchedule()){status.textContent=scheduleError();return;}
  const current=preview;const draft:Draft=JSON.parse(JSON.stringify(current.draft));draft.pickupPreferences=pickupPreferences();draft.shippingDates=[shippingTime()];
  if(probe&&!ready.value){
   const now=berlin(new Date(Date.now()+30*60000));const t=pickupDate.value===now.date?now.time:"10:00";
   const offset=new Intl.DateTimeFormat("en",{timeZone:"Europe/Berlin",timeZoneName:"longOffset"}).formatToParts(new Date(pickupDate.value+"T12:00:00Z")).find(p=>p.type==="timeZoneName")!.value.replace("GMT","");
   draft.shippingDates=[pickupDate.value+"T"+t+":00"+offset];
  }
  if(deadline.value&&!probe){
   if(deadline.value<pickupDate.value){status.textContent="Das Zustelldatum liegt vor der Abholung. Bitte Datum ändern.";return;}
   const date=new Date(deadline.value+"T12:00:00Z");
   for(let checked=0;checked<2;){
    date.setUTCDate(date.getUTCDate()-1);
    checked++;
    const candidate=shippingTime(date.toISOString().slice(0,10));
    if(Date.parse(candidate)>=Date.parse(shippingTime())&&Date.parse(candidate)<=Date.now()+10*86400000)draft.shippingDates.push(candidate);
   }
   draft.shippingDates=[...new Set(draft.shippingDates)].sort();
  }
  const priorSelection=current.offers.find(o=>o.id===selected);
  busy=true;ratesDirty=true;updatePickup();status.textContent="DHL-Tarife für den gewählten Termin werden geladen …";
  try{
   const next=await update({draft,...(Date.now()<current.expiresAt?{previous:{previewId:current.id,version:current.version}}:{})});
   if(disposed||preview!==current)return;
   if(next?.mode!=="preview"||!next.draft||!Array.isArray(next.offers))throw Error("Keine aktualisierte Vorschau erhalten.");
   render(next,true,priorSelection);
   if(validSchedule()&&!next.offers.some(o=>matches(o.shippingDate))&&next.offers.length){ratesDirty=true;void refreshRates();return;}
   status.textContent=next.offers.some(eligible)?(selected?"Tarife aktualisiert. Versandangebot unverändert und weiterhin ausgewählt.":"Tarife aktualisiert. Bitte ein Versandangebot auswählen."):"Abfrage abgeschlossen. "+(next.warnings.join(" ")||"Für diesen Termin kein passendes DHL-Angebot. Bitte eine andere Abholzeit oder einen anderen Tag wählen.");
  }catch(e){if(!disposed&&preview===current){busy=false;updatePickup();status.textContent=e instanceof Error?e.message:"Tarife konnten nicht geladen werden. Bitte erneut versuchen.";}}
 }
 refresh.addEventListener("click",()=>void refreshRates());
 const dateText=(value?:string)=>value?new Intl.DateTimeFormat("de-DE",{weekday:"short",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Berlin"}).format(new Date(value)):"Keine Lieferprognose";
 const deliveryParts=(value?:string)=>{
  if(!value)return {day:"Termin offen",time:"Keine Prognose"};
  const local=!/(Z|[+-]\d{2}:\d{2})$/.test(value);const date=new Date(local?value+"Z":value);
  const zone=local?"UTC":"Europe/Berlin";
  const day=new Intl.DateTimeFormat("de-DE",{weekday:"long",day:"2-digit",month:"2-digit",timeZone:zone}).format(date);
  const time=new Intl.DateTimeFormat("de-DE",{hour:"2-digit",minute:"2-digit",timeZone:zone}).format(date);
  return {day,time:time==="23:59"?"Tagesende":"bis "+time+" Uhr"};
 };
 function addEditor(section:HTMLElement,kind:"receiver"|"shipper"|"parcels",p:Preview){
  if(!update)return;
  const edit=el("button","✎","edit-button");edit.type="button";edit.setAttribute("aria-label",kind==="receiver"?"Lieferadresse bearbeiten":kind==="shipper"?"Absender bearbeiten":"Paketdaten bearbeiten");edit.title=edit.getAttribute("aria-label")!;
  section.querySelector("h2")!.append(edit);
  edit.addEventListener("click",()=>{
   if(editing||busy)return;editing=true;selected="";updatePickup();
   root.querySelectorAll<HTMLInputElement>('input[name="offer"]').forEach(r=>{r.checked=false;r.disabled=true;});
   const form=el("form",undefined,"edit-form");const fields=new Map<string,HTMLInputElement>();
   const field=(key:string,label:string,value:string,type="text",required=true)=>{
    const wrapper=el("label",label);const input=el("input");input.name=key;input.type=type;input.value=value;input.required=required;
    if(type==="number"){input.min="0.01";input.max="3000";input.step="any";}else input.maxLength=150;
    wrapper.append(input);form.append(wrapper);fields.set(key,input);return input;
   };
   if(kind!=="parcels"){
    const a=p.draft[kind];field("name","Name",a.name);field("company","Firma",a.company??"","text",false);
    a.addressLines.concat(Array(Math.max(0,3-a.addressLines.length)).fill("")).forEach((line,i)=>field("line"+i,i===0?"Straße und Hausnummer":"Adresszusatz "+i,line,"text",i===0));
    field("postalCode","PLZ",a.postalCode);field("city","Ort",a.city);
    field("countryCode","Land (Länderwechsel bitte im Chat)",a.countryCode).readOnly=true;
    field("phone","Telefon",a.phone);field("email","E-Mail",a.email??"","email",false);
   }else p.draft.parcels.forEach((parcel,i)=>{form.append(el("h3","Paket "+(i+1)));for(const [key,label] of [["lengthCm","Länge (cm)"],["widthCm","Breite (cm)"],["heightCm","Höhe (cm)"],["weightKg","Gewicht (kg)"]] as const)field(i+"-"+key,label,String(parcel[key]),"number");});
   const actions=el("div",undefined,"edit-actions");const save=el("button","Übernehmen & Preise aktualisieren");save.type="submit";const cancel=el("button","Abbrechen");cancel.type="button";
   const error=el("p","","hint");error.setAttribute("role","alert");actions.append(save,cancel);form.append(actions,error);section.append(form);edit.disabled=true;
   cancel.addEventListener("click",()=>render(p));
   form.addEventListener("submit",async event=>{
    event.preventDefault();if(busy||!form.reportValidity())return;
    const draft:Draft=JSON.parse(JSON.stringify(p.draft));draft.pickupPreferences=pickupPreferences();const value=(key:string)=>fields.get(key)!.value.trim();
    if(kind!=="parcels"){
     const a=draft[kind];a.name=value("name");a.company=value("company")||undefined;a.addressLines=[0,1,2].map(i=>value("line"+i)).filter(Boolean);a.postalCode=value("postalCode");a.city=value("city");a.phone=value("phone");a.email=value("email")||undefined;
    }else draft.parcels.forEach((parcel,i)=>{for(const key of ["lengthCm","widthCm","heightCm","weightKg"] as const)parcel[key]=Number(value(i+"-"+key));});
    busy=true;save.disabled=true;cancel.disabled=true;updateButton();error.textContent="DHL-Tarife werden neu abgefragt …";
    try{
     const next=await update({draft,...(Date.now()<p.expiresAt?{previous:{previewId:p.id,version:p.version}}:{})});
     if(preview!==p)return;
     if(next?.mode!=="preview"||!next.draft||!Array.isArray(next.offers))throw Error("Keine aktualisierte Vorschau erhalten.");
     render(next,true);
    }catch(e){if(preview===p){busy=false;save.disabled=false;cancel.disabled=false;error.textContent=e instanceof Error?e.message:"Aktualisierung fehlgeschlagen. Bitte erneut versuchen.";updateButton();}}
   });
   fields.values().next().value?.focus();
  });
 }
 function render(p:Preview,preserveSchedule=false,priorSelection?:Offer){
  if(expiredTimer)clearTimeout(expiredTimer);
  const initial=!preserveSchedule&&(!preview||preview.id!==p.id);
  if(initial||JSON.stringify(p.draft.pickupPreferences)!==JSON.stringify(preview?.draft.pickupPreferences)){pickupLocation.value=p.draft.pickupPreferences?.location??"Frontdoor";pickupInstructions.value=p.draft.pickupPreferences?.instructions??"Bitte mit LKW";}
  syncPickupDates();
  if(initial){
   const now=berlin(new Date());pickupEnabled.checked=true;pickupDate.value=now.date;
   const next=p.offers.filter(o=>{
    const day=berlin(new Date(o.shippingDate)).date,w=o.pickupWindow;
    return w?.available&&!cutoffPassed(w.cutoff)&&(day>now.date||day===now.date&&w.latest>now.time);
   }).sort((a,b)=>a.shippingDate.localeCompare(b.shippingDate))[0];
   if(next)pickupDate.value=berlin(new Date(next.shippingDate)).date;
   preview=p;ready.value="";close.value="";syncTimes();

  }
  deadline.min=berlin(new Date()).date;ratesDirty=false;
  preview=p;syncTimes();selected="";busy=false;editing=false;updatePickup();status.textContent="";root.replaceChildren();
  if(priorSelection)selected=p.offers.find(o=>eligible(o)&&offerPickupAllowed(o)&&o.productCode===priorSelection.productCode&&o.localProductCode===priorSelection.localProductCode&&o.amount===priorSelection.amount&&o.currency===priorSelection.currency&&o.environment===priorSelection.environment&&o.deliveryDate===priorSelection.deliveryDate&&o.taxNote===priorSelection.taxNote)?.id??"";
  const header=el("header");header.append(el("span","NEONTRIP / VERSAND","eyebrow"),el("h1","DHL Express"),el("p","Liefertermin und Preis auswählen","subtitle"));root.append(header);
  root.append(el("p",p.bookingEnabled?"Buchung erst nach Prüfung und ausdrücklicher Bestätigung.":"TESTMODUS · Es wird nichts gebucht.","banner"));
  button.textContent=p.bookingEnabled?"Versanddaten & Preis prüfen":"Auswahl testweise bestätigen – keine Buchung";
  const grid=el("div",undefined,"addresses");
  for(const [label,a] of [["Lieferadresse",p.draft.receiver],["Absender",p.draft.shipper]] as const){
   const card=el("section",undefined,"card");card.append(el("h2",label));
   card.append(el("strong",a.name));if(a.company)card.append(el("div",a.company));
   for(const line of a.addressLines)card.append(el("div",line));
   card.append(el("div",a.postalCode+" "+a.city),el("div",a.countryCode),el("p",[a.phone,a.email].filter(Boolean).join(" · "),"contact"));grid.append(card);addEditor(card,label==="Lieferadresse"?"receiver":"shipper",p);
  }
  root.append(grid);
  const relabelCard=el("section",undefined,"card relabel-reference");
  if(p.draft.relabel?.orderName)relabelCard.append(el("p",p.draft.relabel.orderName,"hint"));
  const relabelForm=el("form",undefined,"edit-form");
  const relabelLabel=el("label","Trello-DHL-Nummer für Said (optional)");
  const relabelInput=el("input");relabelInput.type="text";relabelInput.inputMode="numeric";relabelInput.maxLength=10;relabelInput.pattern="[0-9]{10}";relabelInput.setAttribute("aria-label","Trello-DHL-Nummer");relabelInput.value=p.draft.relabel?.incomingTrackingNumber??"";relabelInput.placeholder="Alte DHL-Nummer · 10 Ziffern";
  const relabelHint=el("p",p.draft.relabel?"Aufdruck: ..."+p.draft.relabel.incomingTrackingNumber.slice(-5):"Leer lassen: normales Versandlabel ohne zusätzlichen Aufdruck.","hint");
  const relabelSave=el("button","Übernehmen");relabelSave.type="submit";relabelSave.disabled=true;
  const relabelCancel=el("button","Abbrechen");relabelCancel.type="button";relabelCancel.hidden=true;
  relabelInput.disabled=!update;relabelLabel.append(relabelInput);relabelForm.append(relabelLabel,relabelSave,relabelCancel,relabelHint);relabelCard.append(relabelForm);
  relabelInput.addEventListener("input",()=>{
   if(busy||editing&&relabelCancel.hidden)return;
   editing=true;relabelCancel.hidden=false;clearSelection();relabelSave.disabled=!relabelInput.checkValidity();
   relabelHint.textContent=relabelInput.value?(relabelInput.checkValidity()?"Aufdruck: ..."+relabelInput.value.slice(-5):"Bitte die vollständige alte DHL-Nummer mit 10 Ziffern eingeben."):"Ohne Nummer: normales Versandlabel ohne zusätzlichen Aufdruck.";
  });
  relabelCancel.addEventListener("click",()=>render(p,true));
  relabelForm.addEventListener("submit",async event=>{
   event.preventDefault();if(!update||busy||relabelSave.disabled||!relabelForm.reportValidity())return;
   const draft:Draft=JSON.parse(JSON.stringify(p.draft));draft.pickupPreferences=pickupPreferences();
   if(relabelInput.value)draft.relabel={...draft.relabel,incomingTrackingNumber:relabelInput.value,source:"user"};else delete draft.relabel;
   busy=true;relabelInput.disabled=relabelSave.disabled=relabelCancel.disabled=true;updatePickup();relabelHint.textContent="Änderung wird übernommen …";
   try{
    const next=await update({draft,...(Date.now()<p.expiresAt?{previous:{previewId:p.id,version:p.version}}:{})});
    if(disposed||preview!==p)return;
    if(next?.mode!=="preview"||!next.draft||!Array.isArray(next.offers))throw Error("Keine aktualisierte Vorschau erhalten.");
    render(next,true);
   }catch(e){if(!disposed&&preview===p){busy=false;relabelInput.disabled=relabelSave.disabled=relabelCancel.disabled=false;relabelHint.textContent=e instanceof Error?e.message:"Änderung nicht gespeichert. Bitte erneut versuchen.";updatePickup();}}
  });

  const parcels=el("section",undefined,"card");parcels.append(el("h2","Paketdaten · "+p.draft.parcels.length+" Paket"+(p.draft.parcels.length>1?"e":"")));
  p.draft.parcels.forEach((parcel,i)=>parcels.append(el("div","Paket "+(i+1)+": "+parcel.lengthCm+" × "+parcel.widthCm+" × "+parcel.heightCm+" cm · "+parcel.weightKg+" kg","parcel")));
  parcels.append(el("p","Außenmaße und Bruttogewicht bitte prüfen. Änderungen einfach im Chat nennen.","hint"));
  if(p.draft.customsDeclarable)parcels.append(el("p","Zollsendung · Warenwert "+p.draft.declaredValue?.amount+" "+p.draft.declaredValue?.currency+" · Einfuhrabgaben zahlt der Empfänger.","hint"));
  root.append(parcels);addEditor(parcels,"parcels",p);
  const fieldset=el("fieldset");const legend=el("legend");legend.append(dateButton,el("span","Versandangebot auswählen"));fieldset.append(legend);
  calendar.hidden=true;dateButton.setAttribute("aria-expanded","false");fieldset.append(deadline,calendar);
  if(deadline.value)fieldset.append(el("p","Zustellung am "+deadline.value.split("-").reverse().join(".")+" · nach DHL-Lieferprognose", "hint"));
  const offerGrid=el("div",undefined,"offer-grid");
  for(const o of p.offers.filter(eligible).sort((a,b)=>a.shippingDate.localeCompare(b.shippingDate)||a.amount-b.amount)){
   const label=el("label",undefined,"offer");const input=el("input");input.type="radio";input.name="offer";input.value=o.id;input.checked=o.id===selected;
   input.addEventListener("change",()=>{if(busy||editing)return;const changed=!matches(o.shippingDate);pickupDate.value=berlin(new Date(o.shippingDate)).date;selected=o.id;status.textContent=changed?"Abholung geändert auf "+dateText(o.shippingDate)+" · Zeitfenster "+ready.value+"–"+close.value+". Bitte vor Bestätigung prüfen.":"";updatePickup();});
   const info=el("div",undefined,"offer-info");const delivery=deliveryParts(o.deliveryDate);
   info.append(el("small","VORAUSS. ZUSTELLUNG"),el("strong",delivery.day,"delivery-day"),el("span",delivery.time,"delivery-time"),el("div","Versand: "+dateText(o.shippingDate)),el("small",o.productName));
   if(!matches(o.shippingDate))info.append(el("strong","Andere Abholung nötig: "+dateText(o.shippingDate),"warning"));
   if(o.environment==="test")info.append(el("small","Sandbox · kein Live-Preis"));
   label.append(input,info,el("strong",new Intl.NumberFormat("de-DE",{style:"currency",currency:o.currency}).format(o.amount),"price"));offerGrid.append(label);
  }
  fieldset.append(offerGrid);
  if(!p.offers.some(eligible))fieldset.append(el("p",deadline.value?"Kein Angebot mit voraussichtlicher Zustellung an diesem Tag gefunden. Bitte Abholung oder Zustelldatum ändern.":"Für diesen Termin kein bestätigtes DHL-Angebot. Bitte Tarife laden oder einen anderen Termin wählen.","hint"));
  root.append(fieldset);
  root.append(el("p","Zustellzeiten gelten am Zielort.","hint"));
  const pickup=el("section",undefined,"card pickup");pickup.append(el("h2","Abholung · Vorschlag"));
  const toggle=el("label",undefined,"pickup-toggle");toggle.append(pickupEnabled,doc.createTextNode("Zusätzliche Abholung einplanen"));
  const times=el("div",undefined,"pickup-times");const dateLabel=el("label","Abholdatum / Versanddatum");dateLabel.append(pickupDate);times.append(dateLabel);for(const [title,select] of [["Abholzeit von",ready],["Abholzeit bis",close]] as const){const label=el("label",title);label.append(select);times.append(label);}
  const pickupFields=el("div",undefined,"pickup-times");for(const [title,field] of [["Abholort",pickupLocation],["Abholhinweis (optional)",pickupInstructions]] as const){const label=el("label",title);label.append(field);pickupFields.append(label);}
  pickup.append(toggle,times,pickupFields,refresh,pickupHint);root.append(pickup,relabelCard);
  for(const warning of p.warnings)root.append(el("p",warning,"warning"));
  if(p.offers.length)root.append(el("p",p.offers[0]!.taxNote,"hint"));
  if(p.draft.bookingDetails){const details=el("section",undefined,"card");details.append(el("h2","Sendungsinhalt"),el("p",p.draft.bookingDetails.reference+" · "+p.draft.bookingDetails.description));
   const customs=p.draft.bookingDetails.customs;if(customs){details.append(el("p","Rechnung "+customs.invoiceNumber+" · "+customs.invoiceDate+" · "+customs.exportReason));for(const item of customs.items)details.append(el("p",item.quantity+" × "+item.description+" · je "+item.unitPrice+" "+p.draft.declaredValue?.currency+" · HS "+item.hsCode+" · Ursprung "+item.originCountry+" · Netto "+item.netWeightKg+" kg"));}root.append(details);}
  root.append(button,status,el("p",p.bookingEnabled?"Keine automatische Kundenmail. Angaben vor der Buchung prüfen.":"Vorschau "+p.version+" · Keine Abholung, keine Kundenmail, kein Versandlabel.","footer"));
  if(initial&&update&&!dayClosed()&&!p.draft.shippingDates.some(matches))queueMicrotask(()=>{if(!disposed&&preview===p)void refreshRates();});
  updatePickup();expiredTimer=setTimeout(()=>{selected="";updateButton();status.textContent="Angebote abgelaufen. Bitte im Chat neu abfragen.";},Math.max(0,p.expiresAt-Date.now()));
 }
 button.addEventListener("click",async()=>{
  if(button.disabled||!preview)return;
  const current=preview;busy=true;updatePickup();status.textContent="Auswahl wird geprüft …";
  try{
   if(current.bookingEnabled&&booking){
    if(!current.draft.bookingDetails)throw Error("Bitte im Chat Auftragsreferenz und englische Inhaltsbeschreibung ergänzen; bei Zollsendungen auch Rechnungs- und Zolldaten.");
    const review=await booking.review({previewId:current.id,version:current.version,offerId:selected,details:current.draft.bookingDetails,...(pickupEnabled.checked?{pickup:{readyByTime:ready.value,closeTime:close.value,...pickupPreferences()}}:{})});
    if(preview!==current)return;
    busy=false;editing=true;updateButton();
    root.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,select,button').forEach(n=>n.disabled=true);
    const panel=el("section",undefined,"card booking-review");panel.append(el("h2","Jetzt verbindlich bestätigen"),el("p",review.warning),el("p","Versand: "+dateText(review.offer.shippingDate)+" · "+review.offer.productName),el("p",review.pickup?"Zusätzliche Abholung: "+review.pickup.readyByTime+"–"+review.pickup.closeTime:"Keine zusätzliche Abholung"));
    if(review.pickup)panel.append(el("p","Abholort: "+(review.pickup.location??"Frontdoor")),el("p","Abholhinweis: "+((review.pickup.instructions??"Bitte mit LKW")||"Keiner")));
    const amount=new Intl.NumberFormat("de-DE",{style:"currency",currency:review.offer.currency}).format(review.offer.amount);
    const approve=el("button","Versanddaten bestätigen & für ca. "+amount+" kostenpflichtig buchen","confirm-preview");approve.type="button";
    const cancel=el("button","Zurück / Ändern");cancel.type="button";cancel.addEventListener("click",()=>render(current));panel.append(approve,cancel);root.append(panel);status.textContent="Preis und Versanddaten sind geprüft. Bitte Angaben oben kontrollieren.";
    approve.addEventListener("click",async()=>{
     if(approve.disabled)return;approve.disabled=true;cancel.disabled=true;
     if(Date.now()>=review.expiresAt){status.textContent="Bestätigung abgelaufen. Bitte erneut prüfen.";cancel.disabled=false;return;}
     status.textContent="Buchung wird an DHL übermittelt …";
     try{const booked=await booking.book(review.confirmationToken);if(!booked?.booked)throw Error("Keine bestätigte Buchung. Status im Chat prüfen, nicht erneut buchen.");
      if(expiredTimer)clearTimeout(expiredTimer);status.textContent="Gebucht · Sendungsnummer "+booked.trackingNumber+(booked.pickupConfirmation?" · Abholung bestätigt: "+booked.pickupConfirmation:review.pickup?" · Abholung NICHT bestätigt – bitte prüfen.":" · Keine zusätzliche Abholung.");
      panel.replaceChildren(el("h2","Versanddokumente"));
      const downloads:Array<()=>Promise<void>>=[];
      for(let index=0;index<booked.labelCount;index++){
       const download=el("button","PDF herunterladen "+(index+1));download.type="button";
       const downloadStatus=el("p","","hint");downloadStatus.setAttribute("role","status");
       const save=async()=>{if(download.disabled)return;download.disabled=true;downloadStatus.textContent="PDF "+(index+1)+" wird heruntergeladen …";
        try{await booking.label(booked.reference,index);downloadStatus.textContent="PDF "+(index+1)+": Download an Codex übergeben. Im lokalen Download-Ordner prüfen.";}
        catch{downloadStatus.textContent="PDF "+(index+1)+": Download nicht bestätigt. Bitte erneut herunterladen oder das Label im Chat für "+booked.reference+" abrufen. Sendung ist bereits gebucht – nicht erneut buchen.";}
        finally{download.disabled=false;}
       };
       download.addEventListener("click",()=>void save());panel.append(download,downloadStatus);downloads.push(save);
      }
      if(!booked.labelCount)panel.append(el("p","Label fehlt. Sendung ist gebucht – nicht erneut buchen. Bitte bei DHL prüfen."));
      const track=el("button","Tracking aktualisieren");track.type="button";track.addEventListener("click",async()=>{track.disabled=true;try{const result=await booking.track(booked.reference);const output=el("pre",JSON.stringify(result,null,2));panel.querySelector("pre")?.remove();panel.append(output);}catch{status.textContent="Tracking derzeit nicht verfügbar. Später erneut prüfen.";}finally{track.disabled=false;}});panel.append(track);
      for(const save of downloads)await save();
     }catch(e){status.textContent=e instanceof Error?e.message:"Ergebnis unklar. Nicht erneut buchen; Status im Chat prüfen.";}
    });
    return;
   }
   const result=await confirm({previewId:current.id,version:current.version,offerId:selected,...(pickupEnabled.checked?{pickup:{readyByTime:ready.value,closeTime:close.value,...pickupPreferences()}}:{})});
   if(preview!==current)return;
   if(!result||typeof result!=="object"||!("booked" in result)||result.booked!==false||!("status" in result)||result.status!=="preview_confirmed")throw new Error("Testbestätigung nicht nachgewiesen.");
   status.textContent="Test bestätigt, nichts gebucht.";selected="";
  }catch(error){if(preview===current){selected="";status.textContent=error instanceof Error?error.message:"Auswahl nicht bestätigt. Bitte aktuelle Maske anfordern.";}}
  finally{if(preview===current){busy=false;updatePickup();}}
 });
 return {render,dispose(){disposed=true;if(expiredTimer)clearTimeout(expiredTimer);root.replaceChildren();}};
}
