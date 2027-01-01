import {paymentClearOfDisputes} from './disputes.js';
import {garmentFor} from '../src/garments.js';
import {printBucket} from './order-print-files.js';
import {issue,externalId,recipientFrom,placements,orderFingerprint,providerPayload,costs,verifyIdentity,verifyDraft} from './printful.js';
import {estimateCost} from './printful-estimate.js';
import {garmentLayouts} from './printful-layout.js';
import {trackPrintfulAttempt} from './printful-errors.js';

export async function checked(query){
  const {data,error}=await query;
  if(error)throw error;
  return data;
}
const sideNames=['front','back'];
async function archivedOrder(store,id){
  const [order,items,files]=await Promise.all([
    checked(store.from('orders').select('id,order_number,shipping_address,currency,total_minor,payment_status,fulfillment_status,refunded_minor,stripe_payment_intent').eq('id',id).single()),
    checked(store.from('order_items').select('id,quantity,product_snapshot,shirts(id,unit_number)').eq('order_id',id).order('id')),
    checked(store.from('order_print_files').select('shirt_id,side,storage_path,sha256,width_px,height_px,dpi').eq('order_id',id).eq('format','png'))
  ]);
  if(order.payment_status!=='paid'||order.fulfillment_status==='cancelled')throw issue('Open a paid order to see its archived artwork.');
  const units=[];
  for(const item of items){
    const snapshot=item.product_snapshot,variant=Number(snapshot.provider_variant_id);
    if(item.shirts.length!==item.quantity)throw issue('This order is missing its saved shirt information.');
    for(const shirt of item.shirts.sort((a,b)=>a.unit_number-b.unit_number)){
      const unit={id:shirt.id,number:shirt.unit_number,product:snapshot.product_name,productId:Number(snapshot.provider_product_id??71),size:snapshot.size,color:snapshot.color,variant,provider:snapshot.fulfillment_provider};
      for(const side of sideNames){
        const file=files.find(f=>f.shirt_id===shirt.id&&f.side===side);
        if(!file||file.width_px!==3000||file.height_px!==3600||file.dpi!==300||!file.storage_path.startsWith(id+'/'+item.id+'/'))throw issue('Both saved print files must be ready for every shirt.');
        unit[side]=file;
      }
      units.push(unit);
    }
  }
  if(!units.length||units.length>10||files.length!==2*units.length)throw issue('The print archive is incomplete.');
  return {order,units};
}
async function loadPlan(store,provider,id){
  const {order,units}=await archivedOrder(store,id);
  const catalogs=new Map();
  for(const productId of new Set(units.map(u=>u.productId))){
    if(!garmentFor(productId))throw issue('This garment is not supported for Printful fulfillment.');
    const catalog=await provider.call('GET','/mockup-generator/printfiles/'+productId+'?technique=DTG');
    if(catalog.product_id!==productId)throw issue('The Printful garment could not be verified.');
    catalogs.set(productId,catalog);
  }
  if(order.refunded_minor!==0||order.fulfillment_status!=='unfulfilled'||order.currency!=='USD')throw issue('Only a fully paid, unfulfilled order can be submitted.');
  for(const unit of units){
    if(unit.provider!=='Printful'||!Number.isSafeInteger(unit.variant)||unit.variant<=0)throw issue('This order is missing its saved Printful size.');
    unit.positions=placements(catalogs.get(unit.productId),unit.variant);
  }
  const plan={order,recipient:recipientFrom(order),units};
  plan.hash=orderFingerprint(plan);
  return plan;
}
async function fileLinks(store,plan,seconds){
  const paths=[...new Set(plan.units.flatMap(u=>sideNames.map(s=>u[s].storage_path)))];
  const data=await checked(store.storage.from(printBucket).createSignedUrls(paths,seconds));
  const links=new Map(data.filter(row=>row.signedUrl&&!row.error).map(row=>[row.path,row.signedUrl]));
  if(!paths.every(p=>links.has(p)))throw issue('A private print file could not be opened.',503);
  return links;
}
async function transition(store,fn,params,message){
  const {data,error}=await store.rpc(fn,params);
  if(error)throw issue(message);
  return data;
}
const lookup=(provider,id)=>provider.call('GET','/orders/@'+externalId(id),undefined,{allowMissing:true});
const acceptedStatuses=new Set(['inreview','pending','inprocess','partial','fulfilled']);
function proofUnits(plan,links){
  return plan.units.map(u=>({id:u.id,product:u.product,size:u.size,color:u.color,variant:u.variant,front:links.get(u.front.storage_path),back:links.get(u.back.storage_path)}));
}
export async function previewPrintFiles(store,id){
  const archive=await archivedOrder(store,id);
  return {units:proofUnits(archive,await fileLinks(store,archive,15*60))};
}
export async function readPrintfulCosts(store,provider,id){
  const submission=await checked(store.from('printful_submissions').select('provider_id').eq('order_id',id).single());
  if(!submission.provider_id)throw issue('Printful has not assigned this order yet.');
  const remote=await provider.call('GET','/orders/'+submission.provider_id);
  verifyIdentity(remote,id,provider.storeId);
  if(remote.id!==Number(submission.provider_id))throw issue('The saved Printful order ID changed.');
  return costs(remote.costs);
}
export async function previewGarments(store,provider,id){
  const archive=await archivedOrder(store,id);
  const layouts={};
  for(const productId of new Set(archive.units.map(u=>u.productId))){
    if(!garmentFor(productId))throw issue('This garment is not supported for Printful previews.');
    const variants=[...new Set(archive.units.filter(u=>u.provider==='Printful'&&u.productId===productId).map(u=>u.variant))];
    if(!variants.length)throw issue('This order has no Printful garment.');
    const [catalog,templates]=await Promise.all([
      provider.call('GET','/mockup-generator/printfiles/'+productId+'?technique=DTG'),
      provider.call('GET','/mockup-generator/templates/'+productId+'?technique=DTG')
    ]);
    Object.assign(layouts,garmentLayouts(catalog,templates,variants,productId));
  }
  return {layouts};
}
export async function reviewPrintful(store,provider,id,ticket=null){
  const plan=await loadPlan(store,provider,id);
  const links=await fileLinks(store,plan,15*60);
  const estimate=await estimateCost(provider,plan,links,ticket);
  if(estimate.pending)return estimate;
  let quote=estimate.cost;
  const submission=await checked(store.from('printful_submissions').select('provider_id,approved_at').eq('order_id',id).single());
  if(submission.approved_at){
    const remote=await lookup(provider,id);
    if(remote){
      verifyIdentity(remote,id,provider.storeId);
      if(submission.provider_id&&Number(submission.provider_id)!==remote.id)throw issue('The saved Printful order ID changed.');
      if(remote.status!=='draft'){
        if(submission.provider_id)await syncRemote(store,provider,id,remote);
        throw issue('Printful already has this order. Refresh its status in the Fulfillment desk.');
      }
      const draftCosts=costs(remote.costs);
      if(draftCosts.total>=quote.total)quote=draftCosts;
    }
  }
  const quoteId=await transition(store,'quote_printful_order',{p_order:id,p_hash:plan.hash,p_minor:quote.total},'The order is being submitted or has changed. Refresh the Fulfillment desk.');
  return {margin:await checked(store.rpc('review_fulfillment_margin',{p_order:id,p_quote:quoteId})),quote_id:quoteId,cost:quote,paid_minor:plan.order.total_minor,recipient:plan.recipient,
    units:proofUnits(plan,links)};
}

