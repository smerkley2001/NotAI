import {printInk,fabricColor} from './garments.js';
import {setGarmentMockup} from './garment-mockup.js';
import {backArtwork} from './back-artwork.js';
import {iconGroup} from './icons-svg.js';
import {icons,fonts,validateDesign} from './design-model.js';
import {lettering,textWidth} from './print-lettering.js';
export function escapeXml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
export const rendererVersion='notai-print-v4';
export const supportedRenderers=new Set(['notai-print-v1','notai-print-v2','notai-print-v3',rendererVersion]);
export function frontArtwork(design,version=rendererVersion){
  if(!supportedRenderers.has(version))throw new Error('Preview unavailable.');
  return artwork(design,{legacy:version==='notai-print-v1',legacySymbols:version!==rendererVersion});
}
export function artwork(design,{legacy=false,legacySymbols=legacy}={}){
  const d=validateDesign(design),ink=printInk(d.shirt_color);
  const key=d.font_key,headline={key,weight:700,size:150,fill:ink};
  const start=500-textWidth('Just I.',key,700,150)/2;
  const line=(value,y)=>lettering(value,{key,size:65,y,fill:ink,...(legacy?{width:Math.min(800,Math.max(1,Array.from(value).length)*38)}:{maxWidth:800})});
  const uploaded=d.occasion?.symbol?.image;
  const symbol=uploaded?`<image xmlns:xlink="http://www.w3.org/1999/xlink" x="445" y="770" width="110" height="110" preserveAspectRatio="xMidYMid meet" xlink:href="${uploaded}"/>`:iconGroup(d.icon_key,d.accent_color,{legacy:legacySymbols});
  return `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="3600" viewBox="0 0 1000 1200"><title>${escapeXml('Not AI, Just I. '+d.line1+' '+d.line2)}</title>`+
    lettering('Not AI,',{...headline,y:310})+
    lettering('Just ',{...headline,x:start,y:470,anchor:'start'})+
    lettering('I.',{...headline,x:start+textWidth('Just ',key,700,150),y:470,anchor:'start',fill:d.accent_color})+
    `<path d="M390 525h220" stroke="${d.accent_color}" stroke-width="14"/>`+
    line(d.line1,650)+line(d.line2,720)+symbol+'</svg>';
}
export function proofImage(d){const img=new Image();img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(d));img.alt=`Print proof: Not AI, Just I. ${d.line1}. ${d.line2}.`;img.className='proof-art';img.style.background=fabricColor(d.shirt_color);return img;}

// Reusable display-only mockup. The proof and production artwork remain canonical.
export function updateShirtPreview(wrap,design,{side=wrap.dataset.side||'front',view='model',artSrc,version=rendererVersion}={}){
  const d=validateDesign(design);
  side=side==='back'?'back':'front';
  wrap.dataset.side=side;
  const photo=wrap.querySelector('.shirt-photo'),art=wrap.querySelector('.mockup-art');
  const source=artSrc||'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(side==='front'?frontArtwork(d,version):backArtwork(d));
  if(art.getAttribute('src')!==source)art.src=source;
  art.alt=side==='front'?('Not AI, Just I. '+d.line1+'. '+d.line2):'Back artwork. A unique QR is assigned when ordered.';
  setGarmentMockup(photo,{color:d.shirt_color,side,product:design.preferred_style??71,view});
  wrap.setAttribute('aria-label','Illustrative shirt design mockup, '+side);
  return wrap;
}
export function shirtPreview(design,options={}){
  const wrap=document.createElement('div');wrap.className='design-preview shirt-mockup';
  const photo=new Image(384,479);photo.className='shirt-photo';photo.decoding='async';
  const art=new Image();art.className='mockup-art';art.decoding='async';
  wrap.append(photo,art);
  return updateShirtPreview(wrap,design,options);
}
export function shirtPreviewPair(design){
  const pair=document.createElement('div');pair.className='garment-pair';
  for(const side of ['front','back']){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent=side==='front'?'Front':'Back';
    figure.append(shirtPreview(design,{side}),caption);pair.append(figure);
  }
  return pair;
}
