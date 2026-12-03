import {printfulClient,placements} from '../lib/printful.js';
// Read-only catalog evidence for enabling additional storefront colors.
export async function verifyShirtColors(provider=printfulClient()){
  const [catalog,areas]=await Promise.all([provider.call('GET','/products/71'),provider.call('GET','/mockup-generator/printfiles/71?technique=DTG')]);
  const colors=['Navy','White','Charcoal'];
  const sizes=['XS','S','M','L','XL','2XL'];
  for(const color of colors){
    const variants=catalog.variants.filter(v=>v.color===color&&sizes.includes(v.size));
    const rows=variants.map(v=>{let print=false;try{placements(areas,v.id);print=true;}catch{}return {id:v.id,size:v.size,print,stock:v.availability_status?.find(r=>r.region==='US')?.status};});
    console.log('NOTAI_COLOR_CATALOG '+JSON.stringify({color,product:catalog.product.id,variants:rows}));
  }
}
