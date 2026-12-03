import {garmentFor,colorLabel} from './garments.js';
import {shirtSizes} from './design-model.js';

// A saved preference describes a choice. Only the live catalog establishes availability.
export function garmentChoice(row={},params=new URLSearchParams()){
  const style=garmentFor(params.get('style'))||garmentFor(row.preferred_style);
  const size=shirtSizes.includes(params.get('size'))?params.get('size'):row.preferred_size;
  return {...(style?{preferred_style:style.id}:{}),...(shirtSizes.includes(size)?{preferred_size:size}:{})};
}

export function choiceLabel(choice,color){
  return [garmentFor(choice.preferred_style)?.name,colorLabel(color),choice.preferred_size&&'Size '+choice.preferred_size].filter(Boolean).join(' · ');
}
