import {protectView} from './private-view.js';
import {packageTrackingUrl} from './shipment-tracking.js';
import {deskRequests} from './order-help.js';
import {safeNext} from './profile.js';
import {fabricColor} from './garments.js';
import {orderList,appendOrderAge} from './order-list.js';
import {openStages,placedDate,paymentChoices,productionChoices} from './order-filters.js';
import {mountOwnerMenu} from './owner-menu.js';
import {client,member,requireWrites,notify,fail,login} from './member.js';
import {printfulCostRows} from './printful-costs.js';

protectView(client);
const root=document.getElementById('items');
const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
function el(tag,text,className){
  const element=document.createElement(tag);
  if(text!=null)element.textContent=text;
  if(className)element.className=className;
  return element;
}
async function call(url,options={}){
  const {data}=await client.auth.getSession();
  if(!data.session)throw new Error('Sign in to continue.');
  const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token}});
  if(!response.ok)throw new Error((await response.json()).error||'Please try again.');
  return response;
}
async function post(order,action,extra={}){
  requireWrites();
  return (await call('/api/fulfillment',{method:'POST',body:JSON.stringify({order_id:order.id,action,...extra})})).json();
}
function button(label,style,action){
  const node=el('button',label,style);
  node.type='button';
  node.onclick=async()=>{
    node.disabled=true;
    try{await action();}catch(error){fail(error);}finally{node.disabled=false;}
  };
  return node;
}
const fabric=new Proxy({black:'#151515',charcoal:'#46474a',navy:'#17263c',white:'#fff'}, {get:(values,color)=>values[color]||fabricColor(color)});
function picture(url,alt=''){
  const img=el('img');img.src=url;img.alt=alt;img.referrerPolicy='no-referrer';return img;
}
function printView(url,label,color,layout){
  const frame=el('span',null,'print-view');
  const art=picture(url,label);
  if(!layout){
    frame.style.aspectRatio='5 / 6';frame.style.backgroundColor=fabric[String(color).toLowerCase()]||'#555';
    frame.append(art);return frame;
  }
  frame.style.aspectRatio=String(layout.aspect);
  frame.style.backgroundColor=layout.color||'#fff';
  const template=picture(layout.image);
  if(layout.background)frame.append(picture(layout.background));
  if(!layout.overlay)frame.append(template);
  Object.assign(art.style,{left:layout.left+'%',top:layout.top+'%',width:layout.width+'%',height:layout.height+'%'});
  frame.append(art);
  if(layout.overlay)frame.append(template);
  return frame;
}
function proof(unit,side,index,layout=null){
  const label=side==='front'?'Personalized front':'QR back · shirt '+(index+1);
  if(!unit[side])return el('p',label+' is unavailable.');
  const figure=el('figure'),zoom=el('button',null,'proof-zoom');
  zoom.type='button';zoom.setAttribute('aria-label','Enlarge '+label);
  const view=()=>printView(unit[side],label,unit.color,layout);
  const small=view();
  if(layout)for(const img of small.querySelectorAll('img'))img.addEventListener('error',()=>{
    if(zoom.isConnected)zoom.replaceWith(el('p','Garment image unavailable. See the saved print file above.'));
  },{once:true});
  zoom.append(small);zoom.onclick=()=>{
    const dialog=el('dialog',null,'artwork-dialog');dialog.setAttribute('aria-label',label);
    const close=el('button','Close','secondary');close.type='button';close.onclick=()=>dialog.close();
    const heading=el('div',null,'proof-heading');
    heading.append(el('strong',label),close);
    dialog.append(heading,garmentChoices(unit),view());document.body.append(dialog);
    dialog.addEventListener('close',()=>{dialog.remove();zoom.focus();},{once:true});
    dialog.showModal();close.focus();
  };
  figure.append(zoom,el('figcaption',label));return figure;
}
function garmentChoices({color,size},quantity){
  const details=el('dl',null,'garment-choices');
  const colorName=typeof color==='string'?color.trim().replace(/^[a-z]/,letter=>letter.toUpperCase()):'';
  const fields=[['Color',colorName],['Size',typeof size==='string'?size.trim():'']];
  if(quantity!==undefined)fields.push(['Quantity',quantity]);
  for(const [label,value] of fields){
    const pair=el('div');
    pair.append(el('dt',label),el('dd',value||'Not recorded'));details.append(pair);
  }
  return details;
}
function orderedShirts(order){
  if(!order.order_items?.length)return el('p','Shirt details unavailable.');
  const list=el('ul',null,'fulfillment-items');
  list.setAttribute('aria-label','Shirts in order '+order.order_number);
  for(const item of order.order_items){
    const product=item.product_snapshot||{},row=el('li');
    row.append(el('strong',product.product_name||'Shirt'),garmentChoices(product,item.quantity??null));
    if(item.occasion_name)row.append(el('p',item.occasion_name));
      list.append(row);
  }
  return list;
}
function showProofs(target,order,units,canShowGarment){
  target.replaceChildren();
  const draw=(where,layouts)=>{
    for(const [index,unit] of units.entries()){
      where.append(el('h3',['Shirt '+(index+1),unit.product].filter(Boolean).join(' · ')),garmentChoices(unit));
      const pair=el('div',null,'fulfillment-proofs');
      for(const side of ['front','back']){
        const layout=layouts?.[unit.variant]?.[side];
        pair.append(layouts&&!layout?el('p',side+' layout unavailable.'):proof(unit,side,index,layout));
      }
      where.append(pair);
    }
  };
  draw(target,null);
  if(!canShowGarment)return;
  const details=el('details',null,'garment-layout');
  const summary=el('summary','See placement on the shirt'),body=el('div');
  let loaded=false,loading=false;
  const fetchLayouts=async()=>{
    if(loaded||loading||!details.open)return;
    loading=true;body.replaceChildren(el('p','Loading Printful garment layouts…'));
    try{
      const {layouts}=await post(order,'preview_garments');
      if(!units.some(u=>layouts?.[u.variant]?.front||layouts?.[u.variant]?.back))throw new Error('Printful has no matching template for this garment.');
      body.replaceChildren(el('p','These previews use Printful’s garment templates and the placement set for printing. Fabric and final placement can vary.'));
      draw(body,layouts);loaded=true;
    }catch{
      body.replaceChildren(el('p','The Printful garment layout is unavailable. The saved print files are shown above.'),button('Retry garment preview','secondary',fetchLayouts));
    }finally{loading=false;}
  };
  details.append(summary,body);details.ontoggle=fetchLayouts;target.append(details);
}
function showQuote(section,order,review,hold,closeReview){
  section.replaceChildren();
  const recipient=review.recipient;
  const address=el('address',[recipient.name,recipient.address1,recipient.address2,[recipient.city,recipient.state_code,recipient.zip].filter(Boolean).join(' '),recipient.country_code].filter(Boolean).join('\n'));
  const cost=el('dl',null,'fulfillment-costs');
  function amount(label,value){cost.append(el('dt',label),el('dd',money(value)));}
  amount('Customer paid',review.paid_minor);
  for(const [label,value] of printfulCostRows(review.cost))amount(label,value);
  amount('Maximum Printful charge to approve',review.cost.total);
  const margin=review.margin;
  if(margin){
    amount('Customer payment excluding sales tax',margin.pretax);
    amount(margin.actual_fee?'Recorded payment fees':'Estimated payment fees (2.9% + $0.30 minimum estimate)',margin.fees);
    amount('Referral reward',margin.reward);
    amount('Estimated amount left after costs',margin.net);
  }
  section.append(el('h3','Ship to'),address,cost);
  const actions=el('div',null,'card-actions');
  const send=button(review.retry?'Approve and retry':'Approve and send to Printful','primary',async()=>{
    hold.disabled=true;
    try{
      const result=await post(order,review.retry?'approve_printful_retry':'approve_printful',{quote_id:review.quote_id,...(margin?.net<0?{accepted_loss_minor:-margin.net}:{})});
      notify(result.state==='waiting_for_printful'?'Approval saved. Printful is checking the files and costs.':
        review.retry?'Printful accepted the retry for order #'+result.provider_id+'.':'Order #'+order.order_number+' was submitted to Printful.');
      await load();
    }catch(error){
      closeReview();throw error;
    }finally{hold.disabled=false;}
  });
  if(margin?.net<0){
    const label=el('label',null,'check'),accept=el('input');accept.type='checkbox';send.disabled=true;
    label.append(accept,document.createTextNode('I approve an estimated loss of '+money(-margin.net)+' on this order.'));
    accept.onchange=()=>{send.disabled=!accept.checked;};section.append(label);
  }
  actions.append(send);
  const description=review.retry?'Approval authorizes Printful to retry order #'+review.provider_id+' and charge up to '+money(review.cost.total)+'.':
    'Approval authorizes Printful to charge up to '+money(review.cost.total)+' and print this order.';
  section.append(el('p',description),actions);
}
function openReview(section,order,trigger,reviewAction){
  trigger.hidden=true;notify('');
  const artwork=el('div'),pricing=el('div'),view=el('div',null,'artwork-review');
  const heading=el('h3','Saved print artwork');heading.tabIndex=-1;
  const hold=button(reviewAction==='review_printful_retry'?'Close retry review':reviewAction?'Keep on hold':'Close artwork','secondary',closeReview);
  let timer,loaded=false,ticket=null,polls=0;
  function closeReview(){
    clearTimeout(timer);section.replaceChildren();trigger.hidden=false;trigger.focus();
  }
  const active=()=>view.isConnected;
  function display(units){
    if(active()&&!loaded){showProofs(artwork,order,units,reviewAction||order.order_items?.some(i=>i.product_snapshot?.fulfillment_provider==='Printful'));loaded=true;}
  }
  async function loadArtwork(){
    try{display((await post(order,'preview_print_files')).units);}
    catch(error){if(active()&&!loaded)artwork.replaceChildren(el('p',error.message),button('Retry artwork','secondary',loadArtwork));}
  }
  async function priceOrder(){
    if(!active())return;
    pricing.replaceChildren(el('p','Getting the Printful estimate…'));
    try{
      const review=await post(order,reviewAction,ticket?{estimate_ticket:ticket}:{});
      if(!active())return;
      if(review.pending){
        ticket=review.estimate_ticket;
        pricing.replaceChildren(el('p','Printful is calculating the cost. Your order is on hold.'));
        if(++polls<=4)timer=setTimeout(priceOrder,3000);
        else pricing.append(button('Check estimate','secondary',priceOrder));
        return;
      }
      display(review.units);showQuote(pricing,order,review,hold,closeReview);
    }catch(error){
      if(!active())return;
      ticket=null;polls=0;
      pricing.replaceChildren(el('p',error.message),button('Retry estimate','secondary',priceOrder));
    }
  }
  artwork.append(el('p','Opening the saved front and back…'));
  pricing.setAttribute('aria-live','polite');
  if(reviewAction==='review_printful_retry'){
    const title=el('h3','Review retry');title.tabIndex=-1;
    view.append(title,pricing,hold,heading,artwork);section.replaceChildren(view);title.focus();
  }else{
    view.append(heading,artwork,pricing,hold);section.replaceChildren(view);heading.focus();
  }
  loadArtwork();if(reviewAction)priceOrder();
}
function manualForm(order,card){
  const form=el('form');
  const input=(name,max)=>{const field=el('input');field.placeholder=name;field.setAttribute('aria-label',name+' for order '+order.order_number);field.required=true;field.maxLength=max;return field;};
  const carrier=input('Carrier',100),tracking=input('Tracking number',150),confirmed=el('input');
  confirmed.type='checkbox';confirmed.required=true;
  const label=el('label',null,'check');label.append(confirmed,document.createTextNode('I confirm this complete order has been handed to the carrier.'));
  const submit=el('button','Record shipment','primary');submit.type='submit';
  const key=crypto.randomUUID();
  form.append(carrier,tracking,label,submit);
  form.onsubmit=async event=>{
    event.preventDefault();submit.disabled=true;
    try{await post(order,'record_shipment',{carrier:carrier.value,tracking:tracking.value,request_key:key,confirmed_handoff:confirmed.checked});
      notify('Shipment recorded. The customer can see its tracking details.');card.remove();
    }catch(error){fail(error);}finally{submit.disabled=false;}
  };
  return form;
}
function errorHistory(order){
  const details=el('details'),body=el('div');
  details.append(el('summary','Printful error history'),body);
  const stages={review:'Order review',approval:'Approval',refresh:'Status refresh',estimate:'Cost estimate',catalog:'Garment lookup',
    lookup:'Order lookup',create_draft:'Draft creation',confirm:'Confirmation',status:'Order status',notification:'Printful notification'};
  let loading=false;
  details.ontoggle=async()=>{
    if(!details.open||loading)return;
    loading=true;body.replaceChildren(el('p','Loading errors…'));
    try{
      const {errors}=await (await call('/api/fulfillment?errors='+encodeURIComponent(order.id))).json();
      body.replaceChildren();
      if(!errors.length)body.append(el('p','No Printful errors recorded.'));
      else{
        const list=el('ol');
        for(const error of errors){
          const item=el('li');
          const label=[new Date(error.occurred_at).toLocaleString(),stages[error.stage]||'Printful',
            error.http_status&&'HTTP '+error.http_status,error.code].filter(Boolean).join(' · ');
          item.append(el('strong',label),el('p',error.detail));
          if(error.request_id)item.append(el('p','Request ID '+error.request_id));
          list.append(item);
        }
        body.append(list);
        if(errors.length===20)body.append(el('p','Showing the 20 most recent errors.'));
      }
    }catch{body.replaceChildren(el('p','Error history could not be loaded. Reopen it to try again.'));}
    finally{loading=false;}
  };
  return details;
}
async function cancellationReview(order,section){
  section.replaceChildren(el('p','Checking payment and previous refunds.'));
  const review=await post(order,'review_cancellation');
  const amount=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:review.currency}).format(value/100);
  const title=el('h3','Cancel order #'+review.order_number);title.tabIndex=-1;
  const form=el('form'),reason=el('textarea'),label=el('label','Reason for cancellation');
  reason.id='cancel-reason-'+order.id;label.htmlFor=reason.id;
  reason.required=true;reason.maxLength=500;reason.value=review.cancellation?.reason||'';
  reason.readOnly=!!review.cancellation;
  const confirmed=el('input');confirmed.type='checkbox';confirmed.required=true;
  const check=el('label',null,'check');check.append(confirmed,document.createTextNode('I confirm cancellation and the refund shown above.'));
  const submit=el('button',review.retry_refund_id?'Retry refund of '+amount(review.refund_minor):review.cancellation?'Continue cancellation':'Cancel order and refund '+amount(review.refund_minor),'primary');submit.type='submit';
  const close=button('Keep reviewing','secondary',()=>section.replaceChildren());
  const feedback=el('p');feedback.setAttribute('role','status');
  if(review.retry_refund_id)form.append(el('p','Refund failed — action required. Stripe has confirmed the previous attempt ended. Review the remaining amount before retrying.'));
  form.append(label,reason,check,submit,close,feedback);
  section.replaceChildren(title,el('p','Paid '+amount(review.paid_minor)+' · Already refunded '+amount(review.refunded_minor)),
    el('p','Refund to original payment method '+amount(review.refund_minor)),
    ...(review.pending_minor?[el('p','Refund already requested and processing '+amount(review.pending_minor))]:[]),
    el('p','Store credit restored after the full refund '+amount(review.credit_minor)),
    el('p','This cancels the entire unshipped order. Printful must confirm cancellation before the refund is requested.'),
    el('p','Stripe may take time to complete the refund. Any processing fees or supplier costs are handled separately.'),form);
  title.focus();
  form.onsubmit=async event=>{
    event.preventDefault();submit.disabled=true;close.disabled=true;
    try{
      const result=await post(order,'cancel_refund',{reason:reason.value,refund_minor:review.refund_minor,retry_refund_id:review.retry_refund_id||null,confirmed:confirmed.checked});
      await load();
      notify(result.state==='complete'?'Order cancelled and full refund confirmed.':
        result.refund_status==='failed'||result.refund_status==='canceled'?'Refund failed — action required. Open Check cancellation to review and retry.':
        'Order cancelled. Stripe is processing the refund. Use Check cancellation to refresh its status.');
    }catch(error){feedback.textContent=error.message;feedback.className='message error';}
    finally{submit.disabled=false;close.disabled=false;}
  };
}
function disputeDetails(d){
  const box=el('div'),link=el('a','Review dispute and evidence in Stripe');
  link.href='https://dashboard.stripe.com/disputes/'+encodeURIComponent(d.dispute_id);
  link.target='_blank';link.rel='noopener noreferrer';
  const disputed=new Intl.NumberFormat('en-US',{style:'currency',currency:d.currency||'USD'});
  const units=10**disputed.resolvedOptions().maximumFractionDigits;
  box.append(el('p',disputed.format(d.amount_minor/units)+' · '+d.status.replaceAll('_',' ')+(d.evidence_due?' · Evidence due '+new Date(d.evidence_due).toLocaleString():'')),link);
  return box;
}
function packageControls(order,pkg,index){
  const block=el('section',null,'review-note');
  const label='Package '+(index+1);
  block.append(el('strong',[label,pkg.carrier,pkg.tracking_number].filter(Boolean).join(' · ')));
  const link=packageTrackingUrl(pkg);
  if(link){
    const a=el('a','Track package','page-link');
    a.href=link;a.target='_blank';a.rel='noopener noreferrer';
    const line=el('p');line.append(a);block.append(line);
  }
  if(pkg.returned_at)block.append(el('p','Returned to sender'));
  else if(pkg.delivered_at)block.append(el('p','Delivered '+new Date(pkg.delivered_at).toLocaleDateString()));
  else if(pkg.id&&pkg.shipped_at&&['paid','partially_refunded'].includes(order.payment_status)&&['shipped','partially_shipped'].includes(order.fulfillment_status)){
    const details=el('details'),check=el('input'),label=el('label',null,'check');
    check.type='checkbox';
    label.append(check,document.createTextNode('I verified delivery of this package with the carrier or recipient.'));
    const confirm=button('Confirm package delivery','secondary',async()=>{
      if(!check.checked)return;
      const result=await post(order,'confirm_delivery',{shipment_id:pkg.id,tracking:pkg.tracking_number||null,confirmed:true});
      await load();notify(result.state==='delivered'?'All packages delivered for order #'+order.order_number+'.':'Package confirmed. Other shirts are still outstanding.');
    });
    confirm.disabled=true;check.onchange=()=>{confirm.disabled=!check.checked;};
    details.append(el('summary','Record verified delivery'),el('p','The last package completes the order and can notify the customer.','meta'),label,confirm);
    block.append(details);
  }
  return block;
}
function refreshStatus(order){
  return button(order.printful_submissions?.interrupted?'Check interrupted submission':'Refresh Printful status','secondary',async()=>{
    const result=await post(order,'refresh_printful');await load();
    if(result.state==='awaiting_approval')return notify('Printful checked. Review the current estimate and artwork before sending.');
    notify(result.delivery_pending?'Shipment refreshed. Delivery tracking is temporarily unavailable.':'Printful status refreshed.');
  });
}
function interruptedPayment(order){
  const panel=el('div',null,'fulfillment-review'),status=el('p');
  status.setAttribute('role','status');
  const review=el('div');
  async function inspect(decision){
    review.replaceChildren();status.textContent='Checking Stripe…';
    try{
      const result=await post(order,decision?'release_missing_checkout':'inspect_payment',decision);
      if(result.state==='verify'){
        status.textContent='No matching checkout or payment was found. Verify the Stripe logs for order '+order.id+' before releasing this reservation. Last request on '+new Date(result.requested).toLocaleString()+'.';
        const label=el('label',null,'check'),check=el('input');check.type='checkbox';
        label.append(check,document.createTextNode('I checked Stripe and confirmed there is no payment or active checkout for this attempt.'));
        const release=button('Release unpaid reservation','secondary',async()=>{
          if(check.checked)await inspect({confirmed:true,generation:result.generation,requested:result.requested});
        });
        release.disabled=true;check.onchange=()=>{release.disabled=!check.checked;};
        review.append(label,el('p','Releases reserved credit and any gift invitation. The buyer can retry the same order.','meta'),release);
        check.focus();return;
      }
      const message={
        waiting:'The buyer can check this order again. Release is blocked for at least 25 hours after the last request.',
        released:'Unpaid reservation released. The customer can retry this order.',
        processing:'A payment may be in progress. The reservation is protected.',
        changed:'Payment status changed or checkout is still in progress. Refresh before continuing.',
        finished:'Payment confirmed by Stripe.',expired:'Stripe confirmed that checkout expired.',
        unpaid:'Payment link recovered. The buyer can continue on this order.'
      }[result.state]||'Check this payment again before continuing.';
      await load();notify(message);
    }catch(error){status.textContent=error.message;}
  }
  panel.append(el('h3','Interrupted payment'),button('Check Stripe payment','secondary',()=>inspect()),status,review);
  return panel;
}
function orderCard(order){
  const card=el('section',null,'card');card.id=order.id;
  card.append(el('h2','Order #'+order.order_number),orderedShirts(order),
    el('p',[placedDate(order.created_at),paymentChoices[order.payment_status],productionChoices[order.fulfillment_status]].filter(Boolean).join(' · ')));
  appendOrderAge(card,order);
  for(const d of order.order_disputes||[])card.append(disputeDetails(d));
  if(order.order_disputes?.some(d=>!['won','warning_closed','prevented'].includes(d.status))){
    card.append(el('p','Further fulfillment is on hold. If production already started, check with Printful immediately.'));
    if(order.printful_submissions?.provider_id){
      const supplier=el('a','Check whether Printful can still stop this order');
      supplier.href='https://www.printful.com/dashboard/default/orders?order_id='+encodeURIComponent(order.printful_submissions.provider_id);
      supplier.target='_blank';supplier.rel='noopener noreferrer';card.append(supplier);
    }
    for(const pkg of order.shipments||[])card.append(el('p',[pkg.carrier,pkg.tracking_number,pkg.shipped_at&&new Date(pkg.shipped_at).toLocaleDateString()].filter(Boolean).join(' · ')));
    if(order.order_print_jobs?.state==='ready'){
      const section=el('div'),proof=button('View saved print proof','secondary',()=>openReview(section,order,proof,null));
      card.append(proof,section);
    }
    return card;
  }
  const item=order.printful_submissions,ready=order.order_print_jobs?.state==='ready';
  const mapped=Boolean(item)||order.order_items?.some(i=>i.product_snapshot?.fulfillment_provider==='Printful');
  const cancelSection=el('div');
  if(order.order_cancellations){
    card.append(el('p',order.order_cancellations.state==='complete'?'Cancellation and refund complete.':'Cancellation in progress. Production approval is on hold.'));
  }
  if(['paid','partially_refunded','refunded'].includes(order.payment_status)&&
     ['unfulfilled','in_production','cancelled'].includes(order.fulfillment_status)&&order.order_cancellations?.state!=='complete'){
    card.append(button(order.order_cancellations?'Check cancellation':'Cancel and refund','secondary',
      ()=>cancellationReview(order,cancelSection)),cancelSection);
  }
  if(order.order_cancellations)return card;
  if(order.interrupted_checkout)card.append(interruptedPayment(order));
  for(const [index,pkg] of (order.shipments||[]).entries())card.append(packageControls(order,pkg,index));
  if(item?.interrupted){
    card.append(el('p','Submission interrupted. Check Printful before approving or cancelling this order.'),refreshStatus(order));
  }
  if(item?.provider_id&&order.fulfillment_status==='shipped')card.append(refreshStatus(order));
  if(order.payment_status!=='paid'||!openStages.includes(order.fulfillment_status)){
    if(item?.provider_status)card.append(el('p','Printful status · '+item.provider_status));
    if(item)card.append(errorHistory(order));
    return card;
  }
  let status=ready?'Print files saved.':'Print files are being prepared.';
  if(mapped&&ready)status=item?.provider_status?'Printful status · '+item.provider_status:item?.state==='submitting'?'Submission in progress.':'Awaiting your approval.';
  if(item?.state==='waiting_for_printful')status='Approved · waiting for Printful to finish checking files and cost.';
  if(item?.state==='awaiting_approval'&&item.review_reason)status=item.review_reason==='price_changed'?'Printful’s price changed. Review the new total.':'Review the current order and artwork before sending.';
  if(!item?.interrupted)card.append(el('p',status+(item?.provider_id?' · Printful order #'+item.provider_id:'')));
  if(item?.provider_status==='failed'){
    const note=el('p'),link=el('a','Open Printful order');
    link.href='https://www.printful.com/dashboard/default/orders?order_id='+encodeURIComponent(item.provider_id);
    note.append(document.createTextNode('Resolve the issue in Printful before retrying. '),link);
    card.append(note);
  }
  const actions=el('div',null,'card-actions'),section=el('div',null,'fulfillment-review');
  if(ready){
    const retry=item?.state==='needs_attention'&&item.provider_status==='failed'&&item.provider_id&&order.fulfillment_status==='unfulfilled';
    const firstReview=mapped&&!item?.submitted_at&&!['needs_attention','waiting_for_printful','submitting'].includes(item?.state);
    const reviewAction=retry?'review_printful_retry':firstReview?'review_printful':null;
    const review=button(retry?'Retry submission':firstReview?'Review for Printful':'Preview artwork',retry?'primary':'secondary',
      ()=>openReview(section,order,review,reviewAction));
    actions.append(review);
  }
  if(item?.provider_id)actions.append(refreshStatus(order));
  actions.append(button(ready?'Download saved print files':'Prepare print files','secondary',async()=>{
    await post(order,'prepare_print_files');
    if(!ready){await load();notify('Print files are ready for review.');return;}
    const response=await call('/api/fulfillment?order='+order.id),url=URL.createObjectURL(await response.blob());
    const link=el('a');link.href=url;link.download='notai-order-'+order.order_number+'.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }));
  card.append(actions,section);
  if(item)card.append(errorHistory(order));
  if(!mapped)card.append(manualForm(order,card));
  return card;
}
const responseDrafts=new Map();
function renderQueue(data){
  mountOwnerMenu();root.replaceChildren();
  alerts.replaceChildren();
  if(data.requests?.length)alerts.append(deskRequests(data,
    async(item,reply,decision)=>{
      await post({id:item.order_id},'answer_request',{request_id:item.id,reply,decision});
      notify('Response posted on order #'+item.order_number+'.');
    },
    async(item,section,control)=>{
      control.disabled=true;
      try{await cancellationReview({id:item.order_id},section);}catch(error){fail(error);}finally{control.disabled=false;}
    },async page=>(await call('/api/fulfillment?requests='+page)).json(),responseDrafts));
  if(data.disputes?.length){
    const panel=el('section',null,'card');panel.append(el('h2','Payment disputes needing attention'));
    for(const d of data.disputes){
      const link=el('a','Order #'+d.orders.order_number+' · '+d.orders.fulfillment_status.replaceAll('_',' '));
      link.href='/fulfillment.html?payment=all&production=all#'+d.order_id;
      panel.append(link,disputeDetails(d));
    }
    alerts.append(panel);
  }
  if(data.cancellations?.length){
    const panel=el('section',null,'card');panel.append(el('h2','Cancellations and refunds'));
    for(const c of data.cancellations){
      const row=el('div'),section=el('div');
      row.append(el('p','Order #'+c.orders.order_number+' · '+(c.state==='requested'?'Cancellation needs checking':['failed','canceled'].includes(c.refund_status)?'Refund failed — action required':'Refund '+(c.refund_status||'needs checking'))),
        button('Check cancellation for order '+c.orders.order_number,'secondary',
          ()=>cancellationReview({id:c.order_id},section)),section);
      panel.append(row);
    }
    alerts.append(panel);
  }
  if(data.returns?.length){
    const section=el('section',undefined,'card');section.append(el('h2','Returned packages'));
    for(const r of data.returns)section.append(el('p','Order #'+r.orders.order_number+' · '+[r.carrier,r.tracking_number].filter(Boolean).join(' ')+' · '+new Date(r.returned_at).toLocaleDateString()+(r.return_reason?' · '+r.return_reason:'')));alerts.append(section);
  }
  if(data.ownerEmailReviews?.length){
    const section=el('section',undefined,'card');
    section.append(el('h2','Owner order emails needing review'));
    for(const n of new Map(data.ownerEmailReviews.map(row=>[row.order_id,row])).values()){
      const link=el('a','Order #'+n.orders.order_number);
      link.href='/fulfillment.html?payment=all&production=all#'+n.order_id;
      const row=el('p');row.append(link,' · Check the owner email address and the Resend delivery log.');
      section.append(row);
    }
    alerts.append(section);
  }
  if(data.notices?.length){
    const section=el('section',undefined,'card');section.append(el('h2','Shipment emails'));
    for(const n of data.notices){
      const row=el('p','Order #'+n.orders.order_number+' · '+(n.state==='review'?'Check the email provider’s delivery log before resending.':n.state==='sending'?'Delivery in progress.':'Waiting to send.'));
      if(n.state==='pending')row.append(button('Retry scheduled email','secondary',async()=>{const result=await post({id:n.order_id},'retry_shipping_email');await load();notify(result.state==='unconfigured'?'Shipment email delivery is not configured.':'Shipment email queue checked.');}));
      section.append(row);
    }alerts.append(section);
  }
  for(const order of data.orders)root.append(orderCard(order));

}
const alerts=document.createElement('div');root.before(alerts);
// Midnight must not dismiss an approval, refund review, or shipment draft.
function canRollDates(){
  if(document.querySelector('dialog[open],.artwork-review,textarea[id^="cancel-reason-"]'))return false;
  for(const panel of [root,alerts]){
    if(panel.querySelector('details[open],input:checked,form:focus-within'))return false;
    if([...panel.querySelectorAll('input:not([type=checkbox]),textarea')].some(field=>field.value))return false;
  }
  return true;
}
const list=orderList({desk:true,root,onError:fail,render:renderQueue,canRollDates,
  fetchPage:async query=>(await call('/api/fulfillment'+(query.size?'?'+query:''))).json()
});
function load(){return list.refresh();}
try{if(await member())await load();else {
  const target=safeNext(location.pathname+location.search+location.hash);
  login(target.startsWith('/fulfillment.html')?target:'/fulfillment.html');
}}catch(error){fail(error);}
