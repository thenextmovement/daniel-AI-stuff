export class PilotController {
 constructor(calls,ari){this.calls=calls;this.ari=ari;this.pending=new Set();this.ready=false;}
 async stop(id){
  const r=this.calls.cancel(id);
  if(this.pending.has(id))return r;
  let absent=true;
  for(const channel of [r.agentChannel,r.customerChannel].filter(Boolean)){
   try{await this.ari("DELETE","/channels/"+encodeURIComponent(channel));}catch(e){if(e.status!==404)absent=false;}
   try{await this.ari("GET","/channels/"+encodeURIComponent(channel));absent=false;}catch(e){if(e.status!==404)absent=false;}
  }
  if(absent){
   for(const role of ["operator","customer"])try{await this.ari("DELETE","/channels/role-"+role+"-"+id);}catch{}
   this.calls.ended(id);try{await this.ari("DELETE","/bridges/"+id);}catch{}}
  return this.calls.get(id);
 }
 async event(e){
  if(["RecordingFinished","RecordingFailed"].includes(e.type)){
   const match=e.recording?.name?.match(/^pilot-([a-f0-9-]{36})(?:-(operator|customer))?$/);
   const id=match?.[1];
   if(id&&match[2]&&this.calls.list().some(r=>r.id===id)){
    this.calls.recordingChannel(id,match[2],e.type==="RecordingFinished"?"ready":"failed");return;
   }
   if(id&&this.calls.list().some(r=>r.id===id))this.calls.recording(id,e.type==="RecordingFinished"?"ready":"failed",e.recording.duration);
   return;
  }
  if(!e.channel?.id)return;
  const channel=e.channel.id;
  if(e.type==="StasisStart"){
   if(e.args?.[0]==="incoming"){
    if(!this.ready||!e.channel.name?.startsWith("PJSIP/placetel-")){await this.ari("DELETE","/channels/"+encodeURIComponent(channel));return;}
    this.calls.receiveIncoming(channel,e.channel.caller?.number||"");
    await this.ari("POST","/channels/"+encodeURIComponent(channel)+"/ring");return;
   }
   const id=e.args?.[0];
   let r;try{r=this.calls.get(id);}catch{await this.ari("DELETE","/channels/"+encodeURIComponent(channel));return;}
   if(e.args?.[1]==="recording"){
    const role=e.args[2];
    if(!["operator","customer"].includes(role)||channel!=="role-"+role+"-"+id||r.state!=="connected")await this.ari("DELETE","/channels/"+encodeURIComponent(channel));
    return;
   }
   if(e.args?.[1]==="customer"){
    if(channel!==r.customerChannel){await this.ari("DELETE","/channels/"+encodeURIComponent(channel));return;}
    // Allocation enters Stasis before dialing. Only an Up event proves an answer.
    if(r.state!=="dialing"&&r.state!=="connected")await this.stop(id);
    return;
   }
   // The browser may only consume a durable one-use authorization, not choose a destination.
   if(!this.ready||!e.channel.name?.startsWith("PJSIP/ops-pilot-")){await this.ari("DELETE","/channels/"+encodeURIComponent(channel));return;}
   try{r=this.calls.claim(id,channel);}catch{await this.ari("DELETE","/channels/"+encodeURIComponent(channel));return;}
   this.pending.add(id);
   try{
    if(r.direction==="inbound"){
     // This reservation exists only after the explicit authenticated Accept action.
     // Establish the browser leg before answering the existing carrier leg.
     await this.ari("POST","/channels/"+encodeURIComponent(channel)+"/answer");
     if(this.calls.get(id).cancelRequestedAt!==null)return;
     await this.ari("POST","/channels/"+encodeURIComponent(r.customerChannel)+"/answer");
     return;
    }
    await this.ari("POST","/channels/"+encodeURIComponent(channel)+"/ring");
    if(this.calls.get(id).cancelRequestedAt!==null)return;
    await this.ari("POST","/channels/create",{channelId:r.customerChannel,endpoint:"PJSIP/"+r.phone+"@placetel",app:"ops-pilot",appArgs:id+",customer",originator:channel});
    // A browser SIP identity is not a public caller ID. Set presentation explicitly.
    for(const [variable,value] of [["CALLERID(num)","021154257240"],["CALLERID(name)","NEONTRIP"],["CALLERID(num-pres)","allowed_not_screened"],["CALLERID(name-pres)","allowed_not_screened"]]){
     if(this.calls.get(id).cancelRequestedAt!==null)return;
     await this.ari("POST","/channels/"+r.customerChannel+"/variable",{variable,value});
    }
    // Verified outgoing number assigned to this dedicated Placetel pilot.
    for(const header of ["P-Preferred-Identity","P-Asserted-Identity"]){
     if(this.calls.get(id).cancelRequestedAt!==null)return;
     await this.ari("POST","/channels/"+r.customerChannel+"/variable",{variable:"PJSIP_HEADER(add,"+header+")",value:"<sip:021154257240@fpbx.de>"});
    }
    // ARI create/dial uses connected-line presentation for the outgoing SIP identity.
    // Set both fields together: per-field updates can reset the name/number before dial.
    for(const [variable,value] of [["CONNECTEDLINE(all,i)","NEONTRIP <021154257240>"],["CONNECTEDLINE(pres,i)","allowed_not_screened"]]){
     if(this.calls.get(id).cancelRequestedAt!==null)return;
     await this.ari("POST","/channels/"+r.customerChannel+"/variable",{variable,value});
    }
    // A late allocation is harmless: no SIP call is sent until this separate command.
    this.pending.delete(id);
    if(this.calls.get(id).cancelRequestedAt!==null){await this.stop(id);return;}
    await this.ari("POST","/channels/"+r.customerChannel+"/dial",{timeout:40});
   }catch{
    this.calls.cancel(id);
   }finally{
    this.pending.delete(id);
    if(this.calls.get(id).cancelRequestedAt!==null)await this.stop(id);
   }
  }else if(e.type==="ChannelStateChange"&&e.channel.state==="Up"){
   const r=this.calls.list().find(r=>r.customerChannel===channel);
   if(!r)return;
   if(r.state!=="dialing"){if(r.state!=="connected")await this.stop(r.id);return;}
   // Claim once before awaiting network I/O; duplicate Up events cannot bridge twice.
   if(!this.calls.answer(r.id))return;
   try{
    if(r.direction!=="inbound")await this.ari("POST","/channels/"+encodeURIComponent(r.agentChannel)+"/answer");
    if(this.calls.get(r.id).state!=="connected"){await this.stop(r.id);return;}
    await this.ari("POST","/bridges/"+r.id,{type:"mixing,proxy_media"});
    this.calls.recording(r.id,"starting");
    try{
     await this.ari("POST","/bridges/"+r.id+"/record",{name:"pilot-"+r.id,format:"wav",ifExists:"fail",beep:false,terminateOn:"none"});
     this.calls.recording(r.id,"recording");
    }catch{this.calls.recording(r.id,"failed");}
    await Promise.all([["operator",r.agentChannel],["customer",r.customerChannel]].map(async([role,leg])=>{
     const snoop="role-"+role+"-"+r.id;
     this.calls.recordingChannel(r.id,role,"starting");
     try{
      await this.ari("POST","/channels/"+encodeURIComponent(leg)+"/snoop/"+snoop,{spy:"in",whisper:"none",app:"ops-pilot",appArgs:r.id+",recording,"+role});
      const offsetMs=Math.max(0,this.calls.clock()-this.calls.get(r.id).answeredAt);
      this.calls.recordingChannel(r.id,role,"starting",offsetMs);
      await this.ari("POST","/channels/"+snoop+"/record",{name:"pilot-"+r.id+"-"+role,format:"wav",ifExists:"fail",beep:false,terminateOn:"none"});
      this.calls.recordingChannel(r.id,role,"recording",offsetMs);
     }catch{this.calls.recordingChannel(r.id,role,"failed");try{await this.ari("DELETE","/channels/"+snoop);}catch{}}
    }));
    await this.ari("POST","/bridges/"+r.id+"/addChannel",{channel:[r.agentChannel,r.customerChannel].join(",")});
    if(this.calls.get(r.id).state!=="connected")await this.stop(r.id);
   }catch{await this.stop(r.id);}
  }else if(["StasisEnd","ChannelDestroyed"].includes(e.type)){
   const r=this.calls.list().find(r=>[r.agentChannel,r.customerChannel].includes(channel));
   if(r){this.calls.disconnected(r.id,Date.parse(e.timestamp));if(r.state!=="ended")await this.stop(r.id);}
  }
 }
 async reconcile(){
  for(const r of this.calls.list()){
   if(r.state==="ended")continue;
   if(r.state==="stopping"||(["ringing","reserved"].includes(r.state)&&this.calls.clock()>=r.expiresAt)||(!this.ready&&r.state!=="reserved")){await this.stop(r.id);continue;}
   if(!["ringing","reserved"].includes(r.state)&&!this.pending.has(r.id)){
    try{await this.ari("GET","/channels/"+encodeURIComponent(r.agentChannel));}catch(e){if(e.status===404)await this.stop(r.id);}
   }
  }
 }
}
