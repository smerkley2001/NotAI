import {Resvg} from '@resvg/resvg-js';
import {PNG} from 'pngjs';

const invalid=()=>Object.assign(Error('Choose a readable, static photo or artwork.'),{status:400});
const large=()=>Object.assign(Error('The image is too large. Choose a smaller photo.'),{status:413});

function bounds(width,height){
  if(!width||!height)throw invalid();
  if(width>3072||height>3072||width*height>4000000)throw large();
}

// Check the whole chunk layout before the decoder allocates a pixel buffer.
function decodePng(bytes){
  if(bytes.length<57||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
    bytes.readUInt32BE(8)!==13||bytes.toString('latin1',12,16)!=='IHDR')throw invalid();
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  bounds(width,height);
  let complete=false;
  for(let offset=8;offset+12<=bytes.length;){
    const size=bytes.readUInt32BE(offset),type=bytes.toString('latin1',offset+4,offset+8);
    if((offset!==8&&type==='IHDR')||['acTL','fcTL','fdAT'].includes(type))throw invalid();
    offset+=size+12;
    if(type==='IEND'){complete=!size&&offset===bytes.length;break;}
  }
  if(!complete)throw invalid();
  const decoded=PNG.sync.read(bytes,{checkCRC:true});
  if(decoded.width!==width||decoded.height!==height)throw invalid();
  return {width,height,data:decoded.data};
}

// The browser normalizes personal photos (including WebP) to baseline JPEG.
// Bound the frame before rendering. Only the newly encoded pixels leave the server.
function decodeJpeg(bytes){
  if(bytes.length<16||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9)throw invalid();
  let width,height,scanned=false;
  for(let offset=2;offset+4<bytes.length;){
    if(bytes[offset++]!==255)throw invalid();
    while(bytes[offset]===255)offset++;
    const marker=bytes[offset++],size=bytes.readUInt16BE(offset);
    if(size<2||offset+size>bytes.length)throw invalid();
    if(marker===0xda){scanned=true;break;}
    if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){
      if(width||![0xc0,0xc1,0xc2].includes(marker)||size<8)throw invalid();
      height=bytes.readUInt16BE(offset+3);width=bytes.readUInt16BE(offset+5);
      bounds(width,height);
    }
    offset+=size;
  }
  if(!width||!scanned)throw invalid();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+width+'" height="'+height+'"><image width="'+width+'" height="'+height+'" xlink:href="data:image/jpeg;base64,'+bytes.toString('base64')+'"/></svg>';
  const pixels=new Resvg(svg,{font:{loadSystemFonts:false}}).render().pixels;
  if(pixels.length!==width*height*4||pixels[3]!==255)throw invalid();
  return {width,height,data:pixels};
}

export function cleanedPng(value,maxBytes){
  if(typeof value!=='string')throw invalid();
  if(value.length>4*Math.ceil(maxBytes/3)+24)throw large();
  const match=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match||match[2].length%4!==0)throw invalid();
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length>maxBytes)throw large();
  let image;
  try{
    image=match[1]==='png'?decodePng(bytes):decodeJpeg(bytes);
  }catch(error){throw error.status===413?large():invalid();}
  for(let i=3;i<image.data.length;i+=4){
    if(image.data[i])return PNG.sync.write(image);
  }
  throw Object.assign(Error('The image has no printable pixels. Choose a visible image.'),{status:400});
}
