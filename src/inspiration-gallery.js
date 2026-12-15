import {inspirationCategories,searchInspiration} from './inspiration-data.js';
import {publicOccasions,ideaDesign,orderingNote} from './occasion-public.js';
import {shirtPreview} from './proof.js';
import {measure} from './growth-client.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export function mountInspiration({read,apply,customWords,chooseCollection}){
 const dialog=document.getElementById('inspiration-dialog'),open=document.getElementById('browse-inspiration');
 const category=document.getElementById('inspiration-category'),query=document.getElementById('inspiration-search'),host=document.getElementById('inspiration-results');
 const collections=document.getElementById('inspiration-collections'),count=document.getElementById('inspiration-count');
 for(const name of inspirationCategories)category.add(new Option(name,name));
 let page=1,timer,loaded=false,ownerIdeas=[];
 function draw(){
  const term=query.value.trim().toLowerCase(),selected=category.value;
  const ideas=[...searchInspiration(selected.startsWith('collection:')?'__none__':selected,term),...ownerIdeas.filter(i=>(!selected||selected==='collection:'+i.collection.slug)&&(!term||[i.collection.name,i.name,i.line1,i.line2].join(' ').toLowerCase().includes(term)))],d=read();
  const limit=page*8;host.replaceChildren();count.textContent=ideas.length+' ideas · choose a starting point';
  for(const idea of ideas.slice(0,limit)){
   const c=el('article',undefined,'inspiration-card');
   const sample=idea.collection?{...ideaDesign(idea.collection,idea),preferred_style:d.preferred_style}:{...d,occasion:null,line1:idea.line1,line2:idea.line2,icon_key:idea.icon_key};
   c.append(shirtPreview(sample),el('small',idea.category,'meta'),el('h3',idea.name),el('p',idea.line1+' '+idea.line2));
   const b=el('button','Use this idea','secondary');b.type='button';b.setAttribute('aria-label','Use idea: '+idea.name);
   b.onclick=async()=>{
     if(idea.collection){b.disabled=true;try{if(!await chooseCollection(idea.collection.slug,idea.index))return;measure('idea_used');measure('personalized');dialog.close();document.getElementById('l1').focus({preventScroll:true});}catch(e){count.textContent=e.message;}finally{b.disabled=false;}return;}
     if(customWords()&&(d.line1!==idea.line1||d.line2!==idea.line2)&&!confirm('Replace your two lines and symbol with this idea? Your shirt, font and accent color stay the same.'))return;
     const now=read(),occasion=now.occasion?{...now.occasion}:null;if(occasion)delete occasion.symbol;
     apply({...now,line1:idea.line1,line2:idea.line2,icon_key:idea.icon_key,occasion});
     measure('idea_used');measure('design_started');measure('personalized');
     dialog.close();document.getElementById('l1').focus({preventScroll:true});
   };
   c.append(b);host.append(c);
  }
  if(!ideas.length)host.append(el('p','No ideas match. Try another category or search.','empty'));
  document.getElementById('inspiration-more').hidden=ideas.length<=limit;
 }
 category.onchange=()=>{page=1;draw();};
 query.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;draw();},180);};
 document.getElementById('inspiration-more').onclick=()=>{page++;draw();};
 async function loadCollections(){
  if(loaded)return;loaded=true;
  try{
   const rows=await publicOccasions();collections.replaceChildren();
   const evergreen=rows.filter(o=>!o.order_from&&!o.order_to&&o.status==='published');
   // Reuse the owner's existing published collection records, including their custom symbols.
   const full=await Promise.allSettled(evergreen.slice(0,12).map(o=>publicOccasions(o.slug)));
   ownerIdeas=[];
   for(const r of full){if(r.status!=='fulfilled'||r.value.status!=='published')continue;const o=r.value;
    category.add(new Option(o.name,'collection:'+o.slug));
    for(const [index,idea] of o.starters.entries())ownerIdeas.push({...idea,category:o.name,collection:o,index});
   }
   if(ownerIdeas.length){collections.append(el('p','Shop collections are managed through the existing Occasions settings.','meta'));collections.hidden=false;}
   if(dialog.open)draw();
  }catch{loaded=false;collections.hidden=true;}
 }
 open.onclick=()=>{page=1;draw();dialog.showModal();query.focus();loadCollections();};
 document.getElementById('close-inspiration').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{clearTimeout(timer);});
}
