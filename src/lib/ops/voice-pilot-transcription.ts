export type RecordedSegment={speaker:"speaker_1"|"speaker_2";text:string;startMs:number;endMs:number};
export function recordedSegments(input:unknown):{segments:RecordedSegment[];complete:boolean} {
 const raw=input as {segments?:Array<{speaker?:unknown;text?:unknown;start?:unknown;end?:unknown}>};
 if(!Array.isArray(raw?.segments)||!raw.segments.length)throw Error("transcript_empty");
 const labels=new Map<string,RecordedSegment["speaker"]>();const segments:RecordedSegment[]=[];
 for(const turn of raw.segments) {
  if(typeof turn.text!=="string"||!turn.text.trim())continue;
  if(turn.text.length>16000||typeof turn.speaker!=="string"||!turn.speaker||typeof turn.start!=="number"||typeof turn.end!=="number"||!Number.isFinite(turn.start)||!Number.isFinite(turn.end)||turn.start<0||turn.end<turn.start)throw Error("transcript_invalid");
  if(!labels.has(turn.speaker)){if(labels.size>=2)throw Error("transcript_speakers_ambiguous");labels.set(turn.speaker,labels.size?"speaker_2":"speaker_1");}
  segments.push({speaker:labels.get(turn.speaker)!,text:turn.text.trim(),startMs:Math.round(turn.start*1000),endMs:Math.round(turn.end*1000)});
 }
 if(!segments.length)throw Error("transcript_empty");
 return {segments,complete:labels.size===2};
}
