import {protectView} from './private-view.js';
import {shareActions} from './share-actions.js';
import {customerText} from './customer-text.js';
import {orderHelp} from './order-help.js';
import {mountImpact,mountShowcase} from './growth-ui.js';
import {packageTrackingUrl} from './shipment-tracking.js';
import {paymentLabel,paymentPanel,unpaidOrder} from './order-payment.js';
import {garmentId,garmentFor,colorLabel} from './garments.js';
import {garmentChoice,choiceLabel} from './garment-choice.js';
import {handoffControls} from './wearer.js';
import {demoActive,demoEntry} from './guest.js';
import {shirtPreview} from './proof.js';
import {shoppingHelp,shippingAmount} from './shopping-help.js';
import {qrSvg,qrPng,shirtUrl,printedShirtAddress,download} from './qr.js';
import {client,member,requireWrites,notify,login,fail,writesEnabled} from './member.js';
import {money,uuidPattern,validateDesign,shirtSizes} from './design-model.js';
const mode=document.body.dataset.page;const list=document.getElementById('items');let archived=false,nextOffset=0,listRequest=0;
const more=document.getElementById('load-more');
const sameAccount=protectView(client,()=>{listRequest++;});
async function loadPage(start){
 const request=++listRequest;
 const fragment=document.createDocumentFragment();
 more.disabled=true;
 try{
   if(!await sameAccount()||request!==listRequest)return;
   const count=await ({designs,orders,network}[mode])(start,fragment);
   if(!await sameAccount()||request!==listRequest)return;
   if(start===0)list.replaceChildren(fragment);else list.append(fragment);
   nextOffset=start+count;more.hidden=count<24;more.textContent='Load more';
 }catch(error){
   if(request!==listRequest)return;
   nextOffset=start;more.hidden=false;more.textContent='Try again';
   notify('This page could not be loaded. Try again to continue.',true);
   return;
 }finally{if(request===listRequest)more.disabled=false;}
 const status=document.getElementById('status');
 if(status?.textContent==='This page could not be loaded. Try again to continue.')notify('');
}
function el(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
function link(text,href){const a=el('a',text,'secondary');a.href=href;return a;}
async function act(button,fn){button.disabled=true;try{await fn();}catch(e){fail(e);}finally{button.disabled=false;}}
async function designs(offset,target){
 const r=await client.rpc('list_my_designs',{p_archived:archived,p_offset:offset});if(r.error)throw r.error;
 const rows=r.data||[];
 if(!rows.length&&offset===0){target.append(el('p',archived?'Your archive is empty.':'No saved designs yet. Make your first one.','empty'));}
 for(const d of rows){const card=el('article',undefined,'card design-card');if(d.revision)card.append(shirtPreview(d.revision));card.append(el('h2',d.name),el('p',`Version ${d.revision?.revision_number||0} · ${new Date(d.updated_at).toLocaleDateString()}`,'meta'));
 if(d.revision&&(d.revision.preferred_style||d.revision.preferred_size))card.append(el('p',choiceLabel(garmentChoice(d.revision),d.revision.shirt_color),'meta'));
 const buttons=el('div',undefined,'card-actions');if(!archived){buttons.append(link('Edit design','/index.html?design='+d.id));if(d.revision)buttons.append(link('Review and order','/checkout.html?revision='+d.revision.id));}
 const duplicate=el('button','Duplicate','secondary');duplicate.onclick=()=>act(duplicate,async()=>{requireWrites();const result=await client.rpc('save_design',{p_design_id:null,p_expected_revision:0,p_name:d.name.slice(0,113)+' (copy)',p_design:{...validateDesign(d.revision),...garmentChoice(d.revision)}});if(result.error)throw result.error;archived=false;document.getElementById('archive-toggle').checked=false;await loadPage(0);notify('A new copy is saved in your designs.');});
 const archive=el('button',archived?'Restore':'Archive','secondary');archive.onclick=()=>act(archive,async()=>{requireWrites();const result=await client.rpc('archive_design',{p_design_id:d.id,p_archived:!archived});if(result.error)throw result.error;await loadPage(0);notify(archived?'Design restored.':'Design archived. You can restore it anytime.');});buttons.append(duplicate,archive);card.append(buttons);target.append(card);}
 return rows.length;
}
function reorderLink(order,item){
  const product=item.product_snapshot||{};
  const style=garmentId(product);
  if(!['paid','partially_refunded','refunded'].includes(order.payment_status)||
     !uuidPattern.test(item.revision_id)||!uuidPattern.test(item.id)||
     !garmentFor(style)||!shirtSizes.includes(product.size))return null;
  // Color belongs to the immutable revision. Style and size can change at checkout.
  const query=new URLSearchParams({revision:item.revision_id,style:String(style),size:product.size,reorder:item.id});
  return link('Buy this shirt again','/checkout.html?'+query);
}
async function historyVersions(rows){
  const ids=rows.filter(o=>!unpaidOrder(o)&&o.order_items?.some(item=>item.personalization_snapshot)).map(o=>o.id);
  if(!ids.length)return {};
  try{
    const {data}=await client.auth.getSession();
    if(!data.session)return {};
    const result=await fetch('/api/order-artwork?'+new URLSearchParams({ids:ids.join(',')}),{
      headers:{Authorization:'Bearer '+data.session.access_token},signal:AbortSignal.timeout(6000)
    });
    if(result.ok)return (await result.json()).versions||{};
  }catch{/* A missing thumbnail must not block order history. */}
  return {};
}
function purchasedShirt(item,version){
  const product=item.product_snapshot||{},design=item.personalization_snapshot;
  const row=el('div',undefined,'purchased-shirt');
  const color=design?.shirt_color||product.color;
  const copy=el('div');
  try{
    row.append(shirtPreview({...validateDesign(design),preferred_style:garmentId(product)},{view:'garment',version}));
  }catch{
    // Retired artwork should never prevent history or payment recovery from loading.
    copy.append(el('small','Preview unavailable','meta'));
  }
  copy.append(el('strong',[color&&colorLabel(color),product.size&&'Size '+product.size,
    item.quantity>1&&'Qty '+item.quantity].filter(Boolean).join(' · ')),
    el('p',product.product_name||'Personalized shirt','meta'));
  if(design?.line1)copy.append(el('p',[design.line1,design.line2].filter(Boolean).join(' / '),'meta'));
  row.append(copy);
  return row;
}
async function orders(offset,target){
 const r=await client.from('orders').select('id,order_number,created_at,payment_status,fulfillment_status,total_minor,refunded_minor,currency,order_items(id,revision_id,quantity,product_snapshot,personalization_snapshot)').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+23);if(r.error)throw r.error;
 if(!r.data.length&&offset===0)target.append(el('p','Your order history will appear here after your first purchase.','empty'));
 if(!await sameAccount())return 0;
 const versions=await historyVersions(r.data);
 for(const o of r.data){
   const c=el('article',undefined,'card');
   c.append(el('h2','Order #'+o.order_number));
   const items=o.order_items||[];
   // An unknown paid renderer must never silently substitute today's artwork.
   const version=unpaidOrder(o)?undefined:versions[o.id]??null;
   for(const item of items)c.append(purchasedShirt(item,version));
   c.append(el('p',new Date(o.created_at).toLocaleDateString()+' · '+money(o.total_minor,o.currency)),el('p',paymentLabel(o),'meta'));
   if(o.refunded_minor>0)c.append(el('p','Refunded: '+money(o.refunded_minor,o.currency)));
   const actions=el('div',undefined,'card-actions');
   actions.append(link(unpaidOrder(o)?'View payment options':'View order','/order.html?id='+o.id));
   const again=items.length===1&&reorderLink(o,items[0]);
   if(again)actions.append(again);
   c.append(actions);target.append(c);
 }
 return r.data.length;
}
const handoffLabels={with_buyer:'Assigned to you',pending:'Invitation pending',expired:'Invitation expired',
  accepted:'Accepted',gift_assigned:'Assigned to gift recipient',unavailable:'Handoff unavailable'};
