import {mkdir,readFile,writeFile,rename,unlink} from "node:fs/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
const run=promisify(execFile);
const audioJobs=new Map();
export async function recordingAudio(id,fetchStored,dir="/data/audio",role=null) {
 if(role!==null&&!["operator","customer"].includes(role))throw new Error("invalid_role");
 const key=dir+":"+id+":"+role;
 if(audioJobs.has(key))return audioJobs.get(key);
 const job=convertAudio(id,fetchStored,dir,role);audioJobs.set(key,job);
 try{return await job;}finally{audioJobs.delete(key);}
}
async function convertAudio(id,fetchStored,dir,role) {
 if(!/^[a-f0-9-]{36}$/.test(id))throw new Error("invalid_recording");
 await mkdir(dir,{recursive:true,mode:0o700});
 const suffix=role?"-"+role:"";
 const dest=dir+"/"+id+suffix+".mp3";
 try{return await readFile(dest);}catch(e){if(e.code!=="ENOENT")throw e;}
 const response=await fetchStored("pilot-"+id+suffix);
 if(!response.ok)throw new Error("recording_unavailable");
 const wav=dir+"/"+id+suffix+".wav",tmp=dest+".tmp";
 await writeFile(wav,Buffer.from(await response.arrayBuffer()),{mode:0o600});
 try {
  await run("ffmpeg",["-nostdin","-y","-i",wav,"-vn","-ac","1","-ar","16000","-b:a","32k","-f","mp3",tmp],{timeout:120000});
  await rename(tmp,dest);return await readFile(dest);
 } finally {await unlink(wav).catch(()=>{});await unlink(tmp).catch(()=>{});}
}
export async function processRecordings(calls,ari,processCall,now=Date.now()) {
 for(const row of calls.list()) {
  if(row.state!=="ended"||!row.recordingStatus||["complete","failed"].includes(row.recordingStatus)||now-row.endedAt<5000)continue;
  if(row.recordingStatus!=="ready"&&row.recordingStatus!=="processing") {
   try {await ari("GET","/recordings/stored/pilot-"+row.id);calls.recording(row.id,"ready");}
   catch(e){if(e.status===404&&now-row.endedAt>60000)calls.recording(row.id,"failed");continue;}
  }
  if(row.recordingChannels){
   let pending=false;
   for(const role of ["operator","customer"]){
    const channel=calls.get(row.id).recordingChannels[role];
    if(channel?.status==="ready"||channel?.status==="failed")continue;
    try{await ari("GET","/recordings/stored/pilot-"+row.id+"-"+role);calls.recordingChannel(row.id,role,"ready");}
    catch{if(now-row.endedAt>60000)calls.recordingChannel(row.id,role,"failed");else pending=true;}
   }
   if(pending)continue;
  }
  calls.recording(row.id,"processing");
  try {const result=await processCall(row.id);if(result.done)calls.recording(row.id,"complete");}
  catch {console.error("pilot_transcription_pending",row.id);}
 }
}
