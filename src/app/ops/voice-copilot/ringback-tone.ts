// Local speaker output only: never connected to the microphone or recording stream.
export class RingbackTone {
 private context:AudioContext|null=null;
 private oscillator:OscillatorNode|null=null;
 private gain:GainNode|null=null;
 private timer:ReturnType<typeof setInterval>|null=null;
 constructor(private createContext:()=>AudioContext=()=>new AudioContext()){}
 async prepare(){this.context??=this.createContext();await this.context.resume();}
 start(){
  const context=this.context;if(this.oscillator||!context||context.state!=="running")return;
  const oscillator=context.createOscillator(),gain=context.createGain();
  oscillator.type="sine";oscillator.frequency.value=425;
  gain.gain.setValueAtTime(0,context.currentTime);
  oscillator.connect(gain);gain.connect(context.destination);
  this.oscillator=oscillator;this.gain=gain;
  const pulse=()=>{const now=context.currentTime;gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(.055,now+.02);gain.gain.setValueAtTime(.055,now+.98);gain.gain.linearRampToValueAtTime(0,now+1);};
  oscillator.start();pulse();this.timer=setInterval(pulse,5000);
 }
 stop(){
  if(this.timer!==null)clearInterval(this.timer);this.timer=null;
  this.oscillator?.stop();this.oscillator?.disconnect();this.gain?.disconnect();
  this.oscillator=null;this.gain=null;
 }
 dispose(){this.stop();void this.context?.close().catch(()=>{});this.context=null;}
}