function showHandoffs(card,rows){
  if(!rows.length)return;
  const statuses=el('dl',undefined,'handoff-statuses');
  for(const row of rows){
    const unit=el('div');
    unit.append(el('dt','Shirt '+row.unit_number),el('dd',handoffLabels[row.state]||'Status unavailable'));
    statuses.append(unit);
  }
  card.append(el('h3','Shirt handoff'),statuses);
}
function shippingNote(order){
  switch(order.fulfillment_status){
    case 'in_production':return 'Your order is in production. Tracking details will appear here when your shirt ships.';
    case 'partially_shipped':return 'Part of your order has shipped. Package tracking details are pending.';
    case 'shipped':return 'Your order has shipped. Carrier tracking details are pending.';
    case 'delivered':return 'Your order is marked as delivered. No package tracking details were recorded.';
    case 'cancelled':return 'This order was cancelled. No shipment was recorded.';
    default:
      if(order.payment_status==='refunded')return 'This order was refunded. No shipment was recorded.';
      if(!['paid','partially_refunded'].includes(order.payment_status))return 'Tracking becomes available after payment and shipment.';
      return 'Your order is awaiting fulfillment. Tracking details will appear here when your shirt ships.';
  }
}
function shipmentSection(order,result){
  const section=el('section',undefined,'shipment-tracking');
  section.id='shipments';section.tabIndex=-1;section.setAttribute('aria-labelledby','tracking-title');
  const heading=el('h3','Shipment tracking');heading.id='tracking-title';section.append(heading);
  if(result.error){
    section.append(el('p','Tracking is temporarily unavailable. Refresh this page to try again.'));
    return section;
  }
  if(!result.data.length){section.append(el('p',shippingNote(order)));return section;}
  for(const [index,shipment] of result.data.entries()){
    const pkg=el('div',undefined,'tracking-package');
    const multiple=result.data.length>1;
    if(multiple)pkg.append(el('h4','Package '+(index+1)));
    const status=shipment.returned_at?'Returned to sender':shipment.delivered_at?'Delivered '+new Date(shipment.delivered_at).toLocaleDateString():
      shipment.shipped_at?'Shipped '+new Date(shipment.shipped_at).toLocaleDateString():'Preparing shipment';
    pkg.append(el('p',[shipment.carrier,status].filter(Boolean).join(' · ')));
    if(shipment.tracking_number){
      const copy=shareActions({copyLabel:'Copy tracking number',text:shipment.tracking_number,copied:'Tracking number copied.'});
      if(multiple)copy.querySelector('button').setAttribute('aria-label','Copy tracking number for package '+(index+1));
      pkg.append(el('p','Tracking number: '+shipment.tracking_number),copy);
    }
    const href=packageTrackingUrl(shipment,{allowHttp:true});
    if(href){
      const tracking=link(multiple?'Track package '+(index+1):'Track package',href);
      tracking.target='_blank';tracking.rel='noopener noreferrer';pkg.append(tracking);
    }else if(shipment.tracking_number&&shipment.carrier){
      pkg.append(el('p','Use this number on the carrier’s tracking page.','meta'));
    }else if(!shipment.tracking_number){
      pkg.append(el('p','Carrier tracking details are pending.','meta'));
    }
    section.append(pkg);
  }
  return section;
}
async function order(){
 const id=new URLSearchParams(location.search).get('id');if(!uuidPattern.test(id||''))throw new Error('Choose an order from your order history.');
 const [o,i,s,handoffs]=await Promise.all([client.from('orders').select('order_number,created_at,replacement_checkout,payment_status,fulfillment_status,subtotal_minor,shipping_minor,tax_minor,discount_minor,credit_minor,total_minor,refunded_minor,currency').eq('id',id).single(),client.from('order_items').select('id,revision_id,quantity,unit_price_minor,product_snapshot,personalization_snapshot').eq('order_id',id),client.from('shipments').select('carrier,tracking_number,tracking_url,shipped_at,delivered_at,returned_at').eq('order_id',id).order('shipped_at',{ascending:true,nullsFirst:false}).order('id',{ascending:true}),client.rpc('buyer_shirt_handoffs',{p_order:id})]);
 if(o.error)throw new Error('We couldn’t find that order in your account.');if(i.error)throw i.error;
 list.replaceChildren();
 if(unpaidOrder(o.data)||o.data.replacement_checkout)list.append(paymentPanel(id,o.data.order_number,()=>location.reload(),o.data.replacement_checkout));
 document.getElementById('page-title').textContent=`Order #${o.data.order_number}`;
 const details=el('section',undefined,'card');details.append(el('h2','Order summary'),el('p',paymentLabel(o.data)));
 const trackingRequested=location.hash==='#shipments';
 if(['paid','partially_refunded','refunded'].includes(o.data.payment_status)||s.data?.length||trackingRequested){
   details.append(shipmentSection(o.data,s));
 }
 const amounts=el('dl',undefined,'cost-rows');
 for(const [key,label] of [['subtotal_minor','Items'],['shipping_minor','Shipping'],['tax_minor','Tax'],['discount_minor','Discount'],['credit_minor','Store credit used'],['total_minor',o.data.refunded_minor>0?'Original total':'Total']]){
   const row=el('div',undefined,key==='total_minor'?'cost-total':'');
   const value=key==='shipping_minor'?shippingAmount(o.data[key],o.data.currency):money(o.data[key],o.data.currency);
   row.append(el('dt',label),el('dd',value));amounts.append(row);
 }
 details.append(amounts);
 if(o.data.refunded_minor>0){
   details.append(el('p','Refunded: '+money(o.data.refunded_minor,o.data.currency)),
     el('p','Net paid: '+money(o.data.total_minor-o.data.refunded_minor,o.data.currency)));
 }
 if(['paid','partially_refunded','refunded'].includes(o.data.payment_status))details.append(orderHelp(id,o.data));
 details.append(shoppingHelp(null,{orderNumber:o.data.order_number}));list.append(details);
 if(handoffs.error&&['paid','partially_refunded'].includes(o.data.payment_status))details.append(el('p','Shirt handoff status is temporarily unavailable.','meta'));
 for(const item of i.data){
   const card=el('section',undefined,'card');
   if(item.personalization_snapshot.occasion)card.append(el('p',item.personalization_snapshot.occasion.name,'eyebrow'));
   card.append(el('h2',item.product_snapshot.product_name||'Personalized shirt'),el('p',`Quantity ${item.quantity} · ${money(item.unit_price_minor,o.data.currency)} each`),el('p',item.personalization_snapshot.line1||''),el('p',item.personalization_snapshot.line2||''),el('p',`${item.product_snapshot.color||''} · ${item.product_snapshot.size||''}`));
   if(!handoffs.error)showHandoffs(card,(handoffs.data||[]).filter(row=>row.order_item_id===item.id));
   if(!unpaidOrder(o.data)&&uuidPattern.test(item.revision_id)){
     const actions=el('div',undefined,'card-actions'),again=reorderLink(o.data,item);
     if(again)actions.append(again);
     actions.append(link('Order another size','/checkout.html?revision='+item.revision_id+'&style='+encodeURIComponent(garmentId(item.product_snapshot))));
     card.append(actions);
   }
   list.append(card);
 }
 if(o.data.fulfillment_status==='delivered'||location.hash==='#share-your-story')mountShowcase(list,id).catch(()=>{});
 if(trackingRequested){
   const section=document.getElementById('shipments');
   section.focus({preventScroll:true});section.scrollIntoView();
 }
}
async function credits(){
 // Balances are grouped per currency; no conversion between currencies.
 const entries=[];let start=0;while(true){const page=await client.from('credit_ledger').select('id,amount_minor,currency,kind,created_at').order('created_at',{ascending:true}).order('id',{ascending:true}).range(start,start+499);if(page.error)throw page.error;entries.push(...page.data);if(page.data.length<500)break;start+=500;}const r={data:entries};
 list.replaceChildren();const balance=new Map();for(const e of r.data)balance.set(e.currency,(balance.get(e.currency)||0)+Number(e.amount_minor));
 if(!r.data.length)list.append(el('section','No spendable referral credit yet. New rewards become available when the referred order ships in full.','card'));
 for(const [currency,amount] of balance){const c=el('section',undefined,'card');c.append(el('h2',money(amount,currency)),el('p','Recorded store credit balance'));list.append(c);}
 const referrals=await client.rpc('my_referrals');if(referrals.error)throw referrals.error;for(const referral of referrals.data){const c=el('section',undefined,'card');c.append(el('h2',({under_review:'Referral credit under review',awaiting_shipment:'Credit pending shipment',disputed:'Credit on hold during payment review',qualified:'Referral credit earned',pending:'Referral awaiting payment',reversed:'Referral credit reversed',rejected:'Referral did not qualify'}[referral.status]||'Referral '+referral.status)),el('p',money(referral.reward_minor,referral.currency)+' · '+new Date(referral.created_at).toLocaleDateString()));list.append(c);}
 for(const e of [...r.data].reverse()){const row=el('article',undefined,'card');row.append(el('strong',`${money(e.amount_minor,e.currency)} · ${e.kind}`),el('p',new Date(e.created_at).toLocaleString(),'meta'));list.append(row);}
}
function personName(person){return person.handle?'@'+person.handle:'Private human';}
async function branch(branchKey=null,after=null){
  const {data,error}=await client.rpc('network_branch',{p_branch:branchKey,p_after:after});
  if(error)throw error;
  return data;
}
function fillBranch(container,page,parentKey,depth){
  const people=el('ul',undefined,'network-people');
  for(const person of page.children){
    const item=el('li'),row=el('div',undefined,'connection-row');
    const identity=el('div',undefined,'connection-identity');
    identity.append(el('span',personName(person),'connection-name'),
      el('span',depth===1?'Inspired by you':depth+' connections away','connection-distance'));
    row.append(identity);
    item.append(row);
    if(person.branch){
      const toggle=el('button','Show connections','secondary branch-toggle');
      const nested=el('div',undefined,'network-branch');
      nested.id='branch-'+person.branch;
      nested.hidden=true;
      toggle.setAttribute('aria-controls',nested.id);
      toggle.setAttribute('aria-expanded','false');
      toggle.setAttribute('aria-label','Show connections inspired by '+personName(person));
      let loaded=false;
      toggle.onclick=()=>act(toggle,async()=>{
        if(!loaded){
          const childPage=await branch(person.branch);
          if(childPage.children.length)fillBranch(nested,childPage,person.branch,depth+1);
          else nested.append(el('p','These connections are no longer visible.'));
          loaded=true;
        }
        nested.hidden=!nested.hidden;
        const action=nested.hidden?'Show':'Hide';
        toggle.textContent=action+' connections';
        toggle.setAttribute('aria-label',action+' connections inspired by '+personName(person));
        toggle.setAttribute('aria-expanded',String(!nested.hidden));
      });
      row.append(toggle);
      // Limit indentation on long chains so each branch remains readable on a phone.
      if(depth<3)nested.classList.add('indented');
      item.append(nested);
    }
    people.append(item);
  }
  container.append(people);
  if(page.next){
    const more=el('button','Show more people','secondary');
    more.onclick=()=>act(more,async()=>{
      const next=await branch(parentKey,page.next);
      fillBranch(container,next,parentKey,depth);
      more.remove();
    });
    container.append(more);
  }
}
async function network(offset,target){
 const account=await member();const r=await client.from('shirts').select('id,user_id,wearer_id,unit_number,qr_token,qr_state,story,story_public,design_public,created_at,shirt_addresses(code)').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+23);if(r.error)throw r.error;
 if(offset===0){
   const page=await branch();
   const section=el('section',undefined,'card network-card');
   section.append(el('h2','Who inspired me'),el('p',page.inspired_by?personName(page.inspired_by):'No introduction recorded.'));
   section.append(el('h2','People I inspired'));
   if(page.children.length)fillBranch(section,page,null,1);
   else section.append(el('p','Your first connection appears when someone buys their first shirt through yours.'));
   target.append(section);
   // Load separately after the existing network results are inserted.
   const impact=el('div',undefined,'network-card');section.before(impact);mountImpact(impact).then(shown=>{if(!shown)impact.remove();}).catch(()=>impact.remove());
 }
 if(!r.data.length&&offset===0)target.append(el('p','Your purchased shirts will appear here. Each shirt will have its own QR identity.','empty'));
 for(const shirt of r.data){const c=el('article',undefined,'card');c.append(el('h2','Shirt '+shirt.unit_number+' · '+shirt.qr_token.slice(-6)),el('p',new Date(shirt.created_at).toLocaleDateString()),el('p','QR status: '+shirt.qr_state));const qr=el('img');qr.className='qr-image';qr.alt='QR code linking to this shirt’s permanent page';qr.src=await qrPng(shirt.qr_token);const address=shirt.shirt_addresses?.code?printedShirtAddress(shirt.shirt_addresses.code):null;c.append(qr,address?link(address,'https://'+address):link('Open shirt page',shirtUrl(shirt.qr_token)));const downloadSvg=el('button','Download QR SVG','secondary');downloadSvg.onclick=()=>act(downloadSvg,async()=>download(await qrSvg(shirt.qr_token),'notai-shirt-'+shirt.qr_token+'.svg'));c.append(downloadSvg);const downloadPng=el('button','Download QR PNG','secondary');downloadPng.onclick=()=>act(downloadPng,async()=>{const a=el('a');a.href=await qrPng(shirt.qr_token);a.download='notai-shirt-'+shirt.qr_token+'.png';a.click();});c.append(downloadPng);if(shirt.qr_state==='pending')c.append(el('p','This code is reserved for your shirt. Scanning will work after payment is confirmed.'));
 if((shirt.wearer_id||shirt.user_id)===account.profile.id){
   if(shirt.qr_state==='active'){
     const sharing=shareActions({shareLabel:'Share my shirt',copyLabel:'Copy shirt link',
       url:shirtUrl(shirt.qr_token),copied:'Shirt link copied.'});
     qr.after(sharing,el('p','This link opens the same page as your QR code. Only the details you make public appear there.','meta'));
   }
   const form=el('form');const story=el('textarea');story.id='story-'+shirt.id;story.maxLength=1000;story.value=shirt.story;const label=el('label','The story behind this shirt (optional)');label.htmlFor=story.id;const publicStory=el('input');publicStory.type='checkbox';publicStory.checked=shirt.story_public;const sl=el('label');sl.className='check';sl.append(publicStory,el('span','Show my story to anyone who scans this shirt'));const publicDesign=el('input');publicDesign.type='checkbox';publicDesign.checked=shirt.design_public;const dl=el('label');dl.className='check';dl.append(publicDesign,el('span','Show my design on the public shirt page'));const save=el('button','Save shirt privacy','primary');save.type='submit';form.append(label,story,sl,dl,save);form.onsubmit=async e=>{e.preventDefault();await act(save,async()=>{requireWrites();const done=await client.rpc('shirt_settings',{p_id:shirt.id,p_story:customerText('shirt',story.value),p_story_public:publicStory.checked,p_design_public:publicDesign.checked});if(done.error)throw done.error;notify('Shirt story and privacy settings saved.');});};c.append(form);if(!shirt.wearer_id&&shirt.qr_state==='active')c.append(handoffControls(shirt.id));}else c.append(el('p','This shirt belongs to its wearer. They control its story and future referrals.'));target.append(c);
 }return r.data.length;
}
document.getElementById('archive-toggle')?.addEventListener('change',e=>{archived=e.target.checked;list.replaceChildren();loadPage(0);});
more?.addEventListener('click',()=>loadPage(nextOffset));
async function init(){demoEntry();if(demoActive()){location.replace('/try.html?tab='+mode);return;}const account=await member();if(!account){login(mode==='order'?location.pathname+location.search+(['#shipments','#share-your-story'].includes(location.hash)?location.hash:''):location.pathname);return;}if(!account.profile){notify('Finish your account profile first.','error');list.append(link('Complete my profile','/account.html'));return;}if(!writesEnabled)notify('Preview only. Design changes are disabled.');if(['designs','orders','network'].includes(mode))await loadPage(0);else await ({order,credits}[mode])();}
init().catch(fail);
