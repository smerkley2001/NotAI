import {shirtPreview} from './proof.js';
import {fabricColor,colorLabel} from './garments.js';
import {inRange,occasionOrderingOpen} from './occasion-ordering.js';
import {publicOccasions,element,ideaDesign,editLink,orderingNote} from './occasion-public.js';

const slug=new URLSearchParams(location.search).get('slug'),root=document.getElementById('collection-list');
function link(label,url){
  const a=element('a',label,'secondary');a.href=url;return a;
}
function card(o,idea,index){
  const article=element('article',undefined,'occasion-card');
  if(idea)article.append(shirtPreview(ideaDesign(o,idea)));
  else {const placeholder=element('div',undefined,'occasion-cover');placeholder.append(element('span','Not AI, Just I.'),element('strong',o.name),element('small','Your own words. Your own story.'));article.append(placeholder);}
  const content=element('div',undefined,'occasion-card-copy');
  if(!slug)content.append(element('p',o.featured&&inRange(o.featured_from,o.featured_to)?'Featured collection':'Personalized collection','occasion-eyebrow'));
  content.append(element('h2',slug?idea.name:o.name));
  if(slug)content.append(element('p',[idea.line1,idea.line2].join(' / ')));
  else {if(o.description)content.append(element('p',o.description));const note=orderingNote(o);if(note)content.append(element('p',note,'occasion-order-note'));}
  const palette=element('div',undefined,'occasion-card-palette');palette.setAttribute('aria-label','Collection shirt colors');
  for(const color of o.garment_colors||[]){const dot=element('span');dot.style.backgroundColor=fabricColor(color);dot.title=colorLabel(color);dot.setAttribute('aria-label',colorLabel(color));palette.append(dot);}
  if(palette.childElementCount)content.append(palette);
  if(!slug)content.append(link('Explore '+o.name,'/occasions.html?slug='+encodeURIComponent(o.slug)));
  else if(o.status==='published')content.append(link(occasionOrderingOpen(o)?'Make this yours':'Save a design for later',editLink(o,index)));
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
    const everyday=element('article',undefined,'occasion-card');
    everyday.append(shirtPreview({line1:'Proudly human',line2:'Perfectly imperfect',font_key:'modern',icon_key:'heart',shirt_color:'black',accent_color:'#22b8ff'}));
    const copy=element('div',undefined,'occasion-card-copy');copy.append(element('p','Always available to design','occasion-eyebrow'),element('h2','Everyday Originals'),element('p','No special occasion necessary. Start with your own story.'),link('Create an everyday shirt','/'));everyday.append(copy);
    const featured=items.filter(o=>o.featured&&inRange(o.featured_from,o.featured_to));
    const others=items.filter(o=>!featured.includes(o));
    for(const o of featured)root.append(card(o,o.starters[0]));root.append(everyday);
    for(const o of others)root.append(card(o,o.starters[0]));
    if(!items.length)root.append(element('p','Seasonal collections will appear here when published.','meta'));
  }
}catch(error){root.replaceChildren(element('p',error.message,'message error'));const retry=element('button','Try again','secondary');retry.type='button';retry.onclick=()=>location.reload();root.append(retry);}
