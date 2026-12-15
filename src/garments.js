// Curated garments; the database owns available variants and retail prices.
export const garments=Object.freeze([
  {id:71,name:'Bella + Canvas 3001',label:'The Original',fit:'Lightweight · Modern fit',description:'Lightweight, soft jersey with a side-seamed fit. 4.2 oz cotton; heather blends vary.'},
  {id:12,name:'Gildan 64000 Softstyle',label:'The Soft Everyday',fit:'Soft · Regular fit',description:'Soft ring-spun cotton with a regular fit. 4.5 oz fabric; Sport Grey contains polyester. White may look off-white.'},
  {id:438,name:'Gildan 5000 Classic',label:'The Classic',fit:'Heavier · Traditional fit',description:'A more structured, classic fit in heavier cotton. 5–5.3 oz fabric; Sport Grey contains polyester. White may look off-white.'}
]);
export const garmentId=row=>Number(row?.provider_product_id??71);
export const garmentFor=id=>garments.find(g=>g.id===Number(id));
export const shirtColors=Object.freeze({black:{label:'Black',hex:'#141414'},charcoal:{label:'Charcoal',hex:'#6a6967'},navy:{label:'Navy',hex:'#17263c'},white:{label:'White',hex:'#ffffff'},red:{label:'Red',hex:'#d0071e'},royal:{label:'Royal',hex:'#175ac7'},'sport-grey':{label:'Sport Grey',hex:'#c4c0be'},'forest-green':{label:'Forest Green',hex:'#1a3b23'}});
export const colorLabel=key=>shirtColors[key]?.label||key;
export const fabricColor=key=>shirtColors[key]?.hex||'#141414';
export const printInk=key=>['white','sport-grey'].includes(key)?'#111111':'#FFFFFF';
// An explicitly illustrative blank, used where an exact garment photograph is unavailable.
export function illustratedBlank(color,side='front',product=71){
  const fill=fabricColor(color);
  // Consistent garment-only illustrations; these are not fit measurements.
  const body=Number(product)===438
    ?'M149 89L113 102 35 153 71 226 108 208 101 448Q192 458 283 448L276 208 313 226 349 153 271 102 235 89Q192 111 149 89Z'
    :Number(product)===12
      ?'M149 89L115 103 42 154 76 223 111 204 107 448Q192 459 277 448L273 204 308 223 342 154 269 103 235 89Q192 111 149 89Z'
      :'M149 89L115 103 42 154 76 223 111 204 109 325 104 448Q192 459 280 448L275 325 273 204 308 223 342 154 269 103 235 89Q192 111 149 89Z';
  const collar=side==='front'?'M149 89Q192 137 235 89':'M149 89Q192 106 235 89';
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="384" height="479" viewBox="0 0 384 479"><defs><linearGradient id="paper" x2="0" y2="1"><stop stop-color="#f4f4f0"/><stop offset="1" stop-color="#e0e4df"/></linearGradient><linearGradient id="fabric" x1="0" x2="1"><stop stop-color="#000" stop-opacity=".12"/><stop offset=".28" stop-color="#fff" stop-opacity=".08"/><stop offset=".68" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#000" stop-opacity=".17"/></linearGradient><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#26352c" flood-opacity=".17"/></filter></defs><rect width="384" height="479" fill="url(#paper)"/><path d="${body}" fill="${fill}" stroke="#111" stroke-opacity=".24" filter="url(#shadow)"/><path d="${body}" fill="url(#fabric)"/><path d="${collar}" fill="none" stroke="#111" stroke-opacity=".24" stroke-width="6"/><path d="M111 204L117 139M273 204L267 139M106 438Q192 448 278 438" fill="none" stroke="#111" stroke-opacity=".19" stroke-width="1.6"/><path d="M48 159L81 219M336 159L303 219" stroke="#fff" stroke-opacity=".17" fill="none" stroke-width="2"/></svg>`);
}
export function blankImage(color,side='front',product=71){
  return Number(product)===71&&['black','charcoal','navy','white'].includes(color)?`/shirt-${color}-${side}.png`:illustratedBlank(color,side,product);
}
