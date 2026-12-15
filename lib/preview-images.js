import {validateWording} from '../src/design-model.js';
import {shirtColors} from '../src/garments.js';
import {cleanedPng} from './uploaded-image.js';
export function imageBlob(value,maxBytes=1600000){
  return new Blob([cleanedPng(value,maxBytes)],{type:'image/png'});
}
export function previewFields(b){if(!b||!Object.hasOwn(shirtColors,b.shirtColor)||!['Arial','Georgia','Courier New','Trebuchet MS','Verdana'].includes(b.font)||!/^#[0-9a-f]{6}$/i.test(b.accent||'')||['line1','line2'].some(k=>typeof b[k]!=='string'||Array.from(b[k]).length>32)||typeof b.symbol!=='string'||b.symbol.length>8)throw Object.assign(new Error('Choose a supported shirt design.'),{status:400});validateWording(b);if(b.personalPhotoDataUrl&&b.photoConsent!==true)throw Object.assign(new Error('Confirm photo consent before generating.'),{status:400});return b;}
