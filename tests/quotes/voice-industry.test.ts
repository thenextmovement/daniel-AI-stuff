import test from 'node:test';
import assert from 'node:assert/strict';
import {validateIndustry} from '../../src/lib/ops/voice-industry';
test('manual industry accepts a custom branch, not control characters or an empty Other',()=>{
 assert.equal(validateIndustry('  Brautmoden  '),'Brautmoden');
 assert.equal(validateIndustry(null),null);
 for(const value of ['',42,'x'.repeat(101),'Praxis\nFirma'])assert.throws(()=>validateIndustry(value));
});
