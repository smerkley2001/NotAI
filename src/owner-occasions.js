import {protectView} from './private-view.js';
import {templates,collectionPath} from './collections.js';
import {localOwnerList} from './owner-list.js';
import {shirtColors,colorLabel} from './garments.js';
import {client,login,fail,notify,requireWrites} from './member.js';
import {mountOwnerMenu} from './owner-menu.js';
import {icons} from './design-model.js';
import {iconSvg} from './icons-svg.js';
import {proofImage} from './proof.js';

const byId=id=>document.getElementById(id);
const form=byId('occasion-form'),fields=form.elements;
const builtins=[...new Set([...Object.keys(icons),'tree'])];
let collections=[],sales=[],entry=null,dirty=false,busy=false,uploading=false;
protectView(client,()=>{dirty=false;});
let replaceSymbol=null,occasionList;

const draft=()=>({id:null,slug:'',name:'',description:'',status:'draft',featured:false,colors:['#B93B42','#117957','#EFC660'],garment_colors:['black'],symbols:[{key:'heart',label:'Heart',image:null}],starters:[]});
const title=s=>s.charAt(0).toUpperCase()+s.slice(1);
const slugify=s=>s.normalize('NFKD').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,64).replace(/-$/,'');
function element(tag,text,cls){const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;}
function action(label,fn){const b=element('button',label);b.type='button';b.onclick=fn;return b;}
function inputLabel(text,value,onInput,max=80){
  const label=element('label',text),input=element('input');input.value=value;input.maxLength=max;
  input.oninput=()=>onInput(input.value);label.append(input);return label;
}
function mark(){dirty=true;byId('edit-feedback').textContent='Unsaved changes';byId('edit-feedback').className='';}
function showError(error){const feedback=byId('edit-feedback');feedback.textContent=error.message;feedback.className='occasion-invalid';}
function allowedToLeave(){return !busy&&!uploading&&(!dirty||confirm('Discard the changes to this occasion?'));}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
async function request(body,slug){
  const {data}=await client.auth.getSession();
  if(!data.session){login('/owner-occasions.html');throw Error('Sign in with your owner account.');}
  const url='/api/occasions?manage=1'+(slug?'&slug='+encodeURIComponent(slug):'');
  const response=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Occasions could not be loaded.');return result;
}
function campaignLinks(slug){
  const controls=element('div',null,'occasion-links'),link=element('a','View landing page');
  link.href=collectionPath(slug);link.target='_blank';link.rel='noopener';
  const url='https://www.notaijusti.com'+collectionPath(slug)+'?utm_medium=paid&utm_campaign='+slug;
  const copy=action('Copy ad link',async()=>{
    try{await navigator.clipboard.writeText(url);copy.textContent='Copied';setTimeout(()=>copy.textContent='Copy ad link',2200);}
    catch{const field=element('input');field.readOnly=true;field.value=url;field.setAttribute('aria-label','Campaign link');copy.replaceWith(field);field.select();}
  });
  copy.className='secondary';controls.append(link,copy);return controls;
}
function landingTemplates(){
  let panel=byId('campaign-templates');
  if(!panel){panel=element('details',null,'card');panel.id='campaign-templates';byId('occasion-list').before(panel);}
  panel.replaceChildren(element('summary','Campaign landing pages'),element('p','These starting pages are live. Publish an occasion with the same permanent link to customize a page here. Archiving the published occasion retires the page. Use the slug shown below to tag marketing expenses.','hint'));
  for(const page of templates){
    const record=collections.find(c=>c.slug===page.slug);
    if(record&&record.status!=='draft')continue;
    const row=element('div',null,'occasion-row'),edit=action('Customize '+page.name,()=>{
      if(!allowedToLeave())return;
      editCollection({...draft(),...page,starters:page.starters.map(({id,...idea})=>idea)});mark();
    });
    edit.className='secondary';row.append(element('strong',page.name+' · '+page.slug),campaignLinks(page.slug));
    if(!record)row.append(edit);else row.append(element('span','Edit the existing draft to publish changes.'));
    panel.append(row);
  }
}
function renderList(){
  landingTemplates();
  if(!occasionList){
    const list=byId('occasion-list'),filters=element('form');
    filters.setAttribute('aria-label','Filter occasions');
    filters.innerHTML='<label>Find an occasion <input type="search" name="search" maxlength="100"></label><label>Status <select name="status"><option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>';
    list.before(filters);
    const url=new URL(location.href);
    filters.elements.search.value=(url.searchParams.get('search')||'').slice(0,100);
    filters.elements.status.value=url.searchParams.get('status')||'';
    if(!filters.elements.status.value)filters.elements.status.value='';
    occasionList=localOwnerList({root:list,form:filters,noun:'occasions',label:'Occasion pages',
      defaults:{search:'',status:''},read:()=>({search:filters.elements.search.value.trim(),status:filters.elements.status.value}),
      reset:()=>filters.reset(),
      rows:()=>collections.filter(c=>(!filters.elements.status.value||c.status===filters.elements.status.value)&&(!filters.elements.search.value.trim()||[c.name,c.description,c.event_date].join(' ').toLowerCase().includes(filters.elements.search.value.trim().toLowerCase()))),
      render:renderRows});
  }
  occasionList.refresh();
}
function renderRows(rows){
  const list=byId('occasion-list');list.replaceChildren();
  for(const c of rows){
    const row=element('article',null,'occasion-row'),body=element('div'),report=sales.find(r=>r.occasion_id===c.id);
    body.append(element('strong',c.name),element('p',[title(c.status),c.event_date,c.featured?'Homepage feature':null].filter(Boolean).join(' · '),'hint'));
    const links=element('div',null,'occasion-links'),orders=element('a',(report?.orders_count||0)+' orders · '+(report?.shirts_count||0)+' shirts');
    orders.href='/owner-orders.html?payment=sales&occasion='+c.id;links.append(orders);
    if(c.status!=='draft'){const link=element('a','View collection');link.href='/occasions.html?slug='+encodeURIComponent(c.slug);links.append(link);}
    if(c.status==='published'){body.append(campaignLinks(c.slug),element('small','Campaign · '+c.slug));}
    const edit=action('Edit',async()=>{
      if(!allowedToLeave())return;
      busy=true;edit.disabled=true;edit.textContent='Loading…';byId('editor-fields').disabled=true;byId('save-occasion').disabled=true;
      try{const {occasion}=await request(null,c.slug);byId('editor-fields').disabled=false;editCollection(occasion);}
      catch(error){fail(error);}
      finally{busy=false;edit.disabled=false;edit.textContent='Edit';byId('editor-fields').disabled=false;byId('save-occasion').disabled=false;}
    });edit.className='secondary';edit.setAttribute('aria-label','Edit '+c.name);
    body.append(links);row.append(body,edit);list.append(row);
  }
}
function editCollection(data){
  entry=structuredClone(data);replaceSymbol=null;dirty=false;byId('edit-feedback').textContent='';
  byId('editor-title').textContent=entry.id?'Edit '+entry.name:'New occasion';
  fields.occasionName.value=entry.name;fields.slug.value=entry.slug;fields.slug.readOnly=!!entry.id;
  for(const k of ['description','status','event_date','featured_from','featured_to','order_from','order_to'])fields[k].value=entry[k]||'';
  fields.featured.checked=entry.featured;
  for(const checkbox of byId('garments').querySelectorAll('input'))checkbox.checked=entry.garment_colors.includes(checkbox.value);
  renderPalette();renderSymbols();renderStarters();form.hidden=false;byId('editor-title').focus();
}
function renderPalette(){
  const root=byId('palette');root.replaceChildren();
  for(const [i,color] of entry.colors.entries()){
    const wrap=element('span',null,'occasion-choice'),input=element('input');input.type='color';input.value=color;
    input.setAttribute('aria-label','Accent '+(i+1));
    input.onchange=()=>{const next=input.value.toUpperCase();
      if(entry.colors.includes(next)&&next!==color){input.value=color;showError(Error('That accent is already in the palette.'));return;}
      entry.colors[i]=next;for(const s of entry.starters)if(s.accent_color.toUpperCase()===color.toUpperCase())s.accent_color=next;
      mark();renderPalette();renderStarters();};
    const remove=action('Remove',()=>{if(entry.starters.some(s=>s.accent_color.toUpperCase()===color.toUpperCase())){showError(Error('Choose another accent for the starting designs using this color first.'));return;}
      entry.colors.splice(i,1);mark();renderPalette();renderStarters();});
    remove.setAttribute('aria-label','Remove accent '+color);wrap.append(input,remove);root.append(wrap);
  }
}
function renderSymbols(){
  const root=byId('symbols');root.replaceChildren();
  for(const [i,s] of entry.symbols.entries()){
    const row=element('div',null,'occasion-line'),pic=element('img');pic.className='occasion-image';pic.alt=s.label;
    pic.src=s.image||'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(iconSvg(s.key,'#174744'));
    const name=inputLabel('Symbol name',s.label,v=>{s.label=v;pic.alt=v;mark();renderStarters();},60);
    row.append(pic,name);
    if(s.image)row.append(action('Replace image',()=>{replaceSymbol=s;byId('upload').click();}));
    row.append(action('Remove',()=>{
      if(entry.starters.some(st=>st.icon_key===s.key)){showError(Error('Choose another symbol for the starting designs using this artwork first.'));return;}
      entry.symbols.splice(i,1);mark();renderSymbols();renderStarters();}));root.append(row);
  }
  const select=byId('builtin');select.replaceChildren();
  for(const key of builtins.filter(key=>!entry.symbols.some(s=>s.key===key)))select.add(new Option(title(key),key));
  byId('add-symbol').disabled=!select.options.length||entry.symbols.length>=12;
}
function choice(label,options,selected,change){
  const wrap=element('label',label),select=element('select');for(const [value,text] of options)select.add(new Option(text,value));select.value=selected;
  select.onchange=()=>change(select.value);wrap.append(select);return wrap;
}
function renderStarters(){
  const root=byId('starters');root.replaceChildren();
  for(const [i,s] of entry.starters.entries()){
    const panel=element('div',null,'occasion-starter'),head=element('div',null,'occasion-toolbar'),grid=element('div',null,'occasion-fields'),figure=element('div');
    head.append(element('h3','Design '+(i+1)),action('Remove design',()=>{entry.starters.splice(i,1);mark();renderStarters();}));
    function preview(){
      figure.replaceChildren();
      const symbol=entry.symbols.find(x=>x.key===s.icon_key);
      if(!symbol||!s.accent_color)return;
      try{
        const shirt=proofImage({line1:s.line1,line2:s.line2,icon_key:symbol.image?'star':symbol.key,font_key:'modern',shirt_color:entry.garment_colors[0]||'black',accent_color:s.accent_color,
          occasion:{id:entry.id||'10000000-0000-4000-8000-000000000001',version:entry.version||1,slug:entry.slug||'preview',name:entry.name||'Preview',symbol}});
        shirt.className='occasion-starter-preview';figure.append(shirt);
      }catch{figure.append(element('p','Review the text and symbol to see the print preview.','hint'));}
    }
    const update=(k,v)=>{s[k]=v;mark();preview();};
    grid.append(inputLabel('Design name',s.name,v=>update('name',v)),inputLabel('First line',s.line1,v=>update('line1',v),32),inputLabel('Second line',s.line2,v=>update('line2',v),32),
      choice('Symbol',entry.symbols.map(x=>[x.key,x.label]),s.icon_key,v=>update('icon_key',v)),choice('Accent',entry.colors.map(c=>[c,c]),s.accent_color,v=>update('accent_color',v)));
    preview();panel.append(head,grid,figure);root.append(panel);
  }
}
function addSymbol(item){if(entry.symbols.length>=12){showError(Error('Each occasion supports up to 12 symbols.'));return;}entry.symbols.push(item);mark();renderSymbols();renderStarters();}
for(const color of Object.keys(shirtColors)){
  const label=element('label',null,'check'),input=element('input');input.type='checkbox';input.value=color;
  input.onchange=()=>{entry.garment_colors=[...byId('garments').querySelectorAll(':checked')].map(c=>c.value);mark();renderStarters();};label.append(input,element('span',colorLabel(color)));byId('garments').append(label);
}
byId('add-symbol').onclick=()=>{const key=byId('builtin').value;if(key)addSymbol({key,label:title(key),image:null});};
byId('add-color').onclick=()=>{
  if(entry.colors.length>=12){showError(Error('Each occasion supports up to 12 accents.'));return;}
  let color=0x227788;while(entry.colors.includes('#'+color.toString(16).toUpperCase()))color++;
  entry.colors.push('#'+color.toString(16).toUpperCase());mark();renderPalette();renderStarters();};
