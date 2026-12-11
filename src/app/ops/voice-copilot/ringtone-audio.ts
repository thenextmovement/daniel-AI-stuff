export const ringtoneNames={warm:'Warme Klingelmelodie',double:'Sanftes Telefonklingeln',bell:'Warme Glockenfolge',pling:'Modernes Klingeln'};
export type Ringtone=keyof typeof ringtoneNames;
export type RingSettings={tone:Ringtone;volume:number;muted:boolean};
export const defaultRingSettings:RingSettings={tone:'warm',volume:25,muted:false};
export function readRingSettings(raw:string|null):RingSettings{
 try{const value=JSON.parse(raw||'null');return {tone:value&&Object.hasOwn(ringtoneNames,value.tone)?value.tone:'warm',volume:typeof value?.volume==='number'&&Number.isFinite(value.volume)?Math.max(0,Math.min(100,value.volume)):25,muted:typeof value?.muted==='boolean'?value.muted:false};}catch{return {...defaultRingSettings};}
}
export function createRingtonePlayer(context:AudioContext){
 const master=context.createGain();master.connect(context.destination);
 const active=new Set<OscillatorNode>();
 function stop(){for(const oscillator of active){try{oscillator.stop();}catch{}oscillator.disconnect();}active.clear();}
 function volume(value:number){master.gain.setTargetAtTime(Math.max(0,Math.min(100,value))/100,context.currentTime,.03);}
 function note(frequency:number,offset:number,duration:number,gain:number,attack=.025){
  const oscillator=context.createOscillator(),envelope=context.createGain(),start=context.currentTime+offset;
  oscillator.type='sine';oscillator.frequency.value=frequency;envelope.gain.setValueAtTime(0,start);envelope.gain.linearRampToValueAtTime(gain,start+attack);envelope.gain.exponentialRampToValueAtTime(.0001,start+duration);
  oscillator.connect(envelope);envelope.connect(master);active.add(oscillator);
  oscillator.onended=()=>{oscillator.disconnect();envelope.disconnect();active.delete(oscillator);};oscillator.start(start);oscillator.stop(start+duration+.03);
 }
 function play(tone:Ringtone,value:number){
  stop();if(context.state!=='running'||value<=0)return;volume(value);
  if(tone==='warm'){for(const [offset,frequency,duration,gain] of [[0,196,.28,.34],[.16,246.94,.28,.29],[.32,293.66,.35,.3],[.56,246.94,.32,.27],[.8,220,.28,.3],[.96,261.63,.28,.28],[1.12,246.94,.35,.27],[1.36,196,.42,.32]])note(frequency,offset,duration,gain,.045);}
  else if(tone==='double'){for(const offset of [0,.16,.48,.64]){note(523.25,offset,.21,.29);note(659.25,offset,.21,.18);}}
  else if(tone==='bell'){for(const [offset,frequency] of [[0,659.25],[.28,783.99],[.56,659.25]]){note(frequency,offset,.65,.32);note(frequency*2,offset,.35,.055);}}
  else{for(const [offset,frequency] of [[0,587.33],[.2,739.99],[.4,880],[.6,739.99]])note(frequency,offset,.32,.36);}
 }
 return {play,stop,volume,dispose(){stop();master.disconnect();void context.close();}};
}
