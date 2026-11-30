import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PilotCalls} from "./calls.mjs";
test("different staff can call concurrently; same staff cannot dial twice; destination stays bound",t=>{
 const dir=mkdtempSync(join(tmpdir(),"ops-rollout-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const calls=new PilotCalls(join(dir,"calls.json"));
 const a={id:"cc956262-4bfc-4d5d-87bc-80344af66654",staffId:"c618927b-6b4e-425d-917a-be72e7b905bf",deviceId:"device",customerId:"customer",requestId:"request",stage:"offer",phone:"+4915904209999"};
 calls.reserve(a);
 const b={...a,id:"ca956262-4bfc-4d5d-87bc-80344af66654",staffId:"0f828912-0611-4c89-a8d5-89ff52a6c202",phone:"+4915111111111"};
 assert.equal(calls.reserve(b).phone,b.phone);
 assert.throws(()=>calls.reserve({...b,id:"cb956262-4bfc-4d5d-87bc-80344af66654"}));
 assert.throws(()=>calls.reserve({...b,phone:a.phone}));
 assert.throws(()=>calls.reserve({...b,id:"cd956262-4bfc-4d5d-87bc-80344af66654",phone:"sip:evil"}));
});
