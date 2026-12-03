import {garments,garmentId,garmentFor} from './garments.js';
import {client} from './member.js';
import {compareVariantSizes} from './design-model.js';



function cell(row, tag, text, scope){
  const element=document.createElement(tag);
  element.textContent=text;
  if(scope)element.scope=scope;
  row.append(element);
}

function showChart(root,variants){
  const first=variants[0];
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

export async function renderSizeGuide(root,requested){
  root.textContent='Loading measurements…';
  const {data,error}=await client.from('product_variants')
    .select('product_name,color_key,size_key,measurements,fit_notes,provider_product_id')
    .eq('active',true).order('product_name').order('color_key');
  if(error){root.textContent='The size chart could not be loaded. Please try again.';return;}
  root.replaceChildren();
  const charts=new Map();
  for(const variant of data){
    if(!Object.keys(variant.measurements||{}).length)continue;
    const id=garmentId(variant);
    if(!charts.has(id))charts.set(id,new Map());
    if(!charts.get(id).has(variant.size_key))charts.get(id).set(variant.size_key,variant);
  }
  const picker=document.createElement('select'),label=document.createElement('label');
  picker.id='size-guide-style';label.htmlFor=picker.id;label.textContent='Shirt style';
  picker.add(new Option('All shirt styles',''));
  for(const garment of garments)if(data.some(v=>garmentId(v)===garment.id)||garment.id===Number(requested))picker.add(new Option(garment.name,String(garment.id)));
  root.append(label,picker);
  const results=document.createElement('div');root.append(results);
  function show(){
    results.replaceChildren();
    for(const [id,rows] of charts)if(!picker.value||id===Number(picker.value))showChart(results,[...rows.values()]);
    if(!results.childElementCount)results.textContent='Size measurements are currently unavailable for this selection.';
  }
  if(garmentFor(requested))picker.value=String(requested);
  picker.onchange=show;show();
}

export function attachSizeGuide(links,style,backLabel){
  const refresh=()=>{for(const link of links)link.href='/sizes.html?style='+encodeURIComponent(style.value);};
  refresh();style.addEventListener('change',refresh);
  for(const link of links){
    link.removeAttribute('target');link.removeAttribute('aria-label');
    link.setAttribute('aria-haspopup','dialog');
    link.addEventListener('click',event=>{
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      const dialog=document.createElement('dialog');dialog.className='fit-dialog';
      const title=document.createElement('h2');title.id='fit-dialog-heading';title.textContent='Size and fit guide';
      dialog.setAttribute('aria-labelledby',title.id);
      const close=document.createElement('button');close.type='button';close.className='secondary';close.textContent=backLabel;
      const host=document.createElement('div');
      const hint=document.createElement('p');hint.textContent='Lay a shirt flat. Measure the width between the underarm seams and the length from beside the collar to the hem.';
      dialog.append(title,close,hint,host);document.body.append(dialog);
      close.onclick=()=>dialog.close();
      dialog.onclose=()=>{dialog.remove();link.focus();};
      dialog.showModal();close.focus();
      renderSizeGuide(host,style.value).catch(()=>{host.textContent='The size chart could not be loaded. Close the guide and try again.';});
    });
  }
  return refresh;
}
