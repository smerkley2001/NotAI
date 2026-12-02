import {db,noStore,respondError} from '../lib/server.js';
import {checkStock,stockFields} from '../lib/shirt-stock.js';

export default async function handler(req,res){
  noStore(res);
  if(req.method!=='GET')return res.status(405).end();
  try{
    const {data,error}=await db().from('product_variants').select(stockFields).eq('active',true);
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
