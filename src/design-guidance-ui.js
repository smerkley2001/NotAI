import {designGuidance} from './design-quality.js';
import {textWidth} from './print-lettering.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export function mountDesignGuidance({read,apply}){
 const host=document.getElementById('design-guidance');let last='',timer;
 function update(){
  const d=read(),g=designGuidance(d,textWidth);
  const key=JSON.stringify([d.shirt_color,d.accent_color,g.lowContrast,g.lines.map(x=>[x.line,Math.round(x.scale*100)]),!!d.occasion?.symbol?.image]);
  if(key===last)return;last=key;host.replaceChildren();
  if(!g.lowContrast&&!g.lines.length){host.hidden=true;return;}
  host.hidden=false;host.append(el('h3','A little design guidance'));
  if(g.lowContrast){
   host.append(el('p','Your accent may be hard to see on this shirt color. Try a higher-contrast accent, or keep your choice.'));
   const row=el('div',undefined,'guidance-colors');
   for(const color of g.suggestions){
    const b=el('button','', 'secondary');b.type='button';b.setAttribute('aria-label','Use higher contrast accent '+color);b.title=color;
    const dot=el('span');dot.style.backgroundColor=color;b.append(dot,el('small',color));b.onclick=()=>apply({...read(),accent_color:color});row.append(b);
   }
   if(row.childElementCount)host.append(row);
   if(d.occasion?.symbol?.image)host.append(el('p','Uploaded occasion artwork retains its own colors. Check the exact print proof.','meta'));
  }
  for(const line of g.lines)host.append(el('p','Line '+line.line+' is scaled to fit the print width. Shorter wording may look larger and easier to read.'));
  host.append(el('p','Suggestions are optional. Print color and readability can differ from a screen preview.','meta'));
 }
 window.addEventListener('notai:design-changed',()=>{clearTimeout(timer);timer=setTimeout(update,120);});
 update();
}

export function showReviewGuidance(container,design){
  let note=container.querySelector('.accent-warning');
  if(!designGuidance(design,textWidth).lowContrast){note?.remove();return;}
  if(!note){
    note=el('span','The accent may be hard to see on this shirt. Check the print proof. You can edit the color or keep your choice.','message accent-warning');
    container.append(note);
  }
}
