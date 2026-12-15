import {fonts,icons,validateWording} from '../src/design-model.js';
import {shirtColors} from '../src/garments.js';
import {cleanedPng} from './uploaded-image.js';
export function imageBlob(value,maxBytes=1600000){
  return new Blob([cleanedPng(value,maxBytes)],{type:'image/png'});
}
export function previewFields(b){
  if(!b||typeof b.shirtColor!=='string'||!Object.hasOwn(shirtColors,b.shirtColor)||
     !Object.values(fonts).includes(b.font)||typeof b.accent!=='string'||!/^#[0-9a-f]{6}$/i.test(b.accent)||
     ['line1','line2'].some(k=>typeof b[k]!=='string'||Array.from(b[k]).length>32)||
     !Object.values(icons).includes(b.symbol)||typeof b.artworkDataUrl!=='string'||
     (b.personalPhotoDataUrl!=null&&typeof b.personalPhotoDataUrl!=='string')||
     (b.baseImageDataUrl!=null&&typeof b.baseImageDataUrl!=='string')||
     (b.photoConsent!=null&&typeof b.photoConsent!=='boolean')){
    throw Object.assign(Error('Choose a supported shirt design.'),{status:400});
  }
  validateWording(b);
  if(b.personalPhotoDataUrl&&b.photoConsent!==true)throw Object.assign(Error('Confirm photo consent before generating.'),{status:400});
  return b;
}
