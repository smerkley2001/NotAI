import {protectView} from './private-view.js';
import {shareActions} from './share-actions.js';
import {customerText,messageParagraph} from './customer-text.js';
import {showReviewGuidance} from './design-guidance-ui.js';
import {shareCard} from './share-card.js';
import {measure,measuredSession,measureScan} from './growth-client.js';
import {attachSizeGuide} from './size-guide.js';
import {garmentChoice,choiceLabel} from './garment-choice.js';
import {tabWrite} from './tab-storage.js';
import {garments,garmentId,garmentFor,colorLabel,fabricColor} from './garments.js';
import {occasionOrderingOpen} from './occasion-ordering.js';
import {rememberScan,bindShirt} from './shirt-continuation.js';
import {demoActive,demoEntry} from './guest.js';
import {backArtwork} from './back-artwork.js';
import {validatePrintText} from './print-lettering.js';
import {client,member,requireWrites,notify,login,fail,writesEnabled} from './member.js';
import {validateDesign,uuidPattern,money,shirtSizes,compareVariantSizes} from './design-model.js';import {proofImage,artwork,shirtPreviewPair,updateShirtPreview} from './proof.js';import {shoppingHelp,shippingAmount,deliveryEstimate} from './shopping-help.js';import {download,qrSvg,qrPng,shirtUrl,shirtCodePattern,shirtTokenPattern,canonicalOrigin} from './qr.js';
const mode=document.body.dataset.page;const params=new URLSearchParams(location.search);const root=document.getElementById('items');
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function link(text,href){const a=el('a',text,'secondary');a.href=href;return a;}
function button(text,fn){const b=el('button',text,'secondary');b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){fail(e);}finally{b.disabled=false;}};return b;}
function token(){
  const t=params.get('token')||location.pathname.replace(/\/$/,'').split('/').pop();
  if(!shirtTokenPattern.test(t)&&!(mode==='shirt'&&shirtCodePattern.test(t)))throw new Error('That link is invalid.');
  return t;
}
function draft(design){const kept=tabWrite('notai-unsaved-design',JSON.stringify({name:'My inspired design',design:validateDesign(design)}));
  location.assign(kept?'/index.html':'/index.html?'+new URLSearchParams({from:mode,token:token()}));}
async function publicPage(){let keepOnAccount=false;const t=token();const rpc=mode==='share'?'read_share':'read_shirt';const r=await client.rpc(rpc,{p_token:t});if(r.error)throw r.error;if(!r.data)throw new Error(mode==='share'?'This design link is no longer available.':'This shirt link is not active.');root.replaceChildren();
 if(mode==='shirt'){root.append(el('h2',r.data.handle?'A shirt from @'+r.data.handle:'A shirt from another human.'));if(r.data.story)root.append(messageParagraph(r.data.story,'shirt-story'));else root.append(el('p','Their story is theirs to share. Make a shirt that tells yours.'));const source=shirtTokenPattern.test(t)?t:r.data.token;
   if(!shirtTokenPattern.test(source))throw new Error('This shirt link is not active.');
   const scan=rememberScan(source);measureScan(source);
   if(writesEnabled){
     const {data}=await client.auth.getSession();
     if(data.session?.user)await bindShirt(client,data.session.user,scan).catch(()=>{});
     else keepOnAccount=true;
   }}
 if(r.data.design){
   const d=validateDesign(r.data.design);
   const make=button('Make my own version',()=>draft(d));make.className='primary';
   const proof=el('details',undefined,'exact-proof');
   proof.append(el('summary','See front artwork'),proofImage(d));
   root.append(make,shirtPreviewPair(d),proof);
 }
 const occasion=r.data.occasion||r.data.design?.occasion;
 if(occasion?.slug)root.append(link('Explore '+occasion.name,'/occasions.html?slug='+encodeURIComponent(occasion.slug)));
 root.append(link('Start my own design','/'));
 if(keepOnAccount){const p=el('p','Continuing on another device? ');p.append(link('Sign in to keep this connection','/signin.html?next=/index.html'));root.append(p);}
 notify(mode==='shirt'?'A qualifying purchase from this link can earn the wearer $3 credit.':'This is a shared snapshot. Your edits create your own design.');}
