import {Resvg} from '@resvg/resvg-js';
import {validateSymbolPng} from '../src/occasion-image.js';

// Decode with the same rasterizer used for fulfillment before publishing an owner's image.
export function validateUploadedSymbol(image){
  validateSymbolPng(image);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="256" height="256"><image width="256" height="256" xlink:href="'+image+'"/></svg>';
  const {pixels}=new Resvg(svg,{font:{loadSystemFonts:false}}).render();
  for(let index=3;index<pixels.length;index+=4)if(pixels[index]>0)return image;
  throw new Error('The PNG has no printable pixels. Choose a visible image.');
}
