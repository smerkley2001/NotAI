import {colorLabel,fabricColor,garmentFor,illustratedBlank,shirtColors} from './garments.js';

// These original local photographs are representative model images, not
// photographs of every catalog garment. Never present a recolored image as a
// supplier photograph. The artwork and print proof are separate from this layer.
const originalColors=new Set(['black','charcoal','navy','white']);
const cache=new Map(), requests=new WeakMap();
const masks={
  front:'M145 151 C141 155 137 157 129 160 L91 181 Q76 187 69 199 L47 285 Q68 299 96 303 L103 280 C102 309 96 351 96 392 Q94 417 101 429 L112 435 Q117 447 130 452 Q180 465 230 452 L253 446 Q264 435 270 419 C278 390 278 353 275 325 L274 280 L279 301 Q310 297 335 283 L310 201 Q306 186 293 178 L226 146 C224 164 208 180 188 182 C166 184 150 172 145 151 Z',
  back:'M151 135 Q182 140 218 134 L247 147 Q282 163 296 173 Q306 185 312 211 L326 268 Q302 280 272 282 L271 267 C269 305 271 344 275 376 Q278 402 277 426 Q276 439 258 444 Q184 453 111 442 Q96 438 96 426 C101 401 100 385 98 361 Q99 316 99 280 L96 282 Q67 280 46 269 L68 195 Q74 178 83 171 Q118 151 151 135 Z'
};
function load(source){
  const image=new Image();image.src=source;
  return image.decode().then(()=>image);
}
function modelSource(color,side){
  const key=color+':'+side;
  if(cache.has(key))return cache.get(key);
  const pending=(async()=>{
    if(originalColors.has(color)){
      const source='/shirt-'+color+'-'+side+'.png';
      await load(source);
      return source;
    }
    // Reuse the white reference photo's folds and lighting; tint only the
    // garment. All processing is local, with no per-customer API calls.
    const image=await load('/shirt-white-'+side+'.png');
    if(image.naturalWidth!==384||image.naturalHeight!==479)throw Error('Unexpected reference dimensions');
    const canvas=document.createElement('canvas');
    canvas.width=384;canvas.height=479;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Canvas unavailable');
    ctx.drawImage(image,0,0);
    ctx.save();ctx.clip(new Path2D(masks[side]));
    ctx.globalCompositeOperation='multiply';
    ctx.fillStyle=fabricColor(color);
    ctx.fillRect(0,0,384,479);
    ctx.restore();
    const source=canvas.toDataURL('image/png');
    await load(source);
    return source;
  })();
  cache.set(key,pending);
  pending.catch(()=>{if(cache.get(key)===pending)cache.delete(key);});
  return pending;
}
export function preloadModel(color,side='front'){
  if(shirtColors[color]&&['front','back'].includes(side))modelSource(color,side).catch(()=>{});
}
export function setGarmentMockup(photo,{color,side='front',product=71,view='model',onKind=()=>{}}){
  side=side==='back'?'back':'front';
  color=shirtColors[color]?color:'black';
  const key=[color,side,product,view].join(':');
  const previous=requests.get(photo);
  if(previous?.key===key)return;
  const request={key};requests.set(photo,request);
  const wrap=photo.closest('.shirt-mockup');
  const name=garmentFor(product)?.name||'T-shirt';
  function show(source,kind){
    if(requests.get(photo)!==request)return;
    if(wrap)wrap.dataset.mockupKind=kind;
    photo.alt=kind==='model'
      ?'Representative model wearing a '+colorLabel(color)+' T-shirt, '+side+' view; garment fit varies by style'
      :name+' in '+colorLabel(color)+', '+side+' garment illustration';
    if(photo.getAttribute('src')!==source)photo.src=source;
    onKind(kind);
  }
  const fallback=()=>show(illustratedBlank(color,side,product),'garment');
  photo.onerror=null;
  if(view==='garment'){fallback();return;}
  // The four original colors can be shown synchronously; no flashing when
  // editing the wording. Other colors show a correct-color illustration
  // until the matching representative model has finished rendering.
  if(originalColors.has(color)){
    show('/shirt-'+color+'-'+side+'.png','model');
    photo.onerror=()=>{photo.onerror=null;fallback();};
  }else{
    fallback();
    modelSource(color,side).then(source=>{
      if(requests.get(photo)!==request)return;
      show(source,'model');
      photo.onerror=()=>{photo.onerror=null;fallback();};
    }).catch(()=>{});
  }
  preloadModel(color,side==='front'?'back':'front');
}
