import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
test('generated browser dialplan smooths RTP before Stasis without changing rejected calls',t=>{
 const dir=mkdtempSync(join(tmpdir(),'pilot-audio-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 writeFileSync(join(dir,'sip.json'),JSON.stringify({username:'test',password:'test',server:'fpbx.de'}));
 writeFileSync(join(dir,'pilot.json'),JSON.stringify({sipPassword:'test',ariPassword:'test'}));
 execFileSync(process.execPath,[new URL('./configure.mjs',import.meta.url).pathname],{env:{...process.env,ASTERISK_CONFIG_DIR:dir,PLACETEL_SECRET_FILE:join(dir,'sip.json'),PILOT_SECRET_FILE:join(dir,'pilot.json')}});
 const dialplan=readFileSync(join(dir,'extensions.conf'),'utf8');
 assert.match(dialplan,/\[reject-inbound\]\nexten => _\.,1,Hangup\(21\)/);
 assert.match(dialplan,/GotoIf\([^\n]+\?reject\)\n same => n,Set\(JITTERBUFFER\(adaptive\)=200,1000,60\)\n same => n,Stasis\(ops-pilot,/);
 assert.equal((dialplan.match(/JITTERBUFFER/g)||[]).length,1);
});
test('incoming routing identifies the registered provider and never answers in dialplan',t=>{
 const dir=mkdtempSync(join(tmpdir(),'pilot-incoming-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 writeFileSync(join(dir,'sip.json'),JSON.stringify({username:'test',password:'test',server:'fpbx.de'}));writeFileSync(join(dir,'pilot.json'),JSON.stringify({sipPassword:'test',ariPassword:'test'}));
 execFileSync(process.execPath,[new URL('./configure.mjs',import.meta.url).pathname],{env:{...process.env,ASTERISK_CONFIG_DIR:dir,PLACETEL_SECRET_FILE:join(dir,'sip.json'),PILOT_SECRET_FILE:join(dir,'pilot.json')}});
 const sip=readFileSync(join(dir,'pjsip.conf'),'utf8'),dialplan=readFileSync(join(dir,'extensions.conf'),'utf8');
 assert.match(sip,/line=yes\nendpoint=placetel/);assert.match(sip,/context=ops-incoming/);assert.doesNotMatch(sip,/anonymous|match=0\.0\.0\.0/);
 assert.match(dialplan,/\[ops-incoming\]\nexten => _\.,1,Stasis\(ops-pilot,incoming\)/);assert.doesNotMatch(dialplan,/Answer\(/);
});
