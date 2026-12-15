import {cleanedPng} from './uploaded-image.js';
import {validateSymbolPng} from '../src/occasion-image.js';

export function validateUploadedSymbol(image){
  validateSymbolPng(image);
  const png=cleanedPng(image,96*1024);
  return validateSymbolPng('data:image/png;base64,'+png.toString('base64'));
}
