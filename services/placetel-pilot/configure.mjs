import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
const dir=process.env.ASTERISK_CONFIG_DIR||"/etc/asterisk";
const sip=JSON.parse(readFileSync(process.env.PLACETEL_SECRET_FILE||"/run/secrets/placetel.json","utf8"));
const secrets=JSON.parse(readFileSync(process.env.PILOT_SECRET_FILE||"/run/secrets/pilot.json","utf8"));
for(const value of [sip.username,sip.password,sip.server,secrets.sipPassword,secrets.ariPassword])if(typeof value!=="string"||!value||/[\r\n;\[\]]/.test(value))throw new Error("invalid_configuration");
if(sip.server!=="fpbx.de")throw new Error("unexpected_sip_server");
mkdirSync(dir,{recursive:true});const put=(name,value)=>writeFileSync(dir+"/"+name,value,{mode:0o600});
// This dedicated pilot only uses PJSIP; chan_sip otherwise claims the SIP WebSocket first.
put("modules.conf",`[modules]\nautoload=yes\nnoload => chan_sip.so\n`);
put("http.conf",`[general]\nenabled=yes\nbindaddr=0.0.0.0\nbindport=8088\n`);
put("ari.conf",`[general]\nenabled=yes\npretty=no\n[ops-pilot]\ntype=user\nread_only=no\npassword=${secrets.ariPassword}\n`);
put("pjsip.conf",`[global]\ntype=global\nuser_agent=NEONTRIP-OPS-Pilot\n[udp]\ntype=transport\nprotocol=udp\nbind=0.0.0.0:5062\nexternal_signaling_address=91.99.61.158\nexternal_signaling_port=5062\nexternal_media_address=91.99.61.158\nlocal_net=172.16.0.0/12\n[ws]\ntype=transport\nprotocol=ws\nbind=0.0.0.0\n[placetel-auth]\ntype=auth\nauth_type=userpass\nusername=${sip.username}\npassword=${sip.password}\n[placetel]\ntype=registration\ntransport=udp\noutbound_auth=placetel-auth\nserver_uri=sip:fpbx.de\nclient_uri=sip:${sip.username}@fpbx.de\ncontact_user=${sip.username}\nretry_interval=60\nforbidden_retry_interval=600\nexpiration=300\nline=yes\nendpoint=placetel\n[placetel]\ntype=aor\ncontact=sip:fpbx.de\nqualify_frequency=60\n[placetel]\ntype=endpoint\ntransport=udp\ncontext=ops-incoming\ndisallow=all\nallow=alaw,ulaw\noutbound_auth=placetel-auth\naors=placetel\nfrom_user=${sip.username}\nfrom_domain=fpbx.de\ndirect_media=no\nrtp_symmetric=yes\nforce_rport=yes\nrewrite_contact=yes\n[ops-pilot]\ntype=auth\nauth_type=userpass\nusername=ops-pilot\npassword=${secrets.sipPassword}\n[ops-pilot]\ntype=aor\nmax_contacts=1\nremove_existing=yes\n[ops-pilot]\ntype=endpoint\ntransport=ws\ncontext=ops-pilot\ndisallow=all\nallow=alaw,ulaw\nauth=ops-pilot\naors=ops-pilot\nwebrtc=yes\ndirect_media=no\nrtp_symmetric=yes\nforce_rport=yes\nrewrite_contact=yes\n`);
// Smooth browser RTP arrival before bridging and recording; keep the provider leg unchanged.
put("extensions.conf",`[general]\nstatic=yes\nwriteprotect=yes\n[reject-inbound]\nexten => _.,1,Hangup(21)\n[ops-incoming]\nexten => _.,1,Stasis(ops-pilot,incoming)\n same => n,Hangup()\n[ops-pilot]\nexten => _.,1,GotoIf($[\${REGEX("^[0-9a-f-]{36}$" \${EXTEN})} = 0]?reject)\n same => n,Set(JITTERBUFFER(adaptive)=200,1000,60)\n same => n,Stasis(ops-pilot,\${EXTEN})\n same => n(reject),Hangup()\n`);
put("rtp.conf",`[general]\nrtpstart=12000\nrtpend=12100\nicesupport=yes\n[ice_host_candidates]\n172.30.29.2 => 91.99.61.158\n`);
put("logger.conf",`[general]\n[logfiles]\nconsole => error,warning\n`);
