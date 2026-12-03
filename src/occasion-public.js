import {icons} from './design-model.js';
import {centralDay,occasionOrderingOpen} from './occasion-ordering.js';
export async function publicOccasions(slug){
  const response=await fetch('/api/occasions'+(slug?'?slug='+encodeURIComponent(slug):''));
  if(!response.ok)throw new Error(response.status===404?'This occasion is unavailable.':'Occasions could not be loaded. Try again in a moment.');
  const data=await response.json();
  return slug?data.occasion:data.occasions;
}
export function occasionSnapshot(o,symbol){
  const snapshot={id:o.id,version:o.version,slug:o.slug,name:o.name};
  if(symbol?.image)snapshot.symbol={key:symbol.key,label:symbol.label,image:symbol.image};
  return snapshot;
}
export function ideaDesign(o,idea){
  const symbol=o.symbols?.find(s=>s.key===idea.icon_key);
  return {line1:idea.line1,line2:idea.line2,font_key:'modern',accent_color:idea.accent_color||o.colors[0]||'#22b8ff',
    shirt_color:o.garment_colors[0]||'black',icon_key:symbol?.image?'star':Object.hasOwn(icons,idea.icon_key)?idea.icon_key:'star',
    occasion:occasionSnapshot(o,symbol)};
}
export function element(tag,text,cls){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
export function editLink(o,index){
  const query=new URLSearchParams({occasion:o.slug});
  if(Number.isInteger(index))query.set('idea',index);
  return '/?'+query;
}
export function orderingNote(o){
  if(o.status==='archived')return 'This collection is archived.';
  if(occasionOrderingOpen(o))return '';
  const date=value=>new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
  return o.order_from&&centralDay()<o.order_from?'Ordering opens '+date(o.order_from)+'.':'Ordering for this collection has ended.';
}
