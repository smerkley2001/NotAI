import {inspirationCategories,searchInspiration} from './inspiration-data.js';
import {publicOccasions,editLink,orderingNote} from './occasion-public.js';
import {shirtPreview} from './proof.js';
import {measure} from './growth-client.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export function mountInspiration({read,apply,customWords}){
 const dialog=document.getElementById('inspiration-dialog'),open=document.getElementById('browse-inspiration');
 const category=document.getElementById('inspiration-category'),query=document.getElementById('inspiration-search'),host=document.getElementById('inspiration-results');
 const collections=document.getElementById('inspiration-collections'),count=document.getElementById('inspiration-count');
 for(const name of inspirationCategories)category.add(new Option(name,name));
 let page=1,timer,loaded=false;
 function draw(){
  const ideas=searchInspiration(category.value,query.value),d=read();
  const limit=page*8;host.replaceChildren();count.textContent=ideas.length+' ideas · choose a starting point';
  for(const idea of ideas.slice(0,limit)){
   const c=el('article',undefined,'inspiration-card');
   const sample={...d,occasion:null,line1:idea.line1,line2:idea.line2,icon_key:idea.icon_key};
   c.append(shirtPreview(sample),el('small',idea.category,'meta'),el('h3',idea.name),el('p',idea.line1+' '+idea.line2));
   const b=el('button','Use this idea','secondary');b.type='button';b.setAttribute('aria-label','Use idea: '+idea.name);
   b.onclick=()=>{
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
   // Existing owner-configured collections with no order dates can serve as evergreen themes.
   for(const o of rows.filter(o=>!o.order_from&&!o.order_to)){
    const a=el('a','Explore '+o.name,'secondary');a.href=editLink(o);collections.append(a);
   }
   collections.hidden=!collections.childElementCount;
  }catch{loaded=false;collections.hidden=true;}
 }
 open.onclick=()=>{page=1;draw();dialog.showModal();query.focus();loadCollections();};
 document.getElementById('close-inspiration').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{clearTimeout(timer);});
}
