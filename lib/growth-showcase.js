import {createHmac,timingSafeEqual} from 'node:crypto';
import {PNG} from 'pngjs';
import {validUuid} from './server.js';
export function cleanShowcase(body){
 if(body?.consent!==true||!validUuid(body.order_id))throw Object.assign(Error('Choose an eligible order and explicitly consent to public display.'),{status:400});
 const story=typeof body.story==='string'?body.story.trim():'',name=typeof body.display_name==='string'?body.display_name.trim():'';
 if(!story||Array.from(story).length>600||Array.from(name).length>60||/[\p{Cc}\p{Cf}]/u.test(name)||/[\p{Cf}]/u.test(story))throw Object.assign(Error('Enter a story of 1–600 characters and an optional name up to 60 characters.'),{status:400});
 const raw=typeof body.photo==='string'?body.photo:'';
 if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw)||raw.length>800000)throw Object.assign(Error('Choose a PNG photo under 600 KB.'),{status:400});
 try{
  const bytes=Buffer.from(raw.slice(22),'base64');
  if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR')throw Error();
  const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
  if(w<160||h<160||w>800||h>800)throw Error();
  const decoded=PNG.sync.read(bytes,{checkCRC:true});
  const encoded=PNG.sync.write(decoded,{colorType:2});
  const photo=encoded.toString('base64');
  if(photo.length>800000)throw Error();
  // Decode/re-encode on the server to remove embedded metadata and reject malformed files.
  return {order_id:body.order_id,display_name:name,story,photo_png:photo,consent_at:new Date().toISOString()};
 }catch{throw Object.assign(Error('Choose a clear photo at least 160 pixels on each side and small enough to upload.'),{status:400});}
}

// Only the authenticated photo response issues this receipt. A resubmission
// increments the version, so reviewing an earlier photo cannot approve a new one.
export function photoReceipt(ownerId,story,secret=process.env.CRON_SECRET){
 return createHmac('sha256',secret).update(['showcase-photo-v1',ownerId,story.id,story.version].join(':')).digest('hex');
}
export function reviewedPhoto(ownerId,story,receipt,secret=process.env.CRON_SECRET){
 if(typeof receipt!=='string'||!/^[a-f0-9]{64}$/.test(receipt))return false;
 return timingSafeEqual(Buffer.from(receipt),Buffer.from(photoReceipt(ownerId,story,secret)));
}
