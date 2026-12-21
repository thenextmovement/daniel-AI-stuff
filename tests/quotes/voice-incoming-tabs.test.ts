import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {dialPhoneNumber} from "../../src/app/ops/voice-copilot/phone-central-data";

const source=readFileSync("src/app/ops/voice-copilot/customer-tabs.tsx","utf8");
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}});
const api:Record<string,Function>={};
vm.runInNewContext(outputText,{exports:api,require:()=>({dialPhoneNumber})});
const caller="+492111234567";
const a={phone:"0211 1234567"};
test("caller preview only chooses one exact complete match",()=>{
  assert.equal(api.exactCaller(caller,{results:[a],nextOffset:null}),a);
  const extra={phone:null,phoneNumbers:[caller]};
  assert.equal(api.exactCaller(caller,{results:[extra],nextOffset:null}),extra);
  for(const results of [[],[a,extra],[{phone:caller+"8"}],[{phone:null}]]){
    assert.equal(api.exactCaller(caller,{results,nextOffset:null}),undefined);
  }
  assert.equal(api.exactCaller(caller,{results:[a],nextOffset:20}),undefined);
  assert.equal(api.exactCaller("",{results:[a],nextOffset:null}),undefined);
});
