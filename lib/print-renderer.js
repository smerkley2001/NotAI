import {Resvg} from '@resvg/resvg-js';
import {artwork} from '../src/proof.js';
import {validateDesign} from '../src/design-model.js';
import {validatePrintText} from '../src/print-lettering.js';
import {shirtTokenPattern} from '../src/qr.js';
import {backArtwork,printSpec} from '../src/back-artwork.js';
export {printSpec};
export const rendererVersion='notai-print-v4';
export const supportedRenderers=new Set(['notai-print-v1','notai-print-v2','notai-print-v3',rendererVersion]);
export function validatePrintableDesign(value){const d=validateDesign(value);validatePrintText(d);return d;}
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(type,data){const name=Buffer.from(type);const out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);name.copy(out,4);data.copy(out,8);out.writeUInt32BE(crc32(Buffer.concat([name,data])),out.length-4);return out;}
export function printPng(svg) {
  const rendered=new Resvg(svg,{font:{loadSystemFonts:false}});
  if(rendered.width!==printSpec.width_px||rendered.height!==printSpec.height_px)throw new Error('Unexpected print dimensions.');
  const png=rendered.render().asPng();
  const density=Buffer.alloc(9);density.writeUInt32BE(Math.round(printSpec.dpi/0.0254),0);density.writeUInt32BE(Math.round(printSpec.dpi/0.0254),4);density[8]=1;
  const parts=[png.subarray(0,8)];
  for(let i=8;i<png.length;){const length=png.readUInt32BE(i)+12,type=png.toString('ascii',i+4,i+8);if(!['sRGB','pHYs','iCCP','gAMA'].includes(type))parts.push(png.subarray(i,i+length));if(type==='IHDR')parts.push(chunk('sRGB',Buffer.from([0])),chunk('pHYs',density));i+=length;}
  return Buffer.concat(parts);
}
export function renderFront(design,version=rendererVersion){const d=validatePrintableDesign(design),svg=artwork(d,{legacy:version==='notai-print-v1',legacySymbols:version!==rendererVersion});return {svg:Buffer.from(svg),png:printPng(svg)};}
export function renderBack(design,token,version=rendererVersion,code=null){
  if(!shirtTokenPattern.test(token))throw new Error('Invalid shirt token');
  const d=validatePrintableDesign(design);
  const svg=backArtwork(d,token,{legacy:version==='notai-print-v1',shortAddress:['notai-print-v3',rendererVersion].includes(version),code});
  return {svg:Buffer.from(svg),png:printPng(svg)};
}
