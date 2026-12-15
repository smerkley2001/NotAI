import {validateWording} from './design-model.js';
import opentype from 'opentype.js';
import data from './print-font-data.js';
const cache=new Map();
function font(key,weight) {
  const id=key+weight;
  if(!cache.has(id)) {
    const binary=atob(data[key][weight]);
    const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
    cache.set(id,opentype.parse(bytes.buffer));
  }
  return cache.get(id);
}
export function unsupportedCharacters(line,key){
  const face=font(key,400);
  return [...new Set(Array.from(String(line).normalize('NFC')).filter(c=>/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(c)||!face.charToGlyphIndex(c)))];
}
export function validatePrintText(design){
  for(const line of [design.line1,design.line2]){
    if(unsupportedCharacters(line,design.font_key).length)throw Object.assign(new Error('Some characters cannot be printed in this typeface. Change the highlighted text and review your shirt again.'),{status:400});
  }
  validateWording(design);
}
// Text becomes vector outlines; no system fonts, network fonts, or XML text layout.
export function lettering(text,{key='modern',weight=400,size=65,x=500,y,width,maxWidth,fill='#FFFFFF',anchor='middle'}={}) {
  if(typeof fill!=='string'||!/^#[\da-f]{6}$/i.test(fill))throw Error('Choose a valid ink color.');
  const value=String(text).normalize('NFC');
  if(!value.trim())return '';
  const face=font(key,weight),advance=face.getAdvanceWidth(value,size);
  const scale=width&&advance?width/advance:maxWidth&&advance?Math.min(1,maxWidth/advance):1;
  const left=anchor==='middle'?x-advance*scale/2:x;
  const path=face.getPath(value,0,0,size).toPathData(3);
  return `<path fill="${fill}" transform="translate(${left} ${y}) scale(${scale} ${maxWidth?scale:1})" d="${path}"/>`;
}
export function textWidth(text,key,weight,size){return font(key,weight).getAdvanceWidth(text,size);}
