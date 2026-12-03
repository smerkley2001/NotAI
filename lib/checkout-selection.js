import {occasionOrderingOpen} from '../src/occasion-ordering.js';
import {requireStock,stockFields} from './shirt-stock.js';
import {validatePrintableDesign} from './print-renderer.js';

export async function availableSelection(store,profileId,b){
 const saved=await store.from('design_revisions').select('line1,line2,font_key,icon_key,accent_color,shirt_color,occasion').eq('id',b.revision_id).eq('user_id',profileId).single();
 if(saved.error)throw Object.assign(new Error('Choose your own saved design first.'),{status:400});
 validatePrintableDesign(saved.data);
 if(saved.data.occasion){
   const lookup=await store.from('occasions').select('status,name,order_from,order_to,garment_colors').eq('id',saved.data.occasion.id).maybeSingle();
   if(lookup.error)throw Object.assign(new Error('We could not check this occasion. Please try again.'),{status:503});
   const occasion=lookup.data;
   if(!occasionOrderingOpen(occasion))
     throw Object.assign(new Error('Ordering is closed for this occasion. Your design is saved.'),{status:422});
   if(!occasion.garment_colors.includes(saved.data.shirt_color))throw Object.assign(new Error('This garment color is unavailable for this occasion. Review another color before ordering.'),{status:422});
 }
 const variant=await store.from('product_variants').select(stockFields+',price_minor').eq('id',b.variant_id).eq('active',true).maybeSingle();
 if(variant.error)throw Object.assign(new Error('We could not load your shirt selection. Please try again.'),{status:503});
 if(!variant.data||variant.data.color_key!==saved.data.shirt_color)throw Object.assign(new Error('This size and color are no longer offered for your saved design. Return to the size choices to select another.'),{status:422});
 await requireStock(variant.data,{gift:!!b.gift});
 return variant.data;
}
