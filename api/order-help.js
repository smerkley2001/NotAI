import {authenticated,db,executionGate,noStore,respondError} from '../lib/server.js';
import {buyerHelp} from '../lib/order-help.js';

export default async function handler(req,res){
  noStore(res);
  if(!['GET','POST'].includes(req.method))return res.status(405).end();
  try{
    executionGate();
    const user=await authenticated(req);
    const input=req.method==='POST'?req.body:null;
    if(req.method==='POST'&&(!input||typeof input!=='object'))return res.status(400).json({error:'Check your request.'});
    return res.status(200).json(await buyerHelp(db(),user.id,input?input.order_id:req.query.order,input));
  }catch(error){respondError(res,error);}
}
