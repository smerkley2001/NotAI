import {requestFields,fields} from '../lib/request-input.js';
import {authenticated,db,executionGate,noStore,respondError} from '../lib/server.js';
import {buyerHelp} from '../lib/order-help.js';

export default async function handler(req,res){
  noStore(res);
  if(!['GET','POST'].includes(req.method))return res.status(405).end();
  try{
    executionGate();
    const user=await authenticated(req);
    const input=req.method==='POST'?requestFields(req,['order_id','previous','reason','message']):null;
    const orderId=input?input.order_id:fields(req.query,['order']).order;
    return res.status(200).json(await buyerHelp(db(),user.id,orderId,input));
  }catch(error){respondError(res,error);}
}
