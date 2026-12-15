import {matchFit} from './fit-match.js';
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

function fitFinder(root,charts,options){
  const box=document.createElement('section');box.className='fit-finder';
  box.innerHTML='<h3>Match a shirt you love</h3><p>Measure a tee laid flat, from armpit to armpit and from beside the collar to the hem. Compare all styles below.</p>'+
    '<div class="fit-measures"><label>Width<input type="number" inputmode="decimal" min="0.1" step="any" placeholder="20"></label>'+
    '<label>Length<input type="number" inputmode="decimal" min="0.1" step="any" placeholder="29"></label>'+
    '<label>Units<select><option value="1">in</option><option value="2.54">cm</option></select></label></div>';
  const [width,length]=box.querySelectorAll('input'),units=box.querySelector('select');
  const results=document.createElement('div');results.setAttribute('role','status');
  box.append(results);root.append(box);
  let previous=1;
  function suggest(){
    results.replaceChildren();
    const unit=Number(units.value),suffix=unit===1?' in':' cm';
    if(!width.value||!length.value)return;
    if(![width,length].every(input=>input.validity.valid&&Number.isFinite(input.valueAsNumber))){
      results.textContent='Enter a positive width and length.';return;
    }
    const format=n=>Number((Math.abs(n)*unit).toFixed(1));
    const diff=(n,less,more)=>format(n)===0?'same':format(n)+suffix+' '+(n<0?less:more);
    for(const g of garments){
      const rows=charts.get(g.id);
      if(!rows)continue;
      const match=matchFit(rows,width.valueAsNumber/unit,length.valueAsNumber/unit);
      if(!match)continue;
      const {best,smaller,larger,outside}=match;
      const result=document.createElement('div');result.className='fit-result';
      const title=document.createElement('strong');title.textContent=g.label+' · '+(outside?'No close fit':'Closest size '+best.row.size_key);
      const detail=document.createElement('p');
      detail.textContent=outside?'Double-check your measurements and units. The nearest size is '+best.row.size_key+'.':
        'Width '+diff(best.dw,'narrower','wider')+' · Length '+diff(best.dl,'shorter','longer');
      result.append(title,detail);
      const sizes=document.createElement('p');sizes.className='fit-neighbors';
      sizes.textContent=[smaller,best,larger].filter(Boolean).map(s=>s.row.size_key+' '+format(s.w)+' × '+format(s.l)+suffix).join(' · ');
      result.append(sizes);
      if(!outside&&options.apply){
        const use=document.createElement('button');use.type='button';use.className='secondary';
        use.textContent='Use '+g.label+' · '+best.row.size_key;
        use.onclick=()=>{if(!options.apply(best.row))detail.textContent='This option is unavailable. Check the current colors and sizes.';};
        result.append(use);
      }
      results.append(result);
    }
    if(!results.childElementCount)results.textContent='No matching measurements for this selection. See the charts below.';
    else{
      const note=document.createElement('p');note.textContent='Approximate fit'+(options.available?' in your selected color':'')+'. Compare the chart and allow for variation.';results.append(note);
    }
  }
  units.onchange=()=>{
    const next=Number(units.value);
    for(const field of [width,length])if(field.value&&field.validity.valid)field.value=String(Number((field.valueAsNumber*next/previous).toFixed(3)));
    width.placeholder=next===1?'20':'50.8';length.placeholder=next===1?'29':'73.7';
    previous=next;suggest();
  };
  width.oninput=length.oninput=suggest;
}
export async function renderSizeGuide(root,requested,options={}){
  root.textContent='Loading measurements…';
  const {data,error}=await client.from('product_variants')
    .select('id,product_name,color_key,size_key,measurements,fit_notes,provider_product_id')
    .eq('active',true).order('product_name').order('color_key');
  if(error){root.textContent='The size chart could not be loaded. Please try again.';return;}
  root.replaceChildren();
  const charts=new Map(),available=new Map();
  for(const variant of data){
    if(!Object.keys(variant.measurements||{}).length)continue;
    const id=garmentId(variant);
    if(!options.available||options.available(variant)){
      if(!available.has(id))available.set(id,[]);
      const rows=available.get(id);
      if(!rows.some(row=>row.size_key===variant.size_key))rows.push(variant);
    }
    if(!charts.has(id))charts.set(id,new Map());
    if(!charts.get(id).has(variant.size_key))charts.get(id).set(variant.size_key,variant);
  }
  if(available.size)fitFinder(root,available,options);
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

export function attachSizeGuide(links,style,backLabel,options={}){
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
      dialog.append(title,close,host);document.body.append(dialog);
      close.onclick=()=>dialog.close();
      dialog.onclose=()=>{dialog.remove();link.focus();};
      dialog.showModal();close.focus();
      renderSizeGuide(host,style.value,{...options,apply:!style.disabled&&options.apply?v=>{
        if(!options.apply(v))return false;
        dialog.close();return true;
      }:null}).catch(()=>{host.textContent='The size chart could not be loaded. Close the guide and try again.';});
    });
  }
  return refresh;
}