function verifyRetryIdentity(order,id,provider,providerId){
  verifyIdentity({...order,store:order?.store_id},id,provider.storeId);
  if(order.id!==providerId)throw issue('The linked Printful order changed. Refresh its status.');
}
async function finishRetry(store,attempt,result){
  const updated=Math.floor(Date.parse(result.updated_at)/1000);
  if(!Number.isSafeInteger(updated)||updated<=0||!result.status)throw issue('Printful returned an incomplete retry status. Refresh the order.');
  return checked(store.rpc('finish_printful_retry',{...attempt,p_status:result.status,p_updated:updated}));
}

async function retrySnapshot(store,provider,plan){
  const id=plan.order.id;
  const submission=await checked(store.from('printful_submissions').select('provider_id,provider_status,state').eq('order_id',id).single());
  const providerId=Number(submission.provider_id);
  if(!Number.isSafeInteger(providerId)||providerId<=0||submission.state!=='needs_attention'||submission.provider_status!=='failed')
    throw issue('Only an existing failed Printful order can be retried. Refresh its status.');
  // V1 exposes the full archived file placements. V2 exposes the current
  // confirmable order cost and supports reconfirmation after a billing failure.
  const [art,order]=await Promise.all([
    provider.call('GET','/orders/'+providerId),provider.call('GET','/v2/orders/'+providerId)
  ]);
  verifyIdentity(art,id,provider.storeId);
  if(art.id!==providerId)throw issue('The linked Printful order changed. Refresh its status.');
  verifyRetryIdentity(order,id,provider,providerId);
  await syncRemote(store,provider,id,art);
  if(art.status!=='failed'||order.status!=='failed'||art.shipments?.length)
    throw issue('Printful no longer shows an unshipped failed order. Refresh its status before continuing.');
  verifyDraft(art,plan,'failed');
  if(order.costs?.calculation_status!=='done')throw issue('Printful has not supplied a final order cost yet. Review the retry when the cost is ready.');
  return {providerId,version:art.updated,cost:costs(order.costs)};
}

