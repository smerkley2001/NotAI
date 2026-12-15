import {stockInput} from '../lib/request-input.js';
import {db,noStore,respondError} from '../lib/server.js';
import {reviewStock,stockFields} from '../lib/shirt-stock.js';

export default async function handler(req,res){
  noStore(res);
  if(req.method!=='GET')return res.status(405).end();
  try{
    const {color='black',product,variant}=stockInput(req.query||{});
    let query=db().from('product_variants').select(stockFields).eq('active',true).eq('color_key',color);
    if(product)query=query.eq('provider_product_id',Number(product));
    // Checkout still verifies the exact variant afresh.
    const {data,error}=await query;
    if(error)throw error;
    const selected=data.find(row=>row.id===variant);
    const stock=data.length?await reviewStock(data,selected?.id):{};
    if(Object.values(stock).every(state=>state!=='unknown')){
      res.setHeader('Cache-Control','public, max-age=0, s-maxage=15');
    }
    return res.status(200).json({stock});
  }catch(error){
    if(error.status===400)return respondError(res,error);
    respondError(res,{status:503,message:'Shirt availability could not be loaded. Please try again in a moment.'});
  }
}
