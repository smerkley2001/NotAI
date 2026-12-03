import {printfulClient,placements} from '../lib/printful.js';

// Read-only supplier evidence. No orders, files, or store products are created.
export async function verifyShirtStyles(provider=printfulClient()){
  const products=await provider.call('GET','/products');
  for(const model of ['3001','64000','5000']){
    const product=products.find(p=>p.model===model);
    if(!product)throw new Error('Printful shirt model unavailable: '+model);
    const id=product.id;
    const [catalog,areas,sizes]=await Promise.all([
      provider.call('GET','/products/'+id),
      provider.call('GET','/mockup-generator/printfiles/'+id+'?technique=DTG'),
      provider.call('GET','/products/'+id+'/sizes?unit=inches')
    ]);
    console.log('NOTAI_STYLE_PRODUCT '+JSON.stringify({id,model,currency:catalog.product.currency,files:catalog.product.files?.filter(f=>['front','back','default'].includes(f.id)),description:catalog.product.description}));
    for(const table of sizes.size_tables||[])for(const measurement of table.measurements||[]){
      console.log('NOTAI_STYLE_SIZE '+JSON.stringify({id,type:table.type,unit:table.unit,measurement}));
    }
    for(const color of ['Black','Navy','White','Charcoal','Red','Royal','Sport Grey','Forest Green']){
      const variants=catalog.variants.filter(v=>v.color===color).map(v=>{
        let print=false;try{placements(areas,v.id);print=true;}catch{}
        return {id:v.id,size:v.size,color:v.color,color_code:v.color_code,price:v.price,print,stock:v.availability_status?.find(r=>r.region==='US')?.status,image:v.image};
      });
      console.log('NOTAI_STYLE_VARIANTS '+JSON.stringify({id,color,variants}));
    }
  }
}
