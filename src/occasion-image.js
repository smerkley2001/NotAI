const prefix='data:image/png;base64,';
const maxBytes=96*1024;
export const maxSymbolSide=1024;

// This value is embedded in both the downloaded SVG and the production print file.
export function validateSymbolPng(image){
  const invalid=()=>new Error('Choose a static PNG up to 96 KB and 1024 pixels on each side.');
  if(typeof image!=='string'||!image.startsWith(prefix)||image.length>prefix.length+4*Math.ceil(maxBytes/3))throw invalid();
  const encoded=image.slice(prefix.length);
  if(encoded.length%4!==0||!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded))throw invalid();
  const bytes=atob(encoded);
  if(bytes.length<57||bytes.length>maxBytes||bytes.slice(0,8)!=='\x89PNG\r\n\x1a\n')throw invalid();
  const uint=offset=>bytes.charCodeAt(offset)*0x1000000+(bytes.charCodeAt(offset+1)<<16)+(bytes.charCodeAt(offset+2)<<8)+bytes.charCodeAt(offset+3);
  if(uint(8)!==13||bytes.slice(12,16)!=='IHDR'||!uint(16)||uint(16)>maxSymbolSide||!uint(20)||uint(20)>maxSymbolSide)throw invalid();
  let hasData=false;
  for(let offset=8;offset+12<=bytes.length;){
    const length=uint(offset),type=bytes.slice(offset+4,offset+8);
    offset+=length+12;
    if(offset>bytes.length||type==='acTL'||type==='fcTL'||type==='fdAT')throw invalid();
    if(type==='IDAT'&&length>0)hasData=true;
    if(type==='IEND'){
      if(length!==0||offset!==bytes.length||!hasData)throw invalid();
      return image;
    }
  }
  throw invalid();
}
