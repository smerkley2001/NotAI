import {timingSafeEqual} from 'node:crypto';
import {costs,issue,providerPayload} from './printful.js';

const tasks='/v2/order-estimation-tasks';
const taskId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validFor=15*60*1000;

// V2 prices the same physical layers in inches. Only the estimate API is called here.
function estimateItems(plan,links){
  return plan.units.map(unit=>({
    source:'catalog',catalog_variant_id:unit.variant,quantity:1,
    placements:['front','back'].map(side=>{
      const p=unit.positions[side],dpi=p.width/10;
      return {placement:side,technique:'dtg',layers:[{type:'file',url:links.get(unit[side].storage_path),
        position:{width:p.width/dpi,height:p.height/dpi,top:p.top/dpi,left:p.left/dpi}}]};
    })
  }));
}

export async function estimateCost(provider,plan,links,ticket){
  let task;
  if(ticket!=null){
    const {id,expires,signature}=ticket;
    if(!taskId.test(id)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+validFor||
       typeof signature!=='string'||!/^[0-9a-f]{64}$/.test(signature)||
       !timingSafeEqual(Buffer.from(signature),Buffer.from(provider.signEstimate(plan.hash,id,expires)))){
      throw issue('This price check expired or the order changed. Request a fresh estimate.');
    }
    task=await provider.call('GET',tasks+'?id='+id);
    if(task?.id!==id)throw issue('Printful returned a different price check. Request a fresh estimate.');
  }else{
    const result=await provider.call('POST','/orders/estimate-costs',providerPayload(plan,links));
    try{return {cost:costs(result?.costs)};}
    catch(error){if(error.code!=='incomplete_cost')throw error;}
    task=await provider.call('POST',tasks,{recipient:plan.recipient,order_items:estimateItems(plan,links)});
    if(!taskId.test(task?.id))throw issue('Printful could not start a price check. Request a fresh estimate.');
    const expires=Date.now()+validFor;
    ticket={id:task.id,expires,signature:provider.signEstimate(plan.hash,task.id,expires)};
  }
  if(task.status==='completed')return {cost:costs(task.costs)};
  if(task.status==='pending'||task.status==='calculating')return {pending:true,estimate_ticket:ticket};
  throw issue('Printful could not calculate this order. Check the delivery address and variant, then request a fresh estimate.');
}
