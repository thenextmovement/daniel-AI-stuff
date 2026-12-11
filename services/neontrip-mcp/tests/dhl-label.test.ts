import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument,PDFArray,PDFRawStream,decodePDFRawStream} from 'pdf-lib';
import {annotateDhlLabel} from '../src/dhl-label.js';
export async function pageStreams(bytes:Uint8Array){
 const pdf=await PDFDocument.load(bytes);
 return pdf.getPages().map(p=>{const contents=p.node.Contents() as PDFArray;return contents.asArray().map(r=>Buffer.from(decodePDFRawStream(pdf.context.lookup(r) as PDFRawStream).decode()).toString()).join('\n');});
}
test('approved A4 footer contains only ellipsis and last five digits, preserves every original page',async()=>{
 const doc=await PDFDocument.create();for(let i=0;i<2;i++)doc.addPage([841.89,595.28]).drawText('Barcode placeholder '+i);
 const original=await doc.save();const result=await annotateDhlLabel(original,'1234500012');
 const pdf=await PDFDocument.load(result);assert.equal(pdf.getPageCount(),2);
 const before=await pageStreams(original),after=await pageStreams(result);
 for(let i=0;i<2;i++){
  assert.deepEqual(pdf.getPage(i).getSize(),{width:841.89,height:595.28});
  assert.ok(after[i]!.includes(before[i]!));
  assert.ok(after[i]!.includes(Buffer.from('...00012').toString('hex').toUpperCase()));
  assert.ok(!after[i]!.includes(Buffer.from('1234500012').toString('hex').toUpperCase()));
  assert.match(after[i]!,/100 22 Tm/);
 }
 await assert.rejects(annotateDhlLabel(original,'00012'));
 const unsupported=await PDFDocument.create();unsupported.addPage([300,600]);await assert.rejects(annotateDhlLabel(await unsupported.save(),'1234500012'));
});
