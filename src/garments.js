// Curated garments; the database owns available variants and retail prices.
export const garments=Object.freeze([
  {id:71,name:'Bella + Canvas 3001',label:'Original',description:'Lightweight, soft jersey with a side-seamed fit. 4.2 oz cotton; heather blends vary.'},
  {id:12,name:'Gildan 64000 Softstyle',label:'Soft everyday tee',description:'Soft ring-spun cotton with a regular fit. 4.5 oz fabric; Sport Grey contains polyester. White may look off-white.'},
  {id:438,name:'Gildan 5000 Classic',label:'Classic everyday tee',description:'A more structured, classic fit in heavier cotton. 5–5.3 oz fabric; Sport Grey contains polyester. White may look off-white.'}
]);
export const garmentId=row=>Number(row?.provider_product_id??71);
export const garmentFor=id=>garments.find(g=>g.id===Number(id));
export const shirtColors=Object.freeze({black:{label:'Black',hex:'#141414'},charcoal:{label:'Charcoal',hex:'#6a6967'},navy:{label:'Navy',hex:'#17263c'},white:{label:'White',hex:'#ffffff'},red:{label:'Red',hex:'#d0071e'},royal:{label:'Royal',hex:'#175ac7'},'sport-grey':{label:'Sport Grey',hex:'#c4c0be'},'forest-green':{label:'Forest Green',hex:'#1a3b23'}});
export const colorLabel=key=>shirtColors[key]?.label||key;
export const fabricColor=key=>shirtColors[key]?.hex||'#141414';
export const printInk=key=>['white','sport-grey'].includes(key)?'#111111':'#FFFFFF';
// An explicitly illustrative blank, used where an exact garment photograph is unavailable.
export function illustratedBlank(color,side='front'){
  const fill=fabricColor(color);
  const collar=side==='front'?'M149 89Q192 137 235 89':'M149 89Q192 106 235 89';
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="384" height="479" viewBox="0 0 384 479"><rect width="384" height="479" fill="#e8eee9"/><path d="M149 89L115 103 42 154 76 223 111 204 104 448Q192 459 280 448L273 204 308 223 342 154 269 103 235 89Q192 111 149 89Z" fill="${fill}" stroke="#000" stroke-opacity=".2" stroke-width="2"/><path d="${collar}" fill="none" stroke="#888" stroke-opacity=".6" stroke-width="5"/><path d="M111 204L117 139M273 204L267 139M106 438Q192 448 278 438" fill="none" stroke="#888" stroke-opacity=".35" stroke-width="2"/></svg>`);
}
export function blankImage(color,side='front',product=71){
  return Number(product)===71&&['black','charcoal','navy','white'].includes(color)?`/shirt-${color}-${side}.png`:illustratedBlank(color,side);
}