export async function reviewPrintfulRetry(store,provider,id){
  const plan=await loadPlan(store,provider,id);
  const snapshot=await retrySnapshot(store,provider,plan);
  const quoteId=await transition(store,'quote_printful_retry',{
    p_order:id,p_provider:snapshot.providerId,p_updated:snapshot.version,p_hash:plan.hash,p_minor:snapshot.cost.total
  },'A retry is already being checked or the order changed. Refresh its status. If it still shows failed after two minutes, review it again.');
  return {margin:await checked(store.rpc('review_fulfillment_margin',{p_order:id,p_quote:quoteId})),retry:true,provider_id:snapshot.providerId,quote_id:quoteId,cost:snapshot.cost,paid_minor:plan.order.total_minor,
    recipient:plan.recipient,units:proofUnits(plan,await fileLinks(store,plan,15*60))};
}

export async function approvePrintfulRetry(store,provider,id,ownerId,quoteId,verifyPayment,acceptedLoss=null){
  const plan=await loadPlan(store,provider,id);
  await verifyPayment(plan.order);
  const {providerId,version,cost}=await retrySnapshot(store,provider,plan);
  const attempt={p_order:id,p_provider:providerId,p_quote:quoteId};
  await transition(store,'claim_reviewed_printful',{...attempt,p_loss:acceptedLoss,p_updated:version,p_hash:plan.hash,p_minor:cost.total,p_owner:ownerId},
    'This retry quote expired, changed or was already used. Refresh the order and review the current cost.');
  let result;
  try{
    result=await provider.call('POST','/v2/orders/'+providerId+'/confirmation');
  }catch(error){
    // A definitive rejection consumes the quote. On a lost response keep the
    // claim intact while tracking or a fresh provider read reconciles the order.
    if([400,401,402,403,404,422].includes(error.printfulDiagnostic?.http)){
      try{await checked(store.rpc('finish_printful_retry',{...attempt,p_status:null,p_updated:null}));}
      catch{console.error('Could not close a rejected Printful retry',{order:id,provider:providerId});}
    }
    throw error;
  }
  verifyRetryIdentity(result,id,provider,providerId);
  const status=await finishRetry(store,attempt,result);
  if(!acceptedStatuses.has(status))
    throw Object.assign(issue('Printful has not accepted the retry. Check its error history and billing method.'),{code:status});
  return {state:'submitted',provider_id:providerId};
}

export async function checkStripePayment(stripe,order){
  if(!order.stripe_payment_intent)throw issue('The Stripe payment could not be verified.');
  const payment=await stripe.paymentIntents.retrieve(order.stripe_payment_intent,{expand:['latest_charge']});
  const charge=payment.latest_charge;
  if(payment.status!=='succeeded'||payment.currency!==order.currency.toLowerCase()||payment.amount_received!==order.total_minor||
     !charge||typeof charge!=='object'||!charge.paid||!await paymentClearOfDisputes(stripe,charge)||charge.refunded||charge.amount_refunded!==0)
    throw issue('Stripe no longer shows a fully paid, undisputed order.');
}

export async function approvePrintful(store,provider,id,ownerId,quoteId,verifyPayment,acceptedLoss=null){
  const plan=await loadPlan(store,provider,id);
  const claim=await transition(store,'claim_reviewed_printful',{p_loss:acceptedLoss,p_order:id,p_owner:ownerId,p_quote:quoteId,p_hash:plan.hash},
    'This estimate expired, changed, or was already used. Review the order again.');
  return finishApproval(store,provider,plan,claim,verifyPayment,true);
}

