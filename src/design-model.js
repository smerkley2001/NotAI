import {shirtColors} from './garments.js';
import {validateSymbolPng} from './occasion-image.js';
export const icons={soccer:'⚽',volleyball:'🏐',basketball:'🏀',guitar:'🎸',art:'🎨',paw:'🐾',books:'📚',star:'⭐',heart:'❤️',gaming:'🎮',tree:'\u{1f384}'};
export const fonts={modern:'Arial',classic:'Georgia','tech-mono':'Courier New',friendly:'Trebuchet MS',clean:'Verdana'};
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const shirtSizes=Object.freeze(['XS','S','M','L','XL','2XL','3XL','4XL','5XL']);
const sizeRanks=new Map(shirtSizes.map((size,index)=>[size,index]));
export function compareVariantSizes(a,b){
  return (sizeRanks.get(a.size_key)??shirtSizes.length)-(sizeRanks.get(b.size_key)??shirtSizes.length)
    || a.size_key.localeCompare(b.size_key);
}
export function validateDesign(d){
 if(!d||typeof d!=='object')throw new Error('Invalid design.');
 for(const k of ['line1','line2'])if(typeof d[k]!=='string'||Array.from(d[k]).length>32)throw new Error('Each line can have up to 32 characters.');
 if(!Object.hasOwn(icons,d.icon_key)||!Object.hasOwn(fonts,d.font_key)||!Object.hasOwn(shirtColors,d.shirt_color)||!/^#[0-9a-f]{6}$/i.test(d.accent_color))throw new Error('Choose a supported font, symbol, and shirt color.');
 const design=Object.fromEntries(['line1','line2','icon_key','font_key','shirt_color','accent_color'].map(k=>[k,d[k]]));
 if(d.occasion!=null)design.occasion=validateOccasion(d.occasion,d.icon_key);
 return design;
}
function validateOccasion(value,iconKey){
  if(!uuidPattern.test(value?.id)||!Number.isSafeInteger(value.version)||value.version<1||
     typeof value.name!=='string'||!value.name.trim()||value.name.length>120||
     typeof value.slug!=='string'||value.slug.length>100||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug)){
    throw new Error('Choose a saved occasion.');
  }
  const occasion={id:value.id,version:value.version,slug:value.slug,name:value.name};
  if(value.symbol!=null){
    const {key,label,image}=value.symbol;
    if(typeof key!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(key)||typeof label!=='string'||!label.trim()||label.length>100){
      throw new Error('Choose an occasion symbol.');
    }
    if(image==null){
      if(!Object.hasOwn(icons,key)||key!==iconKey)throw new Error('Choose a matching occasion symbol.');
    }else if(iconKey!=='star')throw new Error('Choose a matching occasion image.');
    occasion.symbol={key,label,image:image==null?null:validateSymbolPng(image)};
  }
  return occasion;
}
// Preserve international lettering and punctuation. A mark by itself has no base glyph.
export function visibleText(value){
 return typeof value==='string'&&!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value)
   && /[^\p{Z}\p{M}\p{C}]/u.test(value);
}
export function lineProblem(line,first){
 if(line===''&&!first)return '';
 if(!visibleText(line))return first?'Enter a visible first line without hidden formatting.':'Enter visible text without hidden formatting or clear this optional line.';
 return '';
}
export function validateWording(design){
 const message=lineProblem(design.line1,true)||lineProblem(design.line2,false);
 if(message)throw Object.assign(Error(message),{status:400});
}
export function validateName(name){
 if(!visibleText(name)||Array.from(name.trim()).length>120)throw new Error('Give your design a visible name without hidden formatting (up to 120 characters).');
 return name.trim();
}
export function money(amount,currency='USD'){return new Intl.NumberFormat('en-US',{style:'currency',currency}).format(Number(amount)/100);}
