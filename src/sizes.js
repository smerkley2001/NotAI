import {garments,garmentId,garmentFor} from './garments.js';
import {client} from './member.js';
import {compareVariantSizes} from './design-model.js';

const root=document.getElementById('size-charts');

function cell(row, tag, text, scope){
  const element=document.createElement(tag);
  element.textContent=text;
  if(scope)element.scope=scope;
  row.append(element);
}

function showChart(variants){
  const first=variants[0];
  const color=first.color_key.charAt(0).toUpperCase()+first.color_key.slice(1);
  const title=garmentFor(garmentId(first))?.name||first.product_name;
  const section=document.createElement('section');
  section.className='card';section.dataset.style=String(garmentId(first));
  const heading=document.createElement('h2');
  heading.textContent=title;
  const table=document.createElement('table');
  table.setAttribute('aria-label',title+' garment measurements');
  const header=table.createTHead().insertRow();
  const metrics=[...new Set(variants.flatMap(v=>Object.keys(v.measurements)))];
  cell(header,'th','Size','col');
  for(const metric of metrics)cell(header,'th',metric,'col');
  const body=table.createTBody();
  const notes=new Map();
  for(const variant of variants.sort(compareVariantSizes)){
    const row=body.insertRow();
    cell(row,'th',variant.size_key,'row');
    for(const metric of metrics)cell(row,'td',variant.measurements[metric]??'—');
    if(variant.fit_notes){
      if(!notes.has(variant.fit_notes))notes.set(variant.fit_notes,[]);
      notes.get(variant.fit_notes).push(variant.size_key);
    }
  }
  section.append(heading,table);
  for(const [note,sizes] of notes){
    const paragraph=document.createElement('p');
    paragraph.textContent=sizes.length===variants.length?note:sizes.join(', ')+' · '+note;
    section.append(paragraph);
  }
  root.append(section);
}

const {data,error}=await client.from('product_variants')
  .select('product_name,color_key,size_key,measurements,fit_notes,provider_product_id')
  .eq('active',true).order('product_name').order('color_key');
if(error){
  root.textContent='The size chart could not be loaded. Please try again.';
}else{
  const charts=new Map();
  for(const variant of data){
    if(!Object.keys(variant.measurements||{}).length)continue;
    const key=JSON.stringify([garmentId(variant),variant.product_name]);
    if(!charts.has(key))charts.set(key,[]);
    if(!charts.get(key).some(v=>v.size_key===variant.size_key))charts.get(key).push(variant);
  }
  const picker=document.createElement('select');picker.id='size-guide-style';const label=document.createElement('label');label.htmlFor=picker.id;label.textContent='Shirt style';picker.add(new Option('All shirt styles',''));
  for(const garment of garments)if(data.some(v=>garmentId(v)===garment.id))picker.add(new Option(garment.name,String(garment.id)));
  root.before(label,picker);
  for(const variants of charts.values())showChart(variants);
  const filter=()=>{for(const section of root.children)section.hidden=!!picker.value&&section.dataset.style!==picker.value;};
  const requested=new URLSearchParams(location.search).get('style');if(garmentFor(requested))picker.value=requested;
  picker.onchange=filter;filter();
  if(!charts.size)root.textContent='Size measurements are currently unavailable.';
}
