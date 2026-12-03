import {shirtPreview} from './proof.js';
import {publicOccasions,element,ideaDesign,editLink,orderingNote} from './occasion-public.js';

const slug=new URLSearchParams(location.search).get('slug'),root=document.getElementById('collection-list');
function link(label,url){
  const a=element('a',label,'secondary');a.href=url;return a;
}
function card(o,idea,index){
  const article=element('article',undefined,'occasion-card');
  if(idea)article.append(shirtPreview(ideaDesign(o,idea)));
  const content=element('div',undefined,'occasion-card-copy');
  content.append(element('h2',slug?idea.name:o.name));
  if(slug)content.append(element('p',[idea.line1,idea.line2].join(' / ')));
  else content.append(element('p',o.description));
  if(!slug)content.append(link('Explore '+o.name,'/occasions.html?slug='+encodeURIComponent(o.slug)));
  else if(o.status==='published')content.append(link('Make this yours',editLink(o,index)));
  article.append(content);
  return article;
}
try{
  if(slug){
    document.getElementById('all-occasions').hidden=false;
    const o=await publicOccasions(slug);
    if(!o)throw new Error('This occasion is unavailable.');
    document.title=o.name+' · Not AI, Just I.';
    document.getElementById('collection-title').textContent=o.name;
    const intro=document.getElementById('collection-description');
    intro.textContent=[o.description,orderingNote(o)].filter(Boolean).join(' ');
    if(o.status==='published')intro.after(link('Start with my own words',editLink(o)));
    o.starters.forEach((idea,i)=>root.append(card(o,idea,i)));
  }else{
    const items=await publicOccasions();
    for(const o of items)root.append(card(o,o.starters[0]));
    if(!items.length)root.textContent='There are no published occasions right now.';
  }
}catch(error){root.textContent=error.message;}
