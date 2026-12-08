import dgram from 'node:dgram';
// Only run against the network-isolated synthetic Asterisk fixture.
import WebSocket from 'ws';
const headers={authorization:'Basic '+Buffer.from('ops-pilot:isolated-test').toString('base64')};
const api=async(method,path,q={})=>{const u=new URL('http://127.0.0.1:8088/ari'+path);Object.entries(q).forEach(([k,v])=>u.searchParams.set(k,v));const r=await fetch(u,{method,headers});if(!r.ok)throw Error(path+':'+r.status);return r;};
const marker=String(Date.now());
const sock=dgram.createSocket('udp4');await new Promise(r=>sock.bind(5080,'127.0.0.1',r));
const ws=new WebSocket('ws://127.0.0.1:8088/ari/events?app=identity-test',{headers});await new Promise(r=>ws.once('open',r));
try {
 const invite=new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('no INVITE')),5000);sock.on('message',(buf,peer)=>{const text=buf.toString();if(text.startsWith('INVITE')){
 const hs=text.split('\r\n').filter(l=>/^(Via:|From:|To:|Call-ID:|CSeq:)/i.test(l));
 sock.send('SIP/2.0 486 Busy Here\r\n'+hs.join('\r\n')+'\r\nContent-Length: 0\r\n\r\n',peer.port,peer.address);
 if(text.includes('X-Identity-Test: '+marker)){clearTimeout(t);resolve(text);}
 }});});
 await api('POST','/channels/create',{channelId:'identity-originator',endpoint:'Local/echo@pilot-test',app:'identity-test',formats:'ulaw'});
 for(const [variable,value] of [['CALLERID(num)','021154257240'],['CALLERID(name)','NEONTRIP'],['CALLERID(num-pres)','allowed_not_screened'],['CALLERID(name-pres)','allowed_not_screened']])await api('POST','/channels/identity-originator/variable',{variable,value});
 await api('POST','/channels/create',{channelId:'identity-test',endpoint:'PJSIP/+12025550123@placetel',app:'identity-test',originator:'identity-originator'});
 for(const [variable,value] of [['CALLERID(num)','021154257240'],['CALLERID(name)','NEONTRIP'],['CALLERID(num-pres)','allowed_not_screened'],['CALLERID(name-pres)','allowed_not_screened'],['PJSIP_HEADER(add,P-Preferred-Identity)','<sip:021154257240@fpbx.de>'],['PJSIP_HEADER(add,P-Asserted-Identity)','<sip:021154257240@fpbx.de>']])await api('POST','/channels/identity-test/variable',{variable,value});
 await api('POST','/channels/identity-test/variable',{variable:'CONNECTEDLINE(all,i)',value:'NEONTRIP <021154257240>'});
 await api('POST','/channels/identity-test/variable',{variable:'CONNECTEDLINE(pres,i)',value:'allowed_not_screened'});
 for(const variable of ['CALLERID(all)','CALLERID(pres)','CONNECTEDLINE(all)','CONNECTEDLINE(pres)'])console.log(variable,await (await api('GET','/channels/identity-test/variable',{variable})).json());
 await api('POST','/channels/identity-test/variable',{variable:'PJSIP_HEADER(add,X-Identity-Test)',value:marker});
 await api('POST','/channels/identity-test/dial',{timeout:3});
 const text=await invite;console.log(text.split('\r\n').filter(l=>/^(From:|P-Preferred-Identity:|P-Asserted-Identity:|Privacy:)/i.test(l)).join('\n'));
 if(/Anonymous/i.test(text)||/Privacy:\s*id/i.test(text)||!text.includes('P-Preferred-Identity: <sip:021154257240@fpbx.de>'))throw Error('caller identity invalid');
 console.log('PASS: actual SIP INVITE presents assigned identity without suppression');
}finally{await api('DELETE','/channels/identity-test').catch(()=>{});await api('DELETE','/channels/identity-originator').catch(()=>{});ws.close();sock.close();}
