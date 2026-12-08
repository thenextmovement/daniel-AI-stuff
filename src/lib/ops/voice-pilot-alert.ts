const recent=new Map<string,number>();
const descriptions:Record<string,string>={
 recording_unconfirmed:"Eine Browser-Gesprächsaufzeichnung ist fehlgeschlagen oder ihre Transkription seit zehn Minuten nicht bestätigt. Bitte Aufnahme- und Transkriptstatus prüfen.",
 decline_unconfirmed:"Eine telefonische Absage ist nicht bestätigt. Bitte Angebotsstatus und Nachfass-Queue prüfen; nicht mit einem neuen Vorgang wiederholen.",
 commission_review:"Die Provisionsansicht benötigt eine Zuordnungs- oder Betragsprüfung. Bitte die offenen Einträge in voice_commission_offers prüfen; ungeklärte Beträge werden nicht gutgeschrieben.",
 commission_unavailable:"Die Provisionsberechnung konnte nicht geladen werden. Bitte Datenbank und OPS-Provisionsansicht prüfen.",
 phone_unavailable:"Die Verbindung zur Telefonie ist unterbrochen.",
 hangup_unconfirmed:"Das Auflegen ist seit mindestens 30 Sekunden nicht bestätigt.",
 tracking_unconfirmed:"Die Speicherung der Anrufdaten konnte seit mindestens 30 Sekunden nicht bestätigt werden."
};
export async function pilotOperatorAlert(code:string){
 if(!descriptions[code])throw new Error("invalid_pilot_alert");
 // Telephone and commission alerts are internal only, per operator instruction.
 // Do not re-enable email through recipient configuration or shared mail helpers.
 const now=Date.now();
 const previous=recent.get(code);
 if(previous!==undefined && now-previous<3600000)return;
 recent.set(code,now);
 console.error("ops_voice_internal_alert",code,descriptions[code]);
}
