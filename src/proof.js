import {iconGroup} from './icons-svg.js';
import {icons,fonts,validateDesign} from './design-model.js';
export function escapeXml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
export function artwork(design){const d=validateDesign(design);const text=d.shirt_color==='white'?'#111111':'#FFFFFF';const font=escapeXml(fonts[d.font_key]);return `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="3600" viewBox="0 0 1000 1200"><g text-anchor="middle" font-family="${font}" fill="${text}"><text x="500" y="310" font-size="150" font-weight="bold">Not AI,</text><text x="500" y="470" font-size="150" font-weight="bold">Just <tspan fill="${d.accent_color}">I.</tspan></text><path d="M390 525h220" stroke="${d.accent_color}" stroke-width="14"/><text x="500" y="650" font-size="65" textLength="${Math.min(800,Math.max(1,Array.from(d.line1).length)*38)}" lengthAdjust="spacingAndGlyphs">${escapeXml(d.line1)}</text><text x="500" y="720" font-size="65" textLength="${Math.min(800,Math.max(1,Array.from(d.line2).length)*38)}" lengthAdjust="spacingAndGlyphs">${escapeXml(d.line2)}</text>${iconGroup(d.icon_key,d.accent_color)}</g></svg>`;}
export function proofImage(d){const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(d));img.alt=`Print proof: Not AI, Just I. ${d.line1}. ${d.line2}.`;img.className='proof-art';img.style.background=d.shirt_color==='white'?'#fff':({black:'#141414',navy:'#17263c',charcoal:'#46474a'}[d.shirt_color]);return img;}

export function shirtPreview(design){
  const d=validateDesign(design);
  const wrap=document.createElement('div');
  wrap.className='design-preview shirt-mockup';
  const photo=new Image(384,479);
  photo.className='shirt-photo';
  photo.src=`/shirt-${d.shirt_color}-front.png`;
  photo.alt=`${d.shirt_color} shirt design`;
  const art=new Image();
  art.className='mockup-art';
  art.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(d));
  art.alt=`Not AI, Just I. ${d.line1}. ${d.line2}.`;
  wrap.append(photo,art);
  return wrap;
}
