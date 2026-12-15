import {templates,campaignDesign} from './collections.js';
import {icons} from './design-model.js';
import {iconNode} from './icons-svg.js';
import {inRange} from './occasion-ordering.js';
import {publicOccasions,occasionSnapshot,ideaDesign,element,orderingNote} from './occasion-public.js';

function permitted(o,color){return !o||!o.garment_colors.length||o.garment_colors.includes(color);}

// Cards and the editor must resolve the same artwork, collection and garment.
export function ideaForEditor(d,idea,o){
  if(!o)return {...d,occasion:null,line1:idea.line1,line2:idea.line2,icon_key:idea.icon_key};
  const suggested=ideaDesign(o,idea);
  return {...d,...suggested,font_key:d.font_key,shirt_color:permitted(o,d.shirt_color)?d.shirt_color:suggested.shirt_color};
}

export function occasionEditor({read,change,edited,customWords,onIdea}){
  const byId=id=>document.getElementById(id);
  const select=byId('occasion-select'),ideas=byId('occasion-ideas'),style=byId('occasion-style');
  const features=byId('featured-occasions'),hint=byId('occasion-description');
  const incoming=new URLSearchParams(location.search);
  let published=[];
  const details=new Map();
  let selectionRequest=0;
  async function loadCollection(summary){
    if(!summary)return;
    if(!details.has(summary.id)){
      const full=await publicOccasions(summary.slug);
      if(full.status!=='published')throw new Error('This collection is no longer available.');
      details.set(summary.id,full);
    }
    return details.get(summary.id);
  }
  async function choose(summary,after){
    const request=++selectionRequest;
    try{
      const full=await loadCollection(summary);
      if(request!==selectionRequest)return;
      if(selectOccasion(full))after?.(full);
      render();
    }catch(error){
      if(request!==selectionRequest)return;
      render();hint.hidden=false;hint.textContent=error.message;
    }
  }
  function button(label,action,cls){
    const b=element('button',label,cls);b.type='button';b.onclick=action;return b;
  }
  function selectOccasion(o){
    let d=read();
    if(d.occasion?.id===o?.id)return true;
    if((d.occasion?.symbol||d.icon_key==='tree')&&d.occasion?.id!==o?.id){
      if(!confirm('Switch collections and replace this occasion symbol with a star? Your words will stay.'))return false;
      d={...d,icon_key:'star'};
    }
    if(!permitted(o,d.shirt_color)){
      const color=o.garment_colors[0];
      if(!confirm('This collection uses '+o.garment_colors.join(', ')+'. Switch the shirt to '+color+' and keep your wording?'))return false;
      d={...d,shirt_color:color};
    }
    change({...d,occasion:o?occasionSnapshot(o):null});
    return true;
  }
  function useIdea(o,idea,exact=false){
    const d=read(),next=exact?(o?ideaDesign(o,idea):campaignDesign(idea)):ideaForEditor(d,idea,o);
    const words=customWords()&&(d.line1!==next.line1||d.line2!==next.line2);
    const symbol=d.occasion?.symbol?.image!==next.occasion?.symbol?.image||
      (d.icon_key!==next.icon_key&&(d.icon_key!=='soccer'||customWords()));
    const changes=[];
    if(words)changes.push('replace your wording');
    if(symbol)changes.push('change your symbol');
    if(d.occasion&&d.occasion.id!==o?.id)changes.push('leave '+d.occasion.name);
    if(d.shirt_color!==next.shirt_color)changes.push('switch the shirt to '+next.shirt_color);
    if(exact&&d.font_key!==next.font_key)changes.push('change your font');
    if(exact&&d.accent_color!==next.accent_color)changes.push('change your accent color');
    if(changes.length&&(!exact||edited())){
      const last=changes.pop();
      const detail=changes.length?changes.join(', ')+' and '+last:last;
      if(!confirm('Use this idea? This will '+detail+'.'))return false;
    }
    selectionRequest++;
    if(o)details.set(o.id,o);
    change(next);
    const index=o?.starters.findIndex(s=>s===idea||s.name===idea.name&&s.line1===idea.line1&&s.line2===idea.line2);
    onIdea(o&&index>=0?'c:'+o.slug+':'+o.version+':'+(index+1):idea.id);
    return true;
  }
  function render(){
    const d=read(),saved=d.occasion,o=details.get(saved?.id);
    const active=document.activeElement;
    const focusKey=(ideas.contains(active)||style.contains(active))&&active.dataset.choice;
    if(saved?.symbol?.image){const selected=document.querySelector('#icons .selected');selected?.classList.remove('selected');selected?.setAttribute('aria-pressed','false');}
    select.querySelector('[data-historical]')?.remove();
    if(saved&&!published.some(p=>p.id===saved.id)){
      const old=new Option(saved.name+' (saved design)',saved.id);old.dataset.historical='';select.add(old);
    }
    select.value=saved?.id||'';
    hint.textContent=o?[o.description,orderingNote(o)].filter(Boolean).join(' '):saved?'Your saved occasion artwork.':'';
    hint.hidden=!hint.textContent;
    byId('everyday-starters').hidden=!!saved;
    ideas.replaceChildren();style.replaceChildren();
    for(const b of document.querySelectorAll('#shirts .shirt')){
      const garment=b.dataset.color||b.getAttribute('aria-label').split(' ')[0].toLowerCase();
      b.dataset.occasionUnavailable=String(!permitted(o,garment));
      b.disabled=b.dataset.occasionUnavailable==='true'||b.dataset.catalogUnavailable==='true';
      b.title=b.disabled?'Unavailable for this shirt style'+(o?' or '+o.name:''):'';
    }
    window.dispatchEvent(new Event('notai:palette'));
    if(!o)return;
    for(const [i,idea] of o.starters.entries()){
      const b=button('',()=>useIdea(o,idea),'occasion-idea');
      b.dataset.choice='idea-'+i;
      b.append(element('strong',idea.name),element('span',[idea.line1,idea.line2].filter(Boolean).join(' / ')));ideas.append(b);
    }
    if(ideas.childElementCount)ideas.append(button('Write my own words',()=>byId('l1').focus(),'occasion-own'));
    if(o.colors.length){
      const palette=element('div',undefined,'occasion-palette');
      for(const color of o.colors){
        const b=button('',()=>change({...read(),accent_color:color}));b.setAttribute('aria-label','Use accent '+color);
        b.dataset.choice='accent-'+color;b.title=color;b.style.backgroundColor=color;b.setAttribute('aria-pressed',String(color.toLowerCase()===d.accent_color.toLowerCase()));palette.append(b);
      }
      style.append(element('p',o.name+' colors','occasion-label'),palette);
    }
    if(o.symbols.length){
      const symbols=element('div',undefined,'occasion-symbols');
      for(const s of o.symbols){
        if(!s.image&&!Object.hasOwn(icons,s.key))continue;
        const b=button('',()=>change({...read(),icon_key:s.image?'star':s.key,occasion:occasionSnapshot(o,s)}));
        b.dataset.choice='symbol-'+s.key;
        b.setAttribute('aria-pressed',String(s.image?d.occasion?.symbol?.key===s.key:!d.occasion?.symbol?.image&&d.icon_key===s.key));
        if(s.image){const img=new Image();img.alt='';img.src=s.image;b.append(img);}
        else{b.replaceChildren(iconNode(s.key,d.accent_color));}
        b.append(element('span',s.label));symbols.append(b);
      }
      if(symbols.childElementCount)style.append(element('p',o.name+' symbols','occasion-label'),symbols);
    }
    if(focusKey)document.querySelector('[data-choice="'+CSS.escape(focusKey)+'"]')?.focus({preventScroll:true});
  }
  select.onchange=()=>{
    const o=published.find(p=>p.id===select.value);
    choose(o);
  };
  async function init(){
    try{
      if(incoming.has('collection')&&!incoming.has('occasion')){
        const page=templates.find(t=>t.slug===incoming.get('collection')),i=incoming.get('idea');
        const clean=new URL(location.href);clean.searchParams.delete('collection');clean.searchParams.delete('idea');
        window.history.replaceState(window.history.state,'',clean);
        if(page&&/^\d+$/.test(i)&&page.starters[Number(i)])useIdea(null,page.starters[Number(i)],true);
      }
      published=await publicOccasions();
      const saved=published.find(p=>p.id===read().occasion?.id);
      if(saved)await loadCollection(saved);
      for(const o of published)select.add(new Option(o.name,o.id));
      for(const featured of published.filter(o=>o.featured&&inRange(o.featured_from,o.featured_to))){
        const seasonal=button('',()=>choose(featured,()=>{
            byId('occasion-controls').scrollIntoView({block:'start'});
            select.focus({preventScroll:true});
        }),'occasion-feature');
        seasonal.setAttribute('aria-label','Design for '+featured.name);
        const symbolKey=featured.starters[0]?.icon_key;
        if(Object.hasOwn(icons,symbolKey)){
          const mark=element('span',undefined,'occasion-feature-symbol');mark.setAttribute('aria-hidden','true');
          mark.replaceChildren(iconNode(symbolKey));
          seasonal.append(mark);
        }
        const copy=element('span',undefined,'occasion-feature-copy');copy.append(element('strong',featured.name));seasonal.append(copy);features.append(seasonal);
      }
      render();
      const slug=incoming.get('occasion');
      if(!slug)return;
      const cleaned=new URL(location.href);
      cleaned.searchParams.delete('occasion');cleaned.searchParams.delete('idea');cleaned.searchParams.delete('edition');
      window.history.replaceState(window.history.state,'',cleaned.pathname+cleaned.search+cleaned.hash);
      const found=published.find(o=>o.slug===slug);
      if(!found){hint.hidden=false;hint.textContent='This occasion is no longer available to start. Your design is here.';return;}
      const i=incoming.get('idea');
      if(i!==null&&/^\d+$/.test(i)){
        const request=++selectionRequest,full=await loadCollection(found);
        if(request!==selectionRequest)return;
        if(incoming.has('edition')&&String(full.version)!==incoming.get('edition')){
          hint.hidden=false;hint.textContent='This collection changed. Open it again to choose a current design.';return;
        }
        if(full.starters[Number(i)]){useIdea(full,full.starters[Number(i)],incoming.has('edition'));return;}
        hint.hidden=false;hint.textContent='That idea is no longer available. Your design is unchanged.';return;
      }
      if(edited()&&read().occasion?.id!==found.id&&!confirm('Use '+found.name+' with your current design? Cancel to continue your existing design.'))return;
      await choose(found);
    }catch{
      if(incoming.has('occasion')){hint.hidden=false;hint.textContent='Could not load this occasion. Refresh to try again. Your design is safe.';}
    }
  }
  return {init,render,useIdea};
}
