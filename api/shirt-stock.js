import {db,noStore,respondError} from '../lib/server.js';
import {checkStock,stockFields} from '../lib/shirt-stock.js';

export default async function handler(req,res){
  noStore(res);
  if(req.method!=='GET')return res.status(405).end();
  try{
    let query=db().from('product_variants').select(stockFields).eq('active',true);
    if(req.query?.color)query=query.eq('color_key',String(req.query.color));
    if(req.query?.product)query=query.eq('provider_product_id',Number(req.query.product));
    // Only check the displayed color. Checkout still verifies its exact variant afresh.
    if(!req.query?.color)query=query.eq('color_key','black');
    const {data,error}=await query;
    if(error)throw error;
    const stock=data.length?await checkStock(data):{};
    if(Object.values(stock).every(state=>state!=='unknown')){
      res.setHeader('Cache-Control','public, max-age=0, s-maxage=60');
    }
    return res.status(200).json({stock});
  }catch{
    respondError(res,{status:503,message:'Shirt availability could not be loaded. Please try again in a moment.'});
  }
}