export async function resumePrintful(store,provider,id,verifyPayment){
  const plan=await loadPlan(store,provider,id);
  const claim=await checked(store.rpc('resume_printful_approval',{p_order:id,p_hash:plan.hash}));
  if(!claim)return {state:'unchanged'};
  return finishApproval(store,provider,plan,claim,verifyPayment,false);
}

async function finishApproval(store,provider,plan,claim,verifyPayment,allowCreate){
  const id=plan.order.id;
  const waitForFiles=async()=>{
    await transition(store,'wait_for_printful_files',{p_order:id,p_lease:claim.lease},'Refresh this order to check the current approval.');
    return {state:'waiting_for_printful'};
  };
  const checkpoint=(providerId,cost)=>transition(store,'check_printful_approval',{p_order:id,p_lease:claim.lease,p_provider:providerId,p_cost:cost,p_hash:plan.hash},
    'The order or its approval changed. Refresh the order before continuing.');
  try{
    await verifyPayment(plan.order);
    let remote=await lookup(provider,id);
    if(!remote){
      if(!allowCreate||claim.provider_id)throw issue('The previously saved draft is missing in Printful. Check the order in Printful.');
      // The provider enforces uniqueness of the external order ID. On a lost response,
      // the next attempt retrieves this same draft before making any further request.
      const links=await fileLinks(store,plan,7*24*60*60);
      remote=await provider.call('POST','/orders',providerPayload(plan,links));
    }
    verifyIdentity(remote,id,provider.storeId);
    await checkpoint(remote.id,null); // Persist the provider ID even when imports or cost calculation are still pending.
    if(remote.status==='draft'){
      for(let attempt=0;attempt<3&&remote.items?.some(i=>i.files?.some(f=>f.status==='waiting'));attempt++){
        await new Promise(resolve=>setTimeout(resolve,900));
        remote=await provider.call('GET','/orders/'+remote.id);
        verifyIdentity(remote,id,provider.storeId);
      }
    }
    if(remote.status==='onhold'||(remote.status==='draft'&&(
        remote.items?.some(i=>i.files?.some(f=>f.status==='waiting'))||
        remote.costs?.total==null||remote.costs.total===''||remote.costs.currency==null)))return waitForFiles();
    if(remote.status!=='draft'){
      await syncRemote(store,provider,id,remote);
      if(acceptedStatuses.has(remote.status))return {state:'submitted',provider_id:remote.id};
      throw issue('Printful has placed this order on hold. Refresh the status and review the draft before sending.');
    }
    verifyDraft(remote,plan);
    const current=await loadPlan(store,provider,id);
    if(current.hash!==plan.hash)throw issue('The artwork, shirt, or delivery address changed. Review the order again.');
    await verifyPayment(current.order);
    remote=await provider.call('GET','/orders/'+remote.id);
    verifyIdentity(remote,id,provider.storeId);
    verifyDraft(remote,plan);
    const actual=costs(remote.costs);
    if(!await checkpoint(remote.id,actual.total))throw Object.assign(issue('Printful’s cost increased. Review the new total before sending.'),{reason:'price_changed'});
    // Only this owner-approved path may confirm a provider order.
    const confirmed=await provider.call('POST','/orders/'+remote.id+'/confirm');
    verifyIdentity(confirmed,id,provider.storeId);
    await syncRemote(store,provider,id,confirmed);
    if(!acceptedStatuses.has(confirmed.status))throw issue('Printful needs more time or attention. Check its status before retrying.');
    return {state:'submitted',provider_id:confirmed.id};
  }catch(error){
    await store.rpc('release_printful_approval',{p_order:id,p_lease:claim.lease,p_reason:error.reason==='price_changed'?'price_changed':'check_draft'});
    throw error;
  }
}
function trackingLink(value){
  try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
export async function syncRemote(store,provider,id,remote){
  verifyIdentity(remote,id,provider.storeId);
  if(!Number.isSafeInteger(remote.updated)||remote.updated<=0)throw issue('Printful returned an incomplete order status.');
  const shipments=(remote.shipments||[]).filter(s=>Number.isSafeInteger(s.shipped_at)&&s.shipped_at>0).map(s=>{
    if(!Number.isSafeInteger(s.id)||s.id<=0)throw issue('Printful returned an incomplete shipment.');
    const shirts=(s.items||[]).map(item=>{
      const line=remote.items.find(i=>i.id===item.item_id),key=line?.external_id;
      if(!key||!/^[a-f\d]{32}$/.test(key)||item.quantity!==1)throw issue('Printful returned an unknown shipment item.');
      return key.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
    });
    return {id:s.id,carrier:s.carrier||null,tracking:s.tracking_number||null,url:trackingLink(s.tracking_url),
      shipped_at:new Date(s.shipped_at*1000).toISOString(),shirts};
  });
  await checked(store.rpc('sync_printful_order',{p_order:id,p_provider:remote.id,p_status:remote.status,p_updated:remote.updated,p_shipments:shipments}));
  return {state:remote.status,shipments:shipments.length};
}
// V1 fulfillment means dispatch. Only a matched V2 carrier delivery scan
// can confirm an existing package without an owner checking the tracking.
export async function syncDeliveries(store,provider,id,remote){
  verifyIdentity(remote,id,provider.storeId);
  const packages=await provider.call('GET','/v2/orders/'+remote.id+'/shipments?limit=100');
  if(!Array.isArray(packages))throw issue('Delivery tracking is unavailable.',503);
  for(const pkg of packages){
    if(pkg.order_id!==remote.id||pkg.order_external_id!==externalId(id)||pkg.delivery_status!=='delivered'||
       pkg.shipment_status!=='shipped'||!Number.isSafeInteger(pkg.id)||!pkg.tracking_number)continue;
    const original=remote.shipments.find(s=>s.id===pkg.id&&s.tracking_number===pkg.tracking_number);
    const at=Date.parse(pkg.delivered_at);
    if(!original?.shipped_at||!Number.isFinite(at)||at>Date.now()||at<original.shipped_at*1000)continue;
    await checked(store.rpc('confirm_package_delivery',{p_order:id,p_shipment:null,p_owner:null,
      p_provider_key:'printful:'+remote.id+':'+pkg.id,p_delivered_at:new Date(at).toISOString(),p_tracking:pkg.tracking_number}));
  }
}
export function interruptedApproval(row){
  return row?.state==='submitting'&&!row.provider_id&&!row.submitted_at&&!!row.approved_at&&
    Date.parse(row.lease_until)<=Date.now();
}
export function refreshPrintful(store,provider,id,verifyPayment,{checkDelivery=true}={}){
  return trackPrintfulAttempt(store,id,'refresh',()=>refreshOrder(store,provider,id,verifyPayment,checkDelivery));
}
async function refreshOrder(store,provider,id,verifyPayment,checkDelivery){
  const row=await checked(store.from('printful_submissions').select('provider_id,state,lease_id,lease_until,approved_at,submitted_at,retry_quote_id,retry_requested_at').eq('order_id',id).single());
  if(interruptedApproval(row)){
    // Reconcile by the unique external order ID. Never create or confirm on this path.
    const remote=await lookup(provider,id);
    if(remote)verifyIdentity(remote,id,provider.storeId);
    await transition(store,'recover_printful_approval',{p_order:id,p_lease:row.lease_id,p_provider:remote?.id??null},
      'The Printful approval changed. Refresh the order.');
    if(!remote||remote.status==='draft')return {state:'awaiting_approval'};
    return syncRemote(store,provider,id,remote);
  }
  if(!row.provider_id)throw issue('This order has no submitted Printful draft to refresh.');
  const remote=await provider.call('GET','/orders/'+row.provider_id);
  const result=await syncRemote(store,provider,id,remote);
  if(checkDelivery&&result.shipments){
    // A tracking outage must not roll back dispatch or block a return.
    try{await syncDeliveries(store,provider,id,remote);}
    catch{result.delivery_pending=true;}
  }
  if(row.retry_requested_at&&row.retry_quote_id&&acceptedStatuses.has(remote.status)){
    const current=await provider.call('GET','/v2/orders/'+row.provider_id);
    verifyRetryIdentity(current,id,provider,Number(row.provider_id));
    if(acceptedStatuses.has(current.status)){
      await finishRetry(store,{p_order:id,p_provider:remote.id,p_quote:row.retry_quote_id},current);
    }
  }
  const waiting=row.state==='waiting_for_printful'||(row.state==='submitting'&&Date.parse(row.lease_until)<=Date.now());
  if(waiting&&remote.status==='draft'&&verifyPayment){
    const eligible=await checked(store.from('orders').select('payment_status,refunded_minor,fulfillment_status').eq('id',id).single());
    if(eligible.payment_status==='paid'&&eligible.refunded_minor===0&&eligible.fulfillment_status==='unfulfilled')
      return resumePrintful(store,provider,id,verifyPayment);
  }
  return result;
}
