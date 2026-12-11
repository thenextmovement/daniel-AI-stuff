import {PDFDocument,StandardFonts} from 'pdf-lib';
/** ECOM26_84_A4_001: approved footer below the final barcode, at original scale. */
export async function annotateDhlLabel(input:Uint8Array,incomingTrackingNumber:string){
 if(!/^\d{10}$/.test(incomingTrackingNumber))throw Error('Alte DHL-Nummer fehlt oder ist ungültig.');
 const doc=await PDFDocument.load(input);
 if(doc.getPageCount()<1||doc.getPageCount()>100)throw Error('Unerwartete Label-Seitenzahl.');
 const font=await doc.embedFont(StandardFonts.HelveticaBold);
 for(const page of doc.getPages()){
  const {width,height}=page.getSize();
  if(Math.abs(width-841.89)>1||Math.abs(height-595.28)>1||page.getRotation().angle!==0)throw Error('DHL-Label-Format nicht für den Aufdruck freigegeben. Original prüfen, nicht erneut buchen.');
  page.drawText('...'+incomingTrackingNumber.slice(-5),{x:100,y:22,size:12,font});
 }
 return await doc.save();
}