byId('add-starter').onclick=()=>{
  if(!entry.symbols.length||!entry.colors.length){showError(Error('Add a symbol and accent first.'));return;}
  if(entry.starters.length>=12){showError(Error('Each occasion supports up to 12 starting designs.'));return;}
  entry.starters.push({name:'',line1:'',line2:'',icon_key:entry.symbols[0].key,accent_color:entry.colors[0]});mark();renderStarters();byId('starters').lastElementChild.querySelector('input').focus();};
async function prepareImage(file){
  if(file.size>8*1024*1024)throw Error('Choose a PNG smaller than 8 MB to import.');
  const bytes=new Uint8Array(await file.slice(0,24).arrayBuffer()),view=new DataView(bytes.buffer);
  if(bytes.length<24||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a)throw Error('Choose a PNG image.');
  const width=view.getUint32(16),height=view.getUint32(20);if(!width||!height||width*height>16000000)throw Error('Choose artwork under 16 megapixels.');
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    for(let edge=512;edge>=96;edge=Math.floor(edge*.8)){
      const ratio=Math.min(1,edge/Math.max(width,height));canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
      const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const image=canvas.toDataURL('image/png');if(image.length<=131094)return image;
    }
    throw Error('Choose a simpler symbol image.');
  }finally{bitmap.close();}
}
byId('upload').onchange=async e=>{
  const file=e.target.files[0],replacing=replaceSymbol;replaceSymbol=null;e.target.value='';if(!file)return;
  uploading=true;fields['editor-fields'].disabled=true;byId('save-occasion').disabled=true;
  try{const image=await prepareImage(file);
    if(replacing){replacing.image=image;mark();renderSymbols();renderStarters();return;}
    addSymbol({key:'art-'+crypto.randomUUID().slice(0,8),label:file.name.replace(/\.png$/i,'').slice(0,60)||'Custom artwork',image});}
  catch(error){showError(error);}finally{uploading=false;fields['editor-fields'].disabled=false;byId('save-occasion').disabled=false;}
};
byId('upload').addEventListener('cancel',()=>{replaceSymbol=null;});
fields.occasionName.oninput=()=>{if(!entry.id&&!entry.headline&&(!fields.slug.value||fields.slug.value===slugify(entry.name)))fields.slug.value=slugify(fields.occasionName.value);entry.name=fields.occasionName.value;};
form.addEventListener('input',mark);
byId('new-occasion').onclick=()=>{if(allowedToLeave())editCollection(draft());};
byId('cancel-occasion').onclick=()=>{if(allowedToLeave()){dirty=false;form.hidden=true;byId('new-occasion').focus();}};
form.onsubmit=async e=>{
  e.preventDefault();if(busy||uploading)return;
  busy=true;byId('editor-fields').disabled=true;byId('save-occasion').disabled=true;
  try{
    requireWrites();const data={...entry,name:fields.occasionName.value,slug:fields.slug.value,featured:fields.featured.checked};
    for(const k of ['description','status','event_date','featured_from','featured_to','order_from','order_to'])data[k]=fields[k].value;
    const result=await request(data);const updated=result.occasion;
    collections=[...collections.filter(c=>c.id!==updated.id),updated].sort((a,b)=>a.name.localeCompare(b.name));
    renderList();editCollection(updated);byId('edit-feedback').textContent='Saved';notify(updated.name+' saved.');
  }catch(error){showError(error);}finally{busy=false;byId('editor-fields').disabled=false;byId('save-occasion').disabled=false;}
};
try{
  const data=await request();collections=data.occasions;sales=data.sales||[];byId('occasion-content').hidden=false;mountOwnerMenu();renderList();
}catch(error){fail(error);}

