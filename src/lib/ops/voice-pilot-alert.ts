import {microsoftGraphToken} from "@/lib/ops/arrival-labels/clients";
const recent=new Map<string,number>();
const descriptions:Record<string,string>={
 commission_review:"Die Provisionsansicht benötigt eine Zuordnungs- oder Betragsprüfung. Bitte die offenen Einträge in voice_commission_offers prüfen; ungeklärte Beträge werden nicht gutgeschrieben.",
 commission_unavailable:"Die Provisionsberechnung konnte nicht geladen werden. Bitte Datenbank und OPS-Provisionsansicht prüfen.",
 phone_unavailable:"Die Verbindung zur Telefonie ist unterbrochen.",
 hangup_unconfirmed:"Das Auflegen ist seit mindestens 30 Sekunden nicht bestätigt.",
 tracking_unconfirmed:"Die Speicherung der Anrufdaten konnte seit mindestens 30 Sekunden nicht bestätigt werden."
};
export async function pilotOperatorAlert(code:string){
 if(!descriptions[code])throw new Error("invalid_pilot_alert");
 const recipient=process.env.OPS_PILOT_ALERT_EMAIL;
 if(!recipient||!/^[@a-zA-Z0-9._+-]+$/.test(recipient)||!recipient.includes("@"))throw new Error("pilot_alert_recipient_missing");
 if(Date.now()-(recent.get(code)||0)<3600000)return;
 const token=await microsoftGraphToken();
 // Limit duplicate notices even if Graph accepts a send but its response is lost.
 recent.set(code,Date.now());
 const response=await fetch("https://graph.microsoft.com/v1.0/users/"+encodeURIComponent(process.env.MICROSOFT_GRAPH_MAILBOX||"")+"/sendMail",{
 method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},
 body:JSON.stringify({message:{subject:"[OPS] Telefonie und Provision prüfen",body:{contentType:"Text",content:descriptions[code]+" Bitte den betroffenen Prozess in OPS und seinen Serverstatus prüfen. https://ops.neontrip.de/ops/voice-copilot"},toRecipients:[{emailAddress:{address:recipient}}]},saveToSentItems:true}),
 signal:AbortSignal.timeout(15000),cache:"no-store"
 });
 if(response.status!==202)throw new Error("pilot_alert_unconfirmed");
}