function exactProofPair(d){
  const pair=el('div',undefined,'proof-pair exact-proof-pair');
  const back=new Image();back.className='proof-art';back.alt='Back print proof. Unique QR assigned after ordering.';
  back.style.background=fabricColor(d.shirt_color);back.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(backArtwork(d));
  for(const [side,image] of [['Front',proofImage(d)],['Back',back]]){
    const figure=el('figure');figure.append(el('figcaption',side+' print proof'),image);pair.append(figure);
  }
  return pair;
}
function reviewCard(d,choice,{proofOpen=false}={}){
  const card=el('section',undefined,'card purchase-artwork');
  const selection=el('p',choiceLabel(choice,d.shirt_color),'proof-selection');
  const pair=shirtPreviewPair({...d,...choice});
  const exact=el('details',undefined,'exact-proof');exact.open=proofOpen;
  exact.append(el('summary','Exact front and back print artwork'),el('p','These are the print proofs. The unique QR is assigned when you order.','meta'),exactProofPair(d));
  card.append(el('h2','Your one-of-a-kind shirt'),selection,pair,el('p','Representative garment mockups; fit and color may vary.','meta'),exact);
  showReviewGuidance(card,d);
  return {card,selection,pair,exact};
}
function costRows(entries){
  const list=el('dl',undefined,'cost-rows');
  for(const [label,value,emphasis] of entries){const row=el('div',undefined,emphasis?'cost-total':'');row.append(el('dt',label),el('dd',value));list.append(row);}
  return list;
}
function revisionUrl(path,revision,choice,design){
  const query=new URLSearchParams({revision});
  if(design)query.set('design',design);
  if(params.get('surprise')==='1'&&!params.has('gift'))query.set('surprise','1');
  if(choice.preferred_style)query.set('style',String(choice.preferred_style));
  if(choice.preferred_size)query.set('size',choice.preferred_size);
  return path+'?'+query;
}
async function proof(){
  const id=params.get('revision');
  if(!uuidPattern.test(id||''))throw new Error('Choose a saved design first.');
  if(!await member()){login(location.pathname+location.search);return;}
  const r=await client.from('design_revisions').select('*').eq('id',id).single();
  if(r.error)throw new Error('That saved design is unavailable.');
  const row=r.data,d=validateDesign(row),choice=garmentChoice(row,params);
  validatePrintText(d);
  if(d.occasion)root.append(el('p',d.occasion.name,'eyebrow'));
  const {card}=reviewCard(d,choice,{proofOpen:true});root.append(card);
  if(!choice.preferred_style||!choice.preferred_size)root.append(el('p','Choose the remaining shirt options at checkout.','meta'));
  root.append(el('p','Saved version '+row.revision_number+'.','meta'));
  const actions=el('div',undefined,'card-actions');
  if(uuidPattern.test(row.design_id||''))actions.append(link('Edit this design',revisionUrl('/index.html',id,choice,row.design_id)));
  const order=link('Continue to checkout',revisionUrl('/checkout.html',id,choice));order.className='primary';
  actions.classList.add('purchase-actions');actions.append(order);root.append(actions,button('Download artwork SVG',()=>download(artwork(d),'notai-front-artwork.svg')),shoppingHelp());
  notify('Review both sides. You can confirm your shirt and size at checkout.');
  measure('reviewed',{...d,...choice});
}
async function checkout(){const account=await member();if(!account){login(location.pathname+location.search);return;}if(!account.profile)throw new Error('Complete your account profile before ordering.');const id=params.get('revision');if(!uuidPattern.test(id||''))throw new Error('Choose a saved design to order.');const r=await client.from('design_revisions').select('*').eq('id',id).single();if(r.error)throw new Error('Design unavailable.');const d=validateDesign(r.data),choice=garmentChoice(r.data,params);validatePrintText(d);const {data:auth}=await client.auth.getSession();const response=await fetch('/api/shop-status',{headers:{Authorization:'Bearer '+auth.session.access_token}});const shop=await response.json();if(!response.ok)throw new Error(shop.error||'Ordering is temporarily unavailable.');const catalog=await client.from('product_variants').select('id,product_name,size_key,color_key,price_minor,currency,provider_product_id').eq('active',true);if(catalog.error)throw catalog.error;if(d.occasion){
   const collection=await fetch('/api/occasions?slug='+encodeURIComponent(d.occasion.slug));
   if(!collection.ok)throw new Error('This occasion is unavailable. Your design is saved.');
   const {occasion}=await collection.json();
   root.append(el('p',d.occasion.name,'eyebrow'));
   if(!occasionOrderingOpen(occasion)){
     root.append(proofImage(d),link('My saved designs','/designs.html'));notify('Ordering is closed for this occasion. Your design is saved.');return;
   }
   catalog.data=catalog.data.filter(v=>occasion.garment_colors.includes(v.color_key));
 }const variants={data:catalog.data.filter(v=>v.color_key===d.shirt_color)};const review=reviewCard(d,choice);root.append(review.card);
 const surprise=params.get('surprise')==='1'&&!params.get('gift');
 const reorder=!params.get('gift')&&!params.get('replaces')&&uuidPattern.test(params.get('reorder'))?params.get('reorder'):null;
 if(reorder)review.card.prepend(el('p','A new order with its own QR code. Lettering and symbols may have changed. Check the current proof, price, size and availability before paying.','page-guide'));
 let editLink;
 if(!params.get('gift')){
   const actions=el('div',undefined,'card-actions');
   if(uuidPattern.test(r.data.design_id||'')){
     editLink=link('Edit this design',revisionUrl('/index.html',id,choice,r.data.design_id));
     actions.append(editLink);
   }
   if(r.data.revision_number)actions.append(el('small','Saved version '+r.data.revision_number,'meta'));
   review.card.append(actions);
   review.exact.append(button('Download artwork SVG',()=>download(artwork(d),'notai-front-artwork.svg')));
 }
 if(surprise){
   review.card.append(el('p','A surprise gift · Enter their address at payment or have it sent to you. You can give them the shirt’s QR from Human Network after payment.','gift-instructions'));
 }else if(!params.get('gift')){
   const gift=el('details',undefined,'shopping-help gift-option');gift.append(el('summary','Buying for someone else?'),el('p','Let them choose their words and size. You review their design and pay. Their shirt grows their Human Network.'),link('Create a gift invitation','/gifts.html'));review.card.append(gift);
 }
 if(!shop.ordering_open){root.append(el('p',shop.message),link('Back to my saved designs','/designs.html'),shoppingHelp(shop));notify('Your design is saved. Ordering is currently closed.');return;}if(shop.owner_pilot)root.append(el('p','Owner sample checkout. This is a real purchase. Printful production requires your approval.','card'));
 if(!variants.data.length){
   const available=[...new Set(catalog.data.map(v=>v.color_key))].sort();
   const colors=el('section',undefined,'card');
   colors.append(el('h2',available.length?'Choose an available shirt color':'Your design is saved'),
     el('p',choiceLabel(choice,d.shirt_color)+'. There are no sizes available in that color right now.'));
   if(params.get('gift')){
     colors.append(el('p','This gift cannot be ordered in the chosen color. A new gift invitation lets the recipient choose an available shirt color.'),
       link('Back to my gift invitations','/gifts.html'));
   }else{
     colors.append(el('p',available.length?'Choose a color below to save a new copy and review both sides of your shirt.':'Your design is saved. Shirt ordering is currently unavailable.'));
     const choices=el('div',undefined,'card-actions');
     for(const color of available){
       const label=colorLabel(color);
       choices.append(button('Review in '+label,async()=>{
         requireWrites();
         const saved=await client.rpc('save_design',{p_design_id:null,p_expected_revision:0,
           p_name:'My '+color+' shirt',p_design:{...validateDesign({...d,shirt_color:color}),...choice}});
         if(saved.error)throw saved.error;
         if(await sameAccount())location.assign(revisionUrl('/checkout.html',saved.data.revision_id,choice));
       }));
     }
     colors.append(choices,link('Back to my saved designs','/designs.html'));
   }
   root.prepend(colors);
   notify('This shirt color is currently unavailable. Your design is saved.');
   return;
 }
 const variantId=params.get('variant'),preferredSize=choice.preferred_size;
 const sorted=variants.data.sort(compareVariantSizes);
 const chosen=variantId?sorted.find(v=>v.id===variantId):shirtSizes.includes(preferredSize)?
   sorted.find(v=>v.size_key===preferredSize&&garmentId(v)===(choice.preferred_style||71)):
   sorted.find(v=>v.size_key==='M')||sorted[0];
 const query=new URLSearchParams({color:d.shirt_color});
 if(chosen)query.set('variant',chosen.id);
 let stock={};
 try{
   const response=await fetch('/api/shirt-stock?'+query,{signal:AbortSignal.timeout(3500)});
   if(response.ok)stock=(await response.json()).stock||{};
 }catch{} // A slow preview must not block checkout. The server rechecks the submitted variant.
 const blocked=state=>state==='unavailable'||state==='unsupported';
 const stockLabel=state=>state==='unavailable'?'Out of stock':state==='unsupported'?'Unavailable for this print':state==='available'?'In stock':'Stock checked at checkout';
 const replacement=params.get('replaces');
 const scope=reorder?'reorder:'+reorder:(params.get('gift')||'')+(uuidPattern.test(replacement||'')?':replacement:'+replacement:'');
 const storageKey='notai-checkout:'+id+':'+scope;
 // Keep the active request identity even when this browser cannot persist it.
 let attempt=history.state?.checkoutAttempt;
 if(attempt?.storageKey!==storageKey){
   try{attempt=JSON.parse(sessionStorage.getItem(storageKey));}catch{attempt=null;}
   // A new visit to an ordinary checkout or reorder may start another purchase. A refresh or Back
   // always keeps the original attempt for that particular history entry.
   if(!params.get('gift')&&!replacement&&uuidPattern.test(attempt?.key||'')){
     try{
       const {data:previous,error}=await client.from('orders').select('payment_status,fulfillment_status')
         .eq('user_id',account.profile.id).eq('idempotency_key',attempt.key)
         .abortSignal(AbortSignal.timeout(5000)).maybeSingle();
       if(!error&&previous&&(['paid','partially_refunded','refunded'].includes(previous.payment_status)||
          (previous.payment_status==='failed'&&previous.fulfillment_status==='cancelled'))){
         attempt=null;
       }
     }catch{/* Retain the same key whenever payment status is uncertain. */}
   }
 }
 let key;
 if(!root.isConnected)return;
 const form=el('form',undefined,'card purchase-form');const summary=el('section',undefined,'purchase-costs');summary.setAttribute('aria-live','polite');const size=el('select');size.id='variant';const label=el('label','Shirt size');label.htmlFor=size.id;size.required=true;for(const v of sorted){const o=el('option',`${v.product_name} · ${v.size_key} · ${money(v.price_minor,v.currency)}`);o.value=v.id;o.disabled=blocked(stock[v.id]);o.textContent+=' · '+stockLabel(stock[v.id]);size.append(o);}const quantity=el('input');quantity.type='number';quantity.id='quantity';quantity.min='1';quantity.max='10';quantity.value=/^(?:[1-9]|10)$/.test(params.get('quantity')||'')?params.get('quantity'):'1';
 size.value=chosen?.id||'';
 // Existing return links can name a different variant from the original saved preference.
 const requestedStyle=variantId&&chosen?garmentId(chosen):choice.preferred_style;
 const missingStyle=requestedStyle&&!variants.data.some(v=>garmentId(v)===requestedStyle);
 const preferredUnavailable=blocked(stock[size.value])||(!params.get('gift')&&(missingStyle||(variantId||preferredSize)&&!size.value));
 if(preferredUnavailable||!variants.data.some(v=>!blocked(stock[v.id]))){
   if(params.get('gift')||!variants.data.some(v=>!blocked(stock[v.id]))){
     const reason=params.get('gift')?'The selected gift size is currently unavailable. Your gift selection is saved.':'All sizes in this shirt color are currently unavailable. Your design is saved.';
     root.append(el('p',reason),button('Check availability again',()=>location.reload()),link('My saved designs','/designs.html'));
     notify(reason);return;
   }
   notify(choiceLabel(choice,d.shirt_color)+' is currently unavailable. Choose a replacement to continue. Your design is saved.');
   size.value='';
 }
 if(params.get('gift')){
   if(!variantId||!size.value){notify('The size chosen for this gift is unavailable.');return;}
   quantity.readOnly=true;size.disabled=true;
 }else if(!size.value){
   const placeholder=el('option','Choose an available size');placeholder.value='';placeholder.disabled=true;
   size.prepend(placeholder);size.value='';
 }
 const style=el('select');style.id='garment-style';
 const styleLabel=el('label','Shirt style');styleLabel.htmlFor=style.id;
 const fit=el('p');fit.className='availability-note';
 for(const g of garments.filter(g=>variants.data.some(v=>garmentId(v)===g.id)))style.add(new Option(g.name,String(g.id)));
 const chosenRow=variants.data.find(v=>v.id===size.value);
 style.value=String(params.get('gift')?garmentId(chosenRow):requestedStyle||garmentId(chosenRow));
 if(!style.value&&missingStyle){
   const prompt=new Option('Choose an available shirt style','');prompt.disabled=true;
   style.prepend(prompt);style.value='';style.required=true;
 }else if(!style.value)style.selectedIndex=0;
 const selectStyle=(initial=false)=>{
   const previous=variants.data.find(v=>v.id===size.value)?.size_key||preferredSize||'M';
   for(const o of size.options){const row=variants.data.find(v=>v.id===o.value);o.hidden=!!row&&garmentId(row)!==Number(style.value);o.disabled=!row||o.hidden||blocked(stock[o.value]);}
   if(!(initial&&preferredUnavailable)&&!params.get('gift')&&(!size.selectedOptions[0]||size.selectedOptions[0].disabled)){
     size.value=variants.data.find(v=>garmentId(v)===Number(style.value)&&v.size_key===previous&&!blocked(stock[v.id]))?.id||'';
   }
   if(!size.value&&!params.get('gift')){
     if(![...size.options].some(o=>o.value==='')){const o=new Option('Choose an available size','');o.disabled=true;size.prepend(o);}
     size.value='';
   }
   fit.textContent=garmentFor(style.value)?.description||'';
 };
 selectStyle(true);style.disabled=!!params.get('gift');
 const wearers=el('p','Each shirt has its own QR. After payment, you can give an individual shirt to its wearer from Human Network.');
 const showWearers=()=>{wearers.hidden=!!params.get('gift')||Number(quantity.value)<2;};quantity.addEventListener('input',showWearers);showWearers();
 const ql=el('label','Quantity');ql.htmlFor=quantity.id;const check=el('input');check.type='checkbox';check.required=true;check.id='confirm-proof';const cl=el('label');cl.className='check';cl.append(check,el('span','I have reviewed the wording, color, and size of this saved design.'));const submit=el('button','Continue to secure checkout','primary');submit.type='submit';const credit=el('input');credit.type='checkbox';credit.checked=params.get('credit')==='true';credit.id='use-credit';const creditLabel=el('label');creditLabel.className='check';creditLabel.append(credit,el('span','Apply available store credit'));const feedback=el('p');feedback.setAttribute('role','alert');feedback.tabIndex=-1;feedback.hidden=true;form.append(el('h2','Confirm your order'),styleLabel,style,fit,label,size,link('Size and fit guide','/sizes.html'),ql,quantity,wearers,summary,creditLabel,cl,el('p','Tax and any applied credit are finalized by Stripe. Your order is confirmed only after payment.'+(params.get('gift')?' Enter the recipient’s delivery address in secure checkout.':''),'meta'),feedback,submit,el('p','Secure payment through Stripe.','checkout-secure'),shoppingHelp(shop));if(shop.fulfillment_note)form.insertBefore(el('p',shop.fulfillment_note,'meta'),summary);
 const delivery=el('p',deliveryEstimate+' ','meta');
 const policies=link('Delivery & returns','/help.html#delivery');policies.className='page-link';policies.target='_blank';policies.rel='noopener';
 delivery.append(policies);form.insertBefore(delivery,creditLabel);
 const layout=el('div',undefined,'purchase-layout');layout.append(review.card,form);root.append(layout);
 measure('reviewed',{...d,...choice});measure('checkout_view');
 attachSizeGuide(form.querySelectorAll('a[href="/sizes.html"]'),style,'Back to checkout',{
   available:v=>!blocked(stock[v.id])&&v.color_key===d.shirt_color&&variants.data.some(row=>row.id===v.id),
   apply:v=>{
     if(style.disabled||size.disabled||unlock||params.get('gift')||blocked(stock[v.id]))return false;
     style.value=String(garmentId(v));style.dispatchEvent(new Event('change'));
     size.value=v.id;size.dispatchEvent(new Event('change'));return true;
   }
 });
 // A saved revision includes the fabric color. A new color gets its own proof.
 const colorChoices=el('details',undefined,'shopping-help checkout-colors');
 const colorOptions=el('div',undefined,'card-actions');
 colorChoices.append(el('summary','Change color · '+colorLabel(d.shirt_color)),el('p','Choose another color in this style and size to review a new saved copy. Your original stays in My designs. Stock is checked on the new copy.','meta'),colorOptions);
 if(!params.get('gift')&&!params.get('replaces'))form.insertBefore(colorChoices,ql);
 function showColors(selected){
   if(!colorChoices.isConnected)return;
   const matches=catalog.data.filter(v=>v.color_key!==d.shirt_color&&garmentId(v)===selected.preferred_style&&v.size_key===selected.preferred_size);
   colorChoices.hidden=!matches.length;
   const key=selected.preferred_style+'-'+selected.preferred_size;
   if(colorChoices.dataset.key===key)return;
   colorChoices.dataset.key=key;
   colorOptions.replaceChildren();
   for(const v of matches){
     const b=button('Save in '+colorLabel(v.color_key)+' · '+money(v.price_minor,v.currency),async()=>{
       if(unlock)return;
       requireWrites();
       lockCheckout();
       try{
         const saved=await client.rpc('save_design',{p_design_id:null,p_expected_revision:0,
           p_name:'My '+colorLabel(v.color_key)+' shirt',p_design:{...validateDesign({...d,shirt_color:v.color_key}),...selected}});
         if(saved.error)throw saved.error;
         const next=new URL(revisionUrl('/checkout.html',saved.data.revision_id,selected),location.href);
         if(quantity.validity.valid)next.searchParams.set('quantity',quantity.value);
         if(credit.checked)next.searchParams.set('credit','true');
         if(await sameAccount())location.assign(next);
       }catch(error){unlock?.();throw error;}
     });
     b.type='button';colorOptions.append(b);
   }
 }
 function refreshOrderEstimate(){
   const chosen=variants.data.find(v=>v.id===size.value);
   const count=Number(quantity.value),validCount=Number.isInteger(count)&&count>=1&&count<=10;
   const selected={preferred_style:chosen?garmentId(chosen):Number(style.value)||null,preferred_size:chosen?.size_key||null};
   if(editLink)editLink.href=revisionUrl('/index.html',id,selected,r.data.design_id);
   showColors(selected);
   review.selection.textContent=choiceLabel(selected,d.shirt_color);
   if(selected.preferred_style&&review.pair.dataset.product!==String(selected.preferred_style)){
     review.pair.dataset.product=String(selected.preferred_style);
     for(const mockup of review.pair.querySelectorAll('.shirt-mockup'))updateShirtPreview(mockup,{...d,...selected});
   }
   summary.replaceChildren(el('h3','Order estimate'));
   if(chosen&&validCount){
     const shirts=chosen.price_minor*count,shipping=shop.shipping_minor,hasShipping=Number.isInteger(shipping)&&shipping>=0;
     const entries=[['Shirts ('+count+' × '+money(chosen.price_minor,chosen.currency)+')',money(shirts,chosen.currency)],['U.S. shipping',shippingAmount(shipping,chosen.currency)]];
     if(hasShipping)entries.push(['Subtotal before tax & credit',money(shirts+shipping,chosen.currency),true]);
     summary.append(costRows(entries),el('p','Prices are held for 24 hours after checkout is created.','meta'));
   }else summary.append(el('p','Choose an available shirt size and a quantity of 1–10.','meta'));
 }
 function requestKey({restart=false}={}){
   refreshOrderEstimate();
   const signature=[size.value,quantity.value,credit.checked].join(':');
   if(!restart&&attempt?.signature===signature&&uuidPattern.test(attempt.key)){
     key=attempt.key;
   }else{
     key=crypto.randomUUID();
     attempt={storageKey,signature,key};
     try{sessionStorage.setItem(storageKey,JSON.stringify(attempt));}catch{}
   }
   try{history.replaceState({...history.state,checkoutAttempt:attempt},'');}catch{}
 }
 quantity.addEventListener('input',()=>{check.checked=false;refreshOrderEstimate();});
 requestKey();
 style.onchange=()=>{selectStyle();submit.hidden=false;check.checked=false;requestKey();};
 credit.onchange=requestKey;
 size.onchange=quantity.onchange=()=>{check.checked=false;requestKey();};
 // Capture the order before the first await. A stock response belongs to the
 // submitted variant, even if the browser restores a different selection.
 let unlock=null;
 function lockCheckout(){
   const controls=[style,size,quantity,credit,check,submit,...colorOptions.children].filter(input=>!input.disabled);
   const label=submit.textContent;
   for(const input of controls)input.disabled=true;
   submit.textContent='Opening secure checkout…';
   form.setAttribute('aria-busy','true');
   unlock=()=>{
     for(const input of controls)input.disabled=false;
     submit.textContent=label;
     form.removeAttribute('aria-busy');
     unlock=null;
   };
 }
 window.addEventListener('pageshow',event=>{if(event.persisted)unlock?.();});
 form.onsubmit=async e=>{
   e.preventDefault();
   if(unlock||submit.hidden)return;
   requestKey();
   const submitted={
     revision_id:id,variant_id:size.value,quantity:Number(quantity.value),proof_confirmed:check.checked,
     displayed_price_minor:variants.data.find(v=>v.id===size.value)?.price_minor,
     displayed_shipping_minor:shop.shipping_minor,use_credit:credit.checked,request_key:key,gift:params.get('gift'),
     ...(uuidPattern.test(replacement||'')?{replaces:replacement}:{})
   };
   lockCheckout();
   feedback.hidden=true;
   try{
     requireWrites();
     const {data:{session}}=await client.auth.getSession();
     if(!session||session.user.id!==account.user.id||!await sameAccount())throw Error('Sign in to the same account and review your order again.');
     await bindShirt(client,session.user);
     const analyticsSession=measuredSession();
     const response=await fetch('/api/checkout',{
       method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
       body:JSON.stringify({...submitted,...(analyticsSession?{analytics_session:analyticsSession}:{})})
     });
     const result=await response.json();
     if(!await sameAccount())return;
     if(!response.ok){
       if(blocked(result.stock_state)){
         const variant=submitted.variant_id;
         stock[variant]=result.stock_state;
         const option=[...size.options].find(o=>o.value===variant);
         if(option){
           option.disabled=true;
           option.textContent=option.textContent.replace(/ · (In stock|Stock checked at checkout)$/, ' · '+stockLabel(result.stock_state));
         }
         if(!submitted.gift){
           if(size.value===variant){
             if(![...size.options].some(o=>o.value==='')){
               const prompt=new Option('Choose an available size','');prompt.disabled=true;size.prepend(prompt);
             }
             size.value='';
           }
           check.checked=false;
           requestKey();
         }
         if(submitted.gift||!variants.data.some(v=>!blocked(stock[v.id]))){
           submit.hidden=true;form.append(button('Check availability again',()=>location.reload()));
         }
       }
       if(result.checkout_state==='checking'&&uuidPattern.test(result.order_id||'')){
         submit.hidden=true;
         form.append(link('Check payment on this order','/order.html?id='+result.order_id));
         throw Error('Your shirt is reserved. Open the existing order to check Stripe before continuing.');
       }
       if(result.checkout_state==='finished'){
         submit.hidden=true;
         form.append(link('View existing order',uuidPattern.test(result.order_id||'')?'/order.html?id='+result.order_id:'/orders.html'));
       }
       if(response.status===409&&result.checkout_state==='restart')requestKey({restart:true});
       throw Error(result.error||'Checkout could not open. Please try again.');
     }
     const destination=new URL(result.url);
     if(destination.hostname!=='checkout.stripe.com'||destination.protocol!=='https:')throw Error('Invalid checkout destination');
     location.assign(destination.href);
   }catch(e){
     unlock?.();
     refreshOrderEstimate();
     feedback.textContent=e instanceof TypeError?'The connection was interrupted. Check your connection and try again with the same selection.':e.message;
     feedback.className='message error';feedback.hidden=false;feedback.focus();
   }
 };
}
function giftSharing(invite){
  const box=el('div',undefined,'gift-sharing');
  const text='I’d love to give you a Not AI, Just I. shirt! Choose your design and size, and I’ll review it and pay. Use this private link to get started.';
  box.append(el('p','Share only with your recipient. The invitation includes this message and your private link.','meta'),
    el('p',text),shareActions({shareLabel:'Share gift invitation',copyLabel:'Copy invitation message',
      text,url:canonicalOrigin+'/gift/'+invite,copied:'Invitation and link copied.'}),
    button('Make a private gift card',()=>shareCard({gift:true,invite})));
  return box;
}
function invitationCard(g){
  const card=el('section',undefined,'card');
  const heading=g.status==='submitted'?'Your recipient chose a design':'Gift invitation';
  card.append(el('h2',heading),el('p','Invitation · '+g.token.slice(-8),'eyebrow'),
    messageParagraph(g.message||'No personal message.'),el('p','Status: '+g.status));
  if(g.design){
    card.append(proofImage(validateDesign(g.design)));
    if(g.status==='submitted')card.append(button('Review and buy this gift',async()=>{
      requireWrites();
      const saved=await client.rpc('save_design',{p_design_id:null,p_expected_revision:0,p_name:'Gift design',p_design:validateDesign(g.design)});
      if(saved.error)throw saved.error;
      if(await sameAccount())location.assign('/checkout.html?revision='+saved.data.revision_id+'&gift='+g.token+'&variant='+g.variant_id);
    }));
  }
  const url=canonicalOrigin+'/gift/'+g.token;
  if(g.status==='invited'){
    const out=el('input');out.readOnly=true;out.value=url;
    out.setAttribute('aria-label','Gift invitation link');
    card.append(out,giftSharing(g.token));
  }
  if(['invited','submitted'].includes(g.status)){
    const close=button('Close invitation',async()=>{
      requireWrites();
      const result=await client.rpc('gift_invite',{p_message:'',p_close:g.token});
      if(result.error)throw result.error;
      const closed=invitationCard({...g,status:'closed'});
      card.replaceWith(closed);closed.tabIndex=-1;closed.focus();
      notify('Invitation closed. This private link no longer works.');
    });
    card.append(link('Open invitation',url),close);
  }
  return card;
}
async function gifts(){
  const account=await member();
  if(!account){login('/gifts.html');return;}
  if(!account.profile)throw new Error('Complete your profile first.');
  const form=el('form'),label=el('label','Message for your recipient');
  const message=el('textarea');message.id='gift-message';message.maxLength=500;label.htmlFor=message.id;
  const submit=el('button','Create gift invitation','primary');submit.type='submit';
  form.append(label,message,el('p','Let someone choose a design first. This invitation does not charge you. After your recipient chooses a design and size, you can review and purchase it.'),submit);
  root.append(form);
  const created=new Set();
  form.onsubmit=async event=>{
    event.preventDefault();if(submit.disabled)return;
    const draft=message.value;
    submit.disabled=true;
    try{
      requireWrites();
      const note=customerText('gift',draft);
      const result=await client.rpc('gift_invite',{p_message:note,p_close:null});
      if(result.error)throw result.error;
      created.add(result.data);
      const card=invitationCard({token:result.data,status:'invited',message:note});
      form.after(card);
      if(message.value===draft){
        message.value='';
        card.querySelector('input').focus();
      }
      notify('Invitation created. Share it privately with your recipient.');
    }catch(error){fail(error);}finally{submit.disabled=false;}
  };
  const r=await client.rpc('gift_submissions');if(r.error)throw r.error;
  for(const g of r.data)if(!created.has(g.token))root.append(invitationCard(g));
}
async function gift(){
  const t=token();
  const r=await client.rpc('read_gift',{p_token:t});
  if(r.error)throw r.error;
  if(!r.data)throw new Error('This invitation is unavailable.');
  root.append(messageParagraph(r.data.message));
  if(r.data.status!=='invited'){notify('This invitation is no longer open for a choice.');return;}
  const invitation='/gift/'+t;
  const revision=params.get('revision');
  const selected=uuidPattern.test(revision||'');
  root.append(el('p','Check the design, shirt style and size before sharing. Only the gift giver will receive your choice. They review and pay for the shirt.'));
  if(!selected)root.append(link('Create my design','/index.html?gift='+t));
  const account=await member();
  if(!account?.profile){
    root.append(link(account?'Complete my profile to choose a shirt':'Sign in to choose a design',
      (account?'/account.html':'/signin.html')+'?next='+encodeURIComponent(invitation)));
    notify(account?'Finish your profile, then choose a design for this gift.':'Sign in to keep your design and gift choice in your own account.');return;
  }
  const more=button('Load more designs',()=>loadDesigns());
  more.hidden=true;
  root.append(more);
  let offset=0;
  async function loadDesigns(){
    if(!await sameAccount())return;
    const designs=await client.rpc('list_my_designs',{p_archived:false,p_offset:offset});
    if(designs.error)throw designs.error;
    if(!await sameAccount())return;
    await showDesigns(designs.data);
    offset+=designs.data.length;
    more.hidden=designs.data.length<24;
  }
  async function showDesigns(designs){
    const collections=designs.some(d=>d.revision.occasion)?(await (await fetch('/api/occasions')).json()).occasions||[]:[];
    const catalog=await client.from('product_variants').select('id,color_key,size_key,product_name,provider_product_id,price_minor,currency').eq('active',true);
    if(catalog.error)throw catalog.error;
    for(const d of designs){
      const row=d.revision,choice=garmentChoice(row),card=el('section',undefined,'card');
      card.append(el('h2',d.name),proofImage(validateDesign(row)));
      root.insertBefore(card,more);
      if(row.occasion){
        const collection=collections.find(item=>item.id===row.occasion.id);
        if(!occasionOrderingOpen(collection)||!collection.garment_colors.includes(row.shirt_color)){
          card.append(el('p','This occasion design is unavailable for a gift order right now.'));continue;
        }
      }
      const options=catalog.data.filter(v=>v.color_key===row.shirt_color).sort(compareVariantSizes);
      if(!options.length){card.append(el('p','No shirts are available in this color. Choose another design.'));continue;}
      const sizes=el('select');
      sizes.setAttribute('aria-label','Gift shirt size for '+d.name);
      sizes.add(new Option('Choose a shirt style and size',''));
      for(const v of options)sizes.add(new Option((garmentFor(garmentId(v))?.name||v.product_name)+' · '+v.size_key+' · '+money(v.price_minor,v.currency),v.id));
      const exact=options.find(v=>garmentId(v)===(choice.preferred_style||71)&&v.size_key===choice.preferred_size);
      sizes.value=exact?.id||'';
      if(!exact&&choice.preferred_size)card.append(el('p','Your saved size or style is unavailable. Choose an alternative before sharing.'));
      const share=button('Share this choice with the giver',async()=>{
        requireWrites();
        const variant=sizes.value;
        if(!variant){sizes.focus();throw new Error('Choose a shirt style and size before sharing.');}
        sizes.disabled=true;
        try{
          const {data}=await client.auth.getSession();
          if(data.session?.user.id!==account.user.id)throw new Error('Sign back in to the same account before sharing this choice.');
          const done=await client.rpc('gift_reply',{p_token:t,p_revision:row.id,p_variant:variant});
          if(done.error)throw done.error;
          notify('Your design choice has been shared. The giver can now review and purchase your shirt.');
          root.replaceChildren(el('p','Your choice is saved.'));
        }finally{sizes.disabled=false;}
      });
      card.append(el('p',colorLabel(row.shirt_color)),sizes,share);
      if(selected&&uuidPattern.test(row.design_id||''))card.append(link('Keep editing','/index.html?design='+row.design_id+'&gift='+t));
    }
  }
  if(!selected){await loadDesigns();return;}
  root.append(link('Choose another design',invitation));
  const saved=await client.from('design_revisions').select('*').eq('id',revision).single();
  if(saved.error||!saved.data)throw new Error('This design is unavailable. Choose another saved design.');
  await showDesigns([{name:'Your gift choice',revision:saved.data}]);
}

async function shares(){const account=await member();if(!account){login('/shares.html');return;}const r=await client.from('design_shares').select('token,created_at,revoked_at').order('created_at',{ascending:false});if(r.error)throw r.error;if(!r.data.length)root.append(el('p','No shared links yet. Save a design, then choose Share saved design in the editor.'));for(const share of r.data){const c=el('section',undefined,'card');c.append(el('h2',share.revoked_at?'Revoked link':'Shared design link'));const out=el('input');out.readOnly=true;out.value=canonicalOrigin+'/d/'+share.token;out.setAttribute('aria-label','Share link');c.append(out);if(!share.revoked_at)c.append(button('Revoke link',async()=>{requireWrites();const done=await client.rpc('share_design',{p_revision:null,p_revoke:share.token});if(done.error)throw done.error;location.reload();}));root.append(c);}}
demoEntry();
const sameAccount=['share','shirt'].includes(mode)?null:protectView(client);
if(demoActive()&&['shares','gifts','checkout','proof'].includes(mode)){location.replace('/try.html?tab='+(['proof','checkout'].includes(mode)?'designs':mode));}else ({shares,share:publicPage,shirt:publicPage,proof,checkout,gifts,gift}[mode])().catch(fail);
