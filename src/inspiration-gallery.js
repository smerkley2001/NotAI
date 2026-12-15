import {inspirationCategories,searchInspiration} from './inspiration-data.js';
import {publicOccasions} from './occasion-public.js';
import {shirtPreview} from './proof.js';
import {ideaForEditor} from './occasion-editor.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export function mountInspiration({read,useIdea}){
 const dialog=document.getElementById('inspiration-dialog'),open=document.getElementById('browse-inspiration');
 const category=document.getElementById('inspiration-category'),query=document.getElementById('inspiration-search'),host=document.getElementById('inspiration-results');
 const count=document.getElementById('inspiration-count'),list=host.parentElement,close=document.getElementById('close-inspiration');
 for(const name of inspirationCategories)category.add(new Option(name,name));
 let page=1,timer,loaded=false,ownerIdeas=[];
 function draw(append=false){
  const term=query.value.trim().toLowerCase(),selected=category.value;
  const ideas=[...searchInspiration(selected.startsWith('collection:')?'__none__':selected,term),...ownerIdeas.filter(i=>(!selected||selected==='collection:'+i.collection.slug)&&(!term||[i.collection.name,i.name,i.line1,i.line2].join(' ').toLowerCase().includes(term)))],d=read();
  const limit=page*8,start=append?host.childElementCount:0;
  if(!append){host.replaceChildren();list.scrollTop=0;}
  count.textContent=ideas.length+(ideas.length===1?' idea':' ideas')+' · Edit any wording';
  for(const idea of ideas.slice(start,limit)){
   const c=el('article',undefined,'inspiration-card');
   const sample=ideaForEditor(d,idea,idea.collection);
   c.append(shirtPreview(sample),el('small',idea.category,'meta'),el('h3',idea.name),el('p',idea.line1+' '+idea.line2));
   const b=el('button','Use this idea','secondary');b.type='button';b.setAttribute('aria-label','Use idea: '+idea.name);
   b.onclick=()=>{
     if(!useIdea(idea.collection,idea))return;
     dialog.close();
     document.getElementById('l1').focus();
   };
   c.append(b);host.append(c);
  }
  if(!ideas.length)host.append(el('p','No ideas match. Try another category or search.','empty'));
  if(append)host.children[start]?.querySelector('button')?.focus();
  document.getElementById('inspiration-more').hidden=ideas.length<=limit;
 }
 category.onchange=()=>{page=1;draw();};
 query.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;draw();},180);};
 document.getElementById('inspiration-more').onclick=()=>{page++;draw(true);};
 async function loadCollections(){
  if(loaded)return;loaded=true;
  try{
   const rows=await publicOccasions();
   const evergreen=rows.filter(o=>!o.order_from&&!o.order_to&&o.status==='published');
   // Reuse the owner's existing published collection records, including their custom symbols.
   const full=await Promise.allSettled(evergreen.slice(0,12).map(o=>publicOccasions(o.slug)));
   ownerIdeas=[];
   for(const r of full){if(r.status!=='fulfilled'||r.value.status!=='published')continue;const o=r.value;
    category.add(new Option(o.name,'collection:'+o.slug));
    for(const idea of o.starters)ownerIdeas.push({...idea,category:o.name,collection:o});
   }
   if(dialog.open&&ownerIdeas.length){
     const index=[...host.querySelectorAll('button')].indexOf(document.activeElement),top=list.scrollTop;
     draw();
     if(index>=0)host.querySelectorAll('button')[index]?.focus({preventScroll:true});
     list.scrollTop=top;
   }
  }catch{loaded=false;}
 }
 open.onclick=()=>{page=1;draw();dialog.showModal();(matchMedia('(max-width:700px), (max-height:520px), (pointer:coarse)').matches?close:query).focus();loadCollections();};
 close.onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{clearTimeout(timer);});
}
