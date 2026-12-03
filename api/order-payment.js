import {tryOwnerOrderEmails} from '../lib/owner-order-email.js';
import {authenticated,checkoutOrigin,db,executionGate,gate,noStore,respondError,stripe,validUuid} from '../lib/server.js';
import {settings,readiness,orderAccess} from '../lib/shop.js';
import {availableSelection} from '../lib/checkout-selection.js';
import {checkoutSession} from '../lib/checkout-session.js';
import {inspectCheckout,recoverOrder,unpaidState} from '../lib/unpaid-order.js';
import {paymentArguments} from '../lib/payment.js';
import {ensureOrderPrintFiles} from '../lib/order-print-files.js';

const unavailable=(message,status=503)=>Object.assign(new Error(message),{status});

async function selectionFor(store,order){
  const item=await store.from('order_items').select('revision_id,variant_id,quantity,product_snapshot').eq('order_id',order.id).single();
  if(item.error||!item.data)throw unavailable('We could not load this order’s shirt. Try again or contact the shop.');
  let gift=null;
  if(order.gift_invitation_id){
    const result=await store.from('gift_invitations').select('token').eq('id',order.gift_invitation_id).eq('user_id',order.user_id).single();
    if(result.error)throw unavailable('We could not verify this gift invitation.');
    gift=result.data.token;
  }
  const {revision_id,variant_id,quantity,product_snapshot:snapshot}=item.data;
  const body={revision_id,variant_id,quantity,gift,use_credit:order.credit_minor>0};
  const row=await availableSelection(store,order.user_id,body);
  if(snapshot.color!==row.color_key||snapshot.size!==row.size_key||
    Number(snapshot.provider_product_id??71)!==Number(row.provider_product_id??71)||
    (snapshot.provider_variant_id!=null&&String(snapshot.provider_variant_id)!==String(row.provider_variant_id))||
    (snapshot.fulfillment_provider&&snapshot.fulfillment_provider!==row.fulfillment_provider)){
    throw unavailable('The supplier shirt for this order has changed. Your design is saved. Cancel this unpaid order and review a new selection.',422);
  }
  return {body,currentSubtotal:row.price_minor*quantity,style:row.provider_product_id??71};
}

function replacementPath(selection,order){
  const b=selection.body;
  const params=new URLSearchParams({revision:b.revision_id,variant:b.variant_id,quantity:String(b.quantity),style:String(selection.style),credit:String(b.use_credit),replaces:order.id});
  if(b.gift)params.set('gift',b.gift);
  return '/checkout.html?'+params;
}

export default async function handler(req,res){
  noStore(res);
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end();}
  try{
    executionGate();
    const user=await authenticated(req),input=typeof req.body==='string'?JSON.parse(req.body):req.body;
    if(!validUuid(input?.order_id)||!['status','refresh','resume','cancel','replace'].includes(input.action))throw unavailable('Choose an order and a payment action.',400);
    const store=db();
    const profile=await store.from('profiles').select('id').eq('auth_user_id',user.id).is('archived_at',null).maybeSingle();
    if(profile.error)throw unavailable('Unable to check your account.');
    if(!profile.data)throw unavailable('This order is unavailable.',404);
    const loaded=await store.from('orders').select('*').eq('id',input.order_id).eq('user_id',profile.data.id).maybeSingle();
    if(loaded.error)throw unavailable('Unable to check your order.');
    if(!loaded.data)throw unavailable('This order is unavailable.',404);
    const order=loaded.data,payments=stripe();
    const session=await inspectCheckout(store,payments,order);
    if(input.action==='refresh'){
      if(unpaidState(order,session)==='processing'&&session?.status==='complete'&&session.payment_status==='paid'){
        const args=paymentArguments({type:'checkout.session.completed',data:{object:session}},order);
        const done=await store.rpc('process_payment',{p_event:'customer_refresh_'+session.id,p_order:order.id,p_currency:session.currency.toUpperCase(),...args});
        if(done.error)throw unavailable('Payment has been received. Your order confirmation is being updated.');
        await Promise.all([tryOwnerOrderEmails(store,order.id),ensureOrderPrintFiles(store,order.id)]);
        return res.status(200).json({state:'finished'});
      }
      return res.status(200).json({state:unpaidState(order,session)});
    }
    let selection;
    const state=unpaidState(order,session);
    if(input.action==='replace'&&state==='cancelled'&&order.replacement_checkout){
      const linked=await store.from('orders').select('id').eq('replaces_order_id',order.id).eq('user_id',order.user_id).maybeSingle();
      if(linked.error)throw unavailable('Could not look up the updated order. Please retry.');
      if(linked.data)return res.status(200).json({state:'existing_replacement',id:linked.data.id});
      return res.status(200).json({state:'replacement',path:replacementPath(await selectionFor(store,order),order)});
    }
    if(['resume','replace'].includes(input.action)&&['unpaid','expired'].includes(state)){
      gate();
      const shop=await settings(store);
      if(await orderAccess(req,shop,readiness(),user)==='closed')throw unavailable('Ordering is currently closed. You can still cancel this unpaid order.');
      selection=await selectionFor(store,order);
      const oldQuote=Date.now()-Date.parse(order.created_at)>=86400000;
      if(oldQuote&&(selection.currentSubtotal!==order.subtotal_minor||shop.shipping_minor!==order.shipping_minor)){
        const quote={old_items:order.subtotal_minor,new_items:selection.currentSubtotal,old_shipping:order.shipping_minor,new_shipping:shop.shipping_minor,currency:order.currency};
        if(input.action!=='replace'||Object.keys(quote).some(k=>input.price_quote?.[k]!==quote[k]))return res.status(200).json({state:'price_changed',quote});
        const stopped=await recoverOrder({action:'replace',order,user,store,stripe:payments,session});
        if(stopped.state!=='cancelled')return res.status(200).json(stopped);
        return res.status(200).json({state:'replacement',path:replacementPath(selection,order)});
      }
      if(input.action==='replace')return res.status(200).json({state:'unpaid'});
    }
    const result=await recoverOrder({action:input.action,order,user,store,stripe:payments,session,
      verifySelection:async()=>{if(!selection)throw unavailable('Reopen the order to verify its current price.',409);},
      openSession:current=>checkoutSession({store,payments,user,body:selection.body,order:current,returnOrigin:checkoutOrigin()})
    });
    return res.status(200).json(result);
  }catch(error){respondError(res,error);}
}
