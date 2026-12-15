import {colorLabel,fabricColor,garmentFor,illustratedBlank,shirtColors} from './garments.js';

// These original local photographs are representative model images, not
// photographs of every catalog garment. Never present a recolored image as a
// supplier photograph. The artwork and print proof are separate from this layer.
const originalColors=new Set(['black','charcoal','navy','white']);
const cache=new Map(), requests=new WeakMap();
export function modelUrl(color,side){
  return originalColors.has(color)?'/shirt-'+color+'-'+side+'.png':'/assets/garments/'+color+'-'+side+'.png';
}
function load(source){
  const image=new Image();image.src=source;
  return image.decode().then(()=>source);
}
function modelSource(color,side){
  const key=color+':'+side;
  if(cache.has(key))return cache.get(key);
  const pending=load(modelUrl(color,side));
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
  // The four original colors can be shown synchronously. Other colors show
  // a correct-color illustration until their pre-rendered photo is loaded.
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
