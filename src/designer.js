import {protectView} from './private-view.js';
import {shareCard} from './share-card.js';
import {attachSizeGuide} from './size-guide.js';
import {garmentChoice,choiceLabel} from './garment-choice.js';
import {tabRead,tabRemove,tabWrite} from './tab-storage.js';
import {shirtCodePattern,shirtTokenPattern} from './qr.js';
import {draftOwner,draftStorageKey} from './shirt-continuation.js';
import {giftPath} from './profile.js';
import {garments,garmentFor,garmentId,shirtColors,colorLabel,fabricColor,illustratedBlank,printInk} from './garments.js';
import {setGarmentMockup} from './garment-mockup.js';
import {mountWordingHelp} from './wording-help.js';
import {mountInspiration} from './inspiration-gallery.js';
import {mountDesignGuidance,showReviewGuidance} from './design-guidance-ui.js';
import {measure} from './growth-client.js';
import {demoActive,readDrafts,saveDraft,demoEntry,demoBanner} from './guest.js';
import {occasionEditor} from './occasion-editor.js';
import {iconNode} from './icons-svg.js';
import {artwork,shirtPreview,shirtPreviewPair,updateShirtPreview} from './proof.js';
import {unsupportedCharacters,lettering} from './print-lettering.js';
import {backArtwork} from './back-artwork.js';
import {client,member,requireWrites,notify,login,fail,writesEnabled} from './member.js';
import {icons,fonts,validateDesign,validateName,validateWording,lineProblem,uuidPattern,shirtSizes,money} from './design-model.js';

const giftReturn=giftPath('/gift/'+new URLSearchParams(location.search).get('gift'));
const isGift= ()=>document.getElementById('gift-for-them').checked;
function giftMode(enabled){
  if(giftReturn)enabled=false;
  document.querySelector('input[name="purpose"][value="'+(enabled?'gift':'self')+'"]').checked=true;
  document.getElementById('gift-intent').hidden=!enabled;
}
giftMode(new URLSearchParams(location.search).get('surprise')==='1');
document.querySelector('.order-purpose').onchange=()=>{
  giftMode(isGift());updateProofLink();
  if(dirty)rememberDraft();
  const url=new URL(location.href);
  if(isGift())url.searchParams.set('surprise','1');else url.searchParams.delete('surprise');
  window.history.replaceState(window.history.state,'',url);
};
let draftId=null;
let current=null,revision=0,dirty=false,loading=false,account=null;
// Each edit is already saved to this tab with the original user's ID.
const sameAccount=demoActive()?null:protectView(client,()=>{dirty=false;});
let editVersion=0,pendingSave=null,proofHref=null,initialization;
const name=document.getElementById('design-name');
const save=document.getElementById('save-design');
const copy=document.getElementById('save-copy');
const restore=document.getElementById('restore-revision');
const history=document.getElementById('design-history');
const revisionSelect=document.getElementById('revision-select');
const proofLink=document.getElementById('proof-link');
const sizeInput=document.getElementById('shirt-size');
const draftKey=(id=current)=>draftStorageKey(giftReturn,account?.user.id,id);
function readDraft(key){
  try{
    const saved=JSON.parse(tabRead(key));
    if(!saved||typeof saved.name!=='string'||saved.name.length>120)return null;
    if(saved.account_id&&saved.account_id!==account?.user.id)return null;
    if(saved.design_id&&!saved.account_id)return null;
    if(!saved.account_id&&draftOwner(giftReturn)&&draftOwner(giftReturn)!==account?.user.id)return null;
    saved.design=validateDesign(saved.design);
    return saved;
  }catch{return null;}
}
let selectedOccasion=null;
const originalRead=window.notaiDesigner.read;
window.notaiDesigner.read=()=>({...originalRead(),...(selectedOccasion?{occasion:selectedOccasion}:{})});
const starter=document.getElementById('starter');
const starters={
  soccer:['modest, but handsome','and a great soccer player','soccer'],
  family:['proud of my people','and always cheering them on','heart'],
  creative:['made of stories','and a little imagination','art'],
  quiet:['quietly curious','and still figuring it out','books']
};
let chosenStarter='';
function syncStarter(){
  if(chosenStarter){
    const [first,second,key]=starters[chosenStarter],d=payload();
    if(d.occasion||d.line1!==first||d.line2!==second||d.icon_key!==key)chosenStarter='';
  }
  starter.value=chosenStarter;
}
const occasions=occasionEditor({
  read:payload,change:d=>{apply(d);changed();},
  edited:()=>Boolean(dirty||current||draftId),
  onIdea:idea=>{measure('idea_used',{idea});measure('personalized');},
  customWords:()=>Boolean(current||draftId||['l1','l2'].some(id=>document.getElementById(id).value!==document.getElementById(id).defaultValue))
});
// Choosing a standard icon explicitly replaces the uploaded occasion symbol.
document.getElementById('icons').addEventListener('click',event=>{
  if(event.target.closest('button')&&selectedOccasion?.symbol){
    const {symbol,...occasion}=selectedOccasion;selectedOccasion=occasion;
  }
},true);
for(const id of ['icons','colors'])document.getElementById(id)?.addEventListener('click',()=>occasions.render());
const fontInput=document.getElementById('font'),fontCards=document.getElementById('font-cards');
const fontRefs=new Map();
for(const [key,value] of Object.entries(fonts)){
  const card=document.createElement('label');card.className='font-card';
  const radio=document.createElement('input');radio.type='radio';radio.name='font-card';radio.value=value;
  const text=document.createElement('span');text.textContent=fontInput.querySelector('option[value="'+value+'"]').textContent;
  const example=new Image(240,37);example.alt='';example.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 37">'+lettering('Not AI, Just I.',{key,weight:700,size:23,x:120,y:27,maxWidth:220,fill:'#173139'})+'</svg>');
  const copy=document.createElement('span');copy.className='font-card-copy';copy.append(example,text);card.append(copy,radio);fontCards.append(card);
  radio.addEventListener('change',()=>{if(radio.checked){fontInput.value=value;fontInput.dispatchEvent(new Event('input',{bubbles:true}));}});
  fontRefs.set(value,radio);
}
fontInput.hidden=true;document.getElementById('font-label').hidden=true;document.getElementById('font-choices').hidden=false;
const accentNames={'#22b8ff':'Sky blue','#ff4fa3':'Pink','#8b5cf6':'Violet','#20c997':'Mint','#ff8a00':'Orange','#e63946':'Red','#f5c542':'Gold','#f8f9fa':'White','#111111':'Black'};
const symbolNames={soccer:'Soccer',volleyball:'Volleyball',basketball:'Basketball',guitar:'Music',art:'Art',paw:'Pets',books:'Books',star:'Star',heart:'Heart',gaming:'Gaming',tree:'Tree'};
let catalogPrices=[];
let catalogLoaded=false;
const styleInput=document.getElementById('shirt-style');
for(const garment of garments)styleInput.add(new Option(garment.name,String(garment.id)));
let preferredStyle=new URLSearchParams(location.search).get('style');
try{preferredStyle||=sessionStorage.getItem('notai-preferred-style');}catch{}
styleInput.value=String(garmentFor(preferredStyle)?.id||71);
const refreshGuide=attachSizeGuide(document.querySelectorAll('.wrap a[href="/sizes.html"]'),styleInput,'Back to my design',{
  available:v=>v.color_key===window.notaiDesigner.read().shirt&&canUse(v),
  apply:useVariant
});
function selection(){return {preferred_style:Number(styleInput.value),preferred_size:sizeInput.value};}
function setChoice(source,params){
  const choice=garmentChoice(source,params);
  if(choice.preferred_style)styleInput.value=String(choice.preferred_style);
  if(choice.preferred_size)sizeInput.value=choice.preferred_size;
  refreshGuide();
}
window.notaiDesigner.productId=()=>Number(styleInput.value);
let mockupView='model',catalogFailed=false;
const garmentCards=document.getElementById('garment-cards');
const cardRefs=new Map();
for(const g of garments){
  const card=document.createElement('label');card.className='garment-card';
  const choice=document.createElement('input');choice.type='radio';choice.name='garment-style-card';choice.value=String(g.id);
  const media=document.createElement('span');media.className='garment-card-media';
  const photo=new Image(76,95);photo.alt='';photo.loading='lazy';photo.referrerPolicy='no-referrer';
  const source=document.createElement('small');source.className='garment-source';
  media.append(photo,source);
  const copy=document.createElement('span');copy.className='garment-card-copy';
  const title=document.createElement('strong');title.textContent=g.label;
  const name=document.createElement('span');name.className='garment-model';name.textContent=g.name;
  const fit=document.createElement('span');fit.className='garment-fit';fit.textContent=g.fit;
  const description=document.createElement('span');description.className='garment-description';description.textContent=g.description;
  const price=document.createElement('span');price.className='garment-card-price';
  copy.append(title,name,fit,description,price);
  card.append(media,copy,choice);garmentCards.append(card);
  choice.addEventListener('change',()=>{if(!choice.checked)return;styleInput.value=choice.value;styleInput.dispatchEvent(new Event('change',{bubbles:true}));});
  cardRefs.set(g.id,{card,choice,photo,source,price});
}
styleInput.hidden=true;document.getElementById('shirt-style-label').hidden=true;
document.getElementById('garment-choices').hidden=false;
function refreshGarmentCards(color){
  for(const g of garments){
    const {choice,photo,source,price,card}=cardRefs.get(g.id);
    const rows=catalogPrices.filter(v=>garmentId(v)===g.id);
    const exact=rows.find(v=>v.color_key===color&&v.size_key===sizeInput.value);
    const floor=rows.reduce((low,v)=>!low||v.price_minor<low.price_minor?v:low,null);
    const image=rows.find(v=>v.color_key===color&&v.catalog_image_url)?.catalog_image_url;
    const key=color+'|'+(image||'');
    if(photo.dataset.sourceKey!==key){
      const fallback=illustratedBlank(color,'front',g.id);
      photo.dataset.sourceKey=key;
      photo.onerror=()=>{if(photo.dataset.sourceKey!==key)return;photo.onerror=null;photo.src=fallback;source.textContent='Illustration';};
      photo.src=image||fallback;
      source.textContent=image?'Supplier photo':'Illustration';
    }
    choice.checked=String(g.id)===styleInput.value;
    choice.disabled=catalogLoaded&&!rows.length;
    card.classList.toggle('unavailable',choice.disabled);
    price.textContent=catalogFailed?'Price unavailable':!catalogLoaded?'Checking price…':exact?money(exact.price_minor,exact.currency):floor?'From '+money(floor.price_minor,floor.currency):'Not currently offered';
  }
}
window.notaiRenderBlank=(color,side)=>setGarmentMockup(document.getElementById('shirtPhoto'),{
  color,side,product:styleInput.value,view:mockupView,
  onKind:kind=>{document.getElementById('mockup-caption').textContent=kind==='model'
    ?'Representative model preview · fit varies by shirt style. Colors are illustrative.'
    :mockupView==='model'?'Garment illustration · model preview unavailable or loading.':'Garment illustration · use the supplier photo and size guide for actual fit.';}
});
for(const [id,view] of [['model-view','model'],['garment-view','garment']]){
  document.getElementById(id).addEventListener('click',()=>{
    mockupView=view;
    for(const [button,value] of [['model-view','model'],['garment-view','garment']])document.getElementById(button).setAttribute('aria-pressed',String(value===view));
    window.notaiRenderBlank(window.notaiDesigner.read().shirt,document.getElementById('front').style.display==='none'?'back':'front');
  });
}
function canUse(row){
  const swatch=[...document.querySelectorAll('#shirts .shirt')].find(s=>s.dataset.color===row.color_key);
  return !!swatch&&swatch.dataset.occasionUnavailable!=='true'&&catalogPrices.some(v=>
    garmentId(v)===garmentId(row)&&v.size_key===row.size_key&&v.color_key===row.color_key);
}
function useVariant(row){
  if(!canUse(row)||!garmentFor(garmentId(row)))return false;
  const design={...payload(),shirt_color:row.color_key};
  styleInput.value=String(garmentId(row));sizeInput.value=row.size_key;
  apply(design);
  try{sessionStorage.setItem('notai-preferred-style',styleInput.value);}catch{}
  refreshGuide();displayPrice();changed();
  notify('Selected '+choiceLabel(selection(),row.color_key)+'. Your wording and artwork are unchanged.');
  measure('personalized');return true;
}
const comparison=document.getElementById('compare-colors');
const comparisonGrid=comparison.querySelector('.color-comparisons');
const comparisonButtons=new Map();
let comparisonRows=[],comparisonQueued=false;
function queueComparison(){
  if(comparison.hidden||!comparison.open||comparisonQueued)return;
  comparisonQueued=true;
  queueMicrotask(()=>{comparisonQueued=false;renderComparison();});
}
function compareColors(rows){
  comparisonRows=rows.filter(v=>garmentId(v)===Number(styleInput.value));
  comparison.hidden=comparisonRows.length<2;
  if(comparison.hidden)comparison.open=false;
  queueComparison();
}
function renderComparison(){
  if(comparison.hidden||!comparison.open)return;
  const design=payload();
  comparison.querySelector('p').textContent=garmentFor(styleInput.value).label+' · Size '+sizeInput.value+
    '. Choose a color below. Illustrations are approximate. Stock is checked at checkout.';
  // Use the existing swatch order and click path. Keep the same buttons focused
  // as the selection or wording changes, and render the artwork once per ink.
  const artworkByInk=new Map();
  for(const swatch of document.querySelectorAll('#shirts .shirt')){
    const key=swatch.dataset.color,row=comparisonRows.find(v=>v.color_key===key);
    let button=comparisonButtons.get(key);
    if(!button){
      button=document.createElement('button');button.type='button';button.dataset.color=key;
      button.onclick=()=>{if(key!==payload().shirt_color)swatch.click();};
      comparisonButtons.set(key,button);comparisonGrid.append(button);
    }
    button.hidden=!row;
    if(!row)continue;
    const d={...design,...selection(),shirt_color:key};
    const ink=printInk(key);
    if(!artworkByInk.has(ink))artworkByInk.set(ink,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(d)));
    const options={view:'garment',artSrc:artworkByInk.get(ink)};
    if(!button.firstElementChild){
      button.append(shirtPreview(d,options),document.createElement('strong'),document.createElement('small'));
    }else updateShirtPreview(button.firstElementChild,d,options);
    const selected=key===design.shirt_color,price=money(row.price_minor,row.currency);
    button.setAttribute('aria-pressed',String(selected));
    button.setAttribute('aria-label','Choose '+colorLabel(key)+' · '+price);
    button.querySelector('strong').textContent=(selected?'✓ ':'')+colorLabel(key);
    button.querySelector('small').textContent=price;
  }
}
comparison.addEventListener('toggle',renderComparison);
function showAlternatives(){
  const host=document.getElementById('other-colors');
  if(!catalogLoaded)return;
  const sameSize=catalogPrices.filter(v=>v.size_key===sizeInput.value&&canUse(v));
  compareColors(sameSize);
  const options=sameSize.filter(v=>!sameSize.some(other=>other.color_key===v.color_key&&garmentId(other)===Number(styleInput.value)));
  const key=options.map(v=>[garmentId(v),v.color_key,v.size_key].join('/')).join('|');
  if(host.dataset.key===key)return;
  host.dataset.key=key;host.replaceChildren();host.hidden=!options.length;
  for(const g of garments){
    const matches=options.filter(v=>garmentId(v)===g.id);
    if(!matches.length)continue;
    const title=document.createElement('strong');title.textContent='Switch to '+g.label+' · '+sizeInput.value;
    const row=document.createElement('div');row.className='other-color-row';host.append(title,row);
    for(const v of matches){
      const b=document.createElement('button');b.type='button';b.className='secondary';
      b.style.setProperty('--swatch',fabricColor(v.color_key));
      b.textContent=colorLabel(v.color_key)+' · '+money(v.price_minor,v.currency);
      b.setAttribute('aria-label','Switch to '+g.label+' · '+sizeInput.value+' · '+b.textContent);
      b.onclick=()=>{if(useVariant(v))sizeInput.focus({preventScroll:true});};
      row.append(b);
    }
  }
}
window.addEventListener('notai:palette',showAlternatives);
let lastPriceKey='',lastPrice='Checking price…';
function displayPrice(){
  const color=window.notaiDesigner.read().shirt;
  const priceKey=[color,styleInput.value,sizeInput.value,catalogLoaded,catalogFailed].join('|');
  if(priceKey===lastPriceKey)return lastPrice;
  lastPriceKey=priceKey;
  const rows=catalogPrices.filter(v=>garmentId(v)===Number(styleInput.value));
  const row=rows.find(v=>v.color_key===color&&v.size_key===sizeInput.value);
  const floor=rows.reduce((low,v)=>!low||v.price_minor<low.price_minor?v:low,null);
  const price=row?money(row.price_minor,row.currency):floor?'From '+money(floor.price_minor,floor.currency):catalogLoaded?'Unavailable':catalogFailed?'Price unavailable':'Checking price…';
  document.getElementById('preview-price').textContent=price;
  lastPrice=price;
  garmentCards.setAttribute('aria-busy',String(!catalogLoaded&&!catalogFailed));
  const availability=document.getElementById('shirt-availability');
  availability.hidden=!catalogFailed&&(!catalogLoaded||!!row);
  availability.textContent=catalogFailed?'Prices and availability could not be loaded. You can keep designing; availability is verified before purchase.':rows.some(v=>v.color_key===color)?'Choose an available size for this shirt style and color.':'This color is not offered for this shirt style. Choose another color or style; your words will stay.';
  document.getElementById('shirt-style-description').textContent='Supplier photos, when available, show the selected blank garment and color. Illustrations are approximate.';
  refreshGarmentCards(color);
  document.getElementById('shirt-color-selection').textContent=colorLabel(color);
  const choiceText=[garmentFor(styleInput.value)?.label,colorLabel(color),sizeInput.value&&'Size '+sizeInput.value].filter(Boolean).join(' · ');
  document.getElementById('preview-choice').textContent=choiceText;
  document.getElementById('order-choice').textContent=choiceText+' · '+price;
  for(const swatch of document.querySelectorAll('#shirts .shirt')){swatch.style.setProperty('--garment-color',fabricColor(swatch.dataset.color));swatch.setAttribute('aria-pressed',String(swatch.dataset.color===color));}
  if(catalogLoaded){
    for(const swatch of document.querySelectorAll('#shirts .shirt')){
      const key=swatch.dataset.color;swatch.style.setProperty('--garment-color',fabricColor(key));
      swatch.dataset.catalogUnavailable=String(!rows.some(v=>v.color_key===key));
      swatch.disabled=swatch.dataset.catalogUnavailable==='true'||swatch.dataset.occasionUnavailable==='true';
      swatch.title=swatch.disabled?'Unavailable for this shirt style or occasion':colorLabel(key);
    }
    showAlternatives();
    for(const option of sizeInput.options)option.disabled=!rows.some(v=>v.color_key===color&&v.size_key===option.value);
  }
  window.dispatchEvent(new Event('notai:choice-changed'));
  return price;
}
styleInput.onchange=()=>{
  try{sessionStorage.setItem('notai-preferred-style',styleInput.value);}catch{}
  displayPrice();updateProofLink();
  window.notaiDesigner.apply(window.notaiDesigner.read());
};
client.from('product_variants').select('color_key,size_key,price_minor,currency,provider_product_id,catalog_image_url').eq('active',true)
 .then(({data,error})=>{if(error)throw error;if(Array.isArray(data)){catalogPrices=data;catalogLoaded=true;
   for(const option of styleInput.options){const rows=data.filter(v=>garmentId(v)===Number(option.value));const floor=Math.min(...rows.map(v=>v.price_minor));option.disabled=!rows.length;option.textContent=garmentFor(option.value).name+(rows.length?' — from '+money(floor):' — unavailable');}
   displayPrice();}}).catch(()=>{catalogFailed=true;displayPrice();document.getElementById('shirt-availability').hidden=false;document.getElementById('shirt-availability').textContent='Prices and availability could not be loaded. You can keep designing; availability is verified before purchase.';});

function payload(){const d=window.notaiDesigner.read();return validateDesign({line1:d.line1,line2:d.line2,icon_key:Object.keys(icons).find(k=>icons[k]===d.symbol),font_key:Object.keys(fonts).find(k=>fonts[k]===d.font),accent_color:d.accent,shirt_color:d.shirt,...(selectedOccasion?{occasion:selectedOccasion}:{})});}
function apply(d){
  loading=true;
  selectedOccasion=d.occasion||null;
  try{window.notaiDesigner.apply({line1:d.line1,line2:d.line2,symbol:icons[d.icon_key],font:fonts[d.font_key],accent:d.accent_color,shirt:d.shirt_color});}
  finally{loading=false;}
  occasions.render();
}
function updateProofLink(){
  proofLink.hidden=!proofHref;
  if(giftReturn){
    proofLink.href=dirty||!proofHref?'#':giftReturn+'?revision='+revisionSelect.options[0].value;
    proofLink.textContent=dirty?'Save and review my gift':'Review my gift choice';
    return;
  }
  proofLink.href=dirty||!proofHref?'#':proofHref+'&size='+encodeURIComponent(sizeInput.value)+'&style='+styleInput.value+(isGift()?'&surprise=1':'');
  proofLink.textContent=dirty?'Save and review order':'Review and order';
}
let reviewRequested=false;
function rememberDraft(){
  try{
    sessionStorage.setItem(draftKey(),JSON.stringify({
      name:name.value,design:payload(),preferred_size:sizeInput.value,preferred_style:Number(styleInput.value),design_id:current,expected_revision:revision,
      account_id:account?.user.id||null,review:reviewRequested&&!giftReturn,surprise:isGift()
    }));
    return true;
  }catch{return false;}
}
window.notaiDesigner.rememberDraft=rememberDraft;
function changed(){
  if(loading)return;
  syncStarter();
  editVersion++;
  dirty=true;
  const kept=demoActive()||rememberDraft();
  updateProofLink();
  notify(kept?'You have unsaved changes.':'Browser storage is unavailable. Save your design before leaving this page.',!kept);
}
async function load(id,atVersion=editVersion,params=new URLSearchParams()){
  const d=await client.from('designs').select('id,name,archived_at').eq('id',id).single();
  if(d.error)throw new Error('We couldn’t find that design in your account.');
  if(d.data.archived_at)throw new Error('Restore this design from your archive before editing.');
  const r=await client.from('design_revisions').select('*').eq('design_id',id).order('revision_number',{ascending:false});
  if(r.error)throw r.error;
  if(!r.data.length)throw new Error('No saved revision found.');
  displayDesign(id,d.data.name,r.data,atVersion,params);
}
function displayDesign(id,title,rows,atVersion,params=new URLSearchParams(),append=false){
  current=id;
  revision=rows[0].revision_number;
  // A slow save must preserve any typing that happened after its snapshot.
  if(editVersion===atVersion){
    name.value=title;
    const requested=params.get('revision');
    const source=requested?rows.find(row=>row.id===requested):rows[0];
    if(!source)throw new Error('That version is unavailable. Open the design from My designs.');
    setChoice(source,params);
    apply(source);
    dirty=source.id!==rows[0].id;
    if(dirty&&!tabRead(draftKey()))rememberDraft();
  }else{
    dirty=true;
    rememberDraft();
  }
  if(!append)revisionSelect.replaceChildren();
  for(const rev of rows){
    const opt=document.createElement('option');
    opt.value=rev.id;
    opt.textContent=`Version ${rev.revision_number} · ${new Date(rev.created_at).toLocaleString()}`;
    opt.dataset.design=JSON.stringify({...validateDesign(rev),...garmentChoice(rev)});
    if(append)revisionSelect.prepend(opt);else revisionSelect.append(opt);
  }
  revisionSelect.selectedIndex=0;
  history.hidden=false;
  copy.hidden=false;
  proofHref='/checkout.html?revision='+rows[0].id;
  updateProofLink();
}
function persist(asCopy=false,draft=null){
  if(pendingSave)return pendingSave;
  for(const b of [save,copy,restore])b.disabled=true;
  pendingSave=saveCurrent(asCopy,draft).finally(()=>{
    pendingSave=null;
    for(const b of [save,copy,restore])b.disabled=false;
  });
  return pendingSave;
}
// Reuse the request only for this account, source design, operation and exact
// payload. Keep an in-memory copy if the browser blocks tab storage.
let pendingRequest;
function saveRequest(slot,params){
  const signature=JSON.stringify(params);
  let request=pendingRequest?.slot===slot?pendingRequest:null;
  if(!request)try{request=JSON.parse(tabRead(slot));}catch{}
  if(request?.signature!==signature||!uuidPattern.test(request.key||'')){
    request={slot,signature,key:crypto.randomUUID()};
    tabWrite(slot,JSON.stringify(request));
  }
  pendingRequest=request;
  return request.key;
}
async function saveCurrent(asCopy,draft){
  await initialization;
  validateWording(draft||payload());
  validateName(name.value);
  if(demoActive()){
    const saved=saveDraft(asCopy?null:draftId,name.value,draft||{...payload(),...selection()});
    draftId=saved.id;
    loadDraft(saved);
    window.history.replaceState(null,'','/index.html?draft='+saved.id);
    notify('Design saved in this browser.');
    return true;
  }
  requireWrites();
  const d={...selection(),...(draft||payload())},n=validateName(name.value),atVersion=editVersion;
  const active=await member();
  if(sameAccount&&!await sameAccount())return false;
  account=active;
  if(!account){
    if(!rememberDraft()){
      const message='Leaving this page will lose your edits. Sign in in a separate tab, then return here to save.';
      notify(message,true);
      const target=reviewDialog.open?document.getElementById('review-status'):document.getElementById('status');
      const sign=document.createElement('a');sign.href='/signin.html';sign.target='_blank';sign.rel='noopener';sign.textContent='Sign in in a new tab';
      target.replaceChildren(message+' ',sign);
      return false;
    }
    dirty=false;
    login(giftReturn||'/index.html');
    return false;
  }
  if(!account.profile){
    const kept=rememberDraft();
    notify(kept?'Finish your profile to save your design. Your draft is kept in this tab.':'Your draft could not be kept in this browser. Keep this page open and complete your profile in another tab.',true);
    document.getElementById('status').append(' ',profileLink(!kept));
    return false;
  }
  notify('Saving your design…');
  const originalKey=draftKey(),slot=originalKey+(asCopy?':copy':':save');
  const params={
    p_design_id:asCopy?null:current,p_expected_revision:asCopy?0:revision,
    p_name:asCopy?validateName(Array.from(n).slice(0,113).join('')+' (copy)'):n,p_design:d
  };
  const result=await client.rpc('save_design',{...params,p_request_key:saveRequest(slot,params)});
  if(result.error)throw result.error;
  if(!await sameAccount())return false;
  // Display the immutable revision returned by the write itself. A separate
  // read could fail after commit or pick up a newer edit from another tab.
  const saved=result.data;
  displayDesign(saved.design_id,params.p_name,[saved.revision],atVersion,undefined,!!params.p_design_id);
  if(originalKey!==draftKey()||!dirty)tabRemove(originalKey);
  tabRemove(slot);pendingRequest=null;
  historyReplace(result.data.design_id);
  notify(dirty?`Version ${result.data.revision_number} saved. Your newer edits are still unsaved.`:
    asCopy?'Your copy is saved.':`Design saved as version ${result.data.revision_number}.`);
  return !dirty;
}
function profileLink(newTab=false){
  const link=document.createElement('a');link.href=giftReturn?'/account.html?next='+encodeURIComponent(giftReturn):'/account.html';link.textContent='Complete my profile';
  if(newTab){link.target='_blank';link.rel='noopener';link.textContent+=' in a new tab';}
  return link;
}
function historyReplace(id){
  const url=new URL(location.href);
  const q=new URLSearchParams({design:id});
  if(isGift())q.set('surprise','1');
  if(giftPath('/gift/'+url.searchParams.get('gift')))q.set('gift',url.searchParams.get('gift'));
  window.history.replaceState(null,'','/index.html?'+q);
}
save.addEventListener('click',()=>persist().catch(fail));
copy.addEventListener('click',()=>persist(true).catch(fail));
restore.addEventListener('click',()=>{
  const selected=revisionSelect.selectedOptions[0];
  if(selected)persist(false,JSON.parse(selected.dataset.design)).then(done=>{
    if(done)notify('Earlier design restored as a new version.');
  }).catch(fail);
});
proofLink.addEventListener('click',async e=>{
  e.preventDefault();
  try{
    if(pendingSave)await pendingSave;
    if(dirty&&!await persist())return;
    if(proofHref)location.assign(proofLink.href);
  }catch(error){fail(error);}
});
window.addEventListener('notai:design-changed',changed);
name.addEventListener('input',changed);
sizeInput.addEventListener('change',()=>{
  displayPrice();
  changed();
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
function loadDraft(d){
  name.value=d.name;
  setChoice(d.versions.at(-1));
  apply(d.versions.at(-1));
  revisionSelect.replaceChildren();
  for(const [i,v] of [...d.versions.entries()].reverse()){
    const option=document.createElement('option');
    option.textContent='Version '+(i+1);
    option.dataset.design=JSON.stringify(v);
    revisionSelect.append(option);
  }
  history.hidden=false;
  copy.hidden=false;
  dirty=false;
}
async function init(){
  demoEntry();
  if(demoActive()){
    demoBanner();
    save.textContent='Save in this browser';
    document.getElementById('share-design').hidden=true;
    const id=new URLSearchParams(location.search).get('draft');
    if(id){
      const d=readDrafts().designs.find(x=>x.id===id);
      if(!d)throw new Error('This browser draft is unavailable.');
      draftId=id;
      loadDraft(d);
    }
    return;
  }
  if(!writesEnabled)notify('This preview is for reviewing the pages. Changes are disabled.');
  const atVersion=editVersion;
  account=await member();
  if(!await sameAccount())return;
  const params=new URLSearchParams(location.search);
  // The unscoped slot is also the guest sign-in handoff. Only consume it
  // after restoring a matching design into this account's own storage.
  const legacyKey=draftStorageKey(giftReturn);
  const legacy=readDraft(legacyKey);
  const requested=params.get('design');
  const scoped=account&&readDraft(draftKey(requested));
  const saved=(!requested&&legacy&&!legacy.account_id?legacy:scoped||legacy);
  const from=params.get('from'),token=params.get('token');
  if(['share','shirt'].includes(from)&&(shirtTokenPattern.test(token||'')||from==='shirt'&&shirtCodePattern.test(token||''))){
    const result=await client.rpc(from==='share'?'read_share':'read_shirt',{p_token:token});
    if(result.error||!result.data?.design)throw new Error('This shared design is unavailable.');
    if(editVersion===atVersion){apply(validateDesign(result.data.design));name.value='My inspired design';changed();}
    return;
  }
  const id=params.get('design')||saved?.design_id;
  if(id){
    if(!uuidPattern.test(id))throw new Error('Invalid design link.');
    if(!account){login(location.pathname+location.search);return;}
    await load(id,atVersion,params);
    updateProofLink();
    historyReplace(id);
  }
  if(saved&&!params.has('revision')&&(!id||saved.design_id===id)&&editVersion===atVersion){
    if(!params.has('surprise'))giftMode(saved.surprise===true);
    name.value=saved.name;
    setChoice(saved);
    apply(saved.design);
    // Retain the original revision check if another tab saved in the meantime.
    if(id&&Number.isInteger(saved.expected_revision))revision=saved.expected_revision;
    dirty=true;
    if(rememberDraft()&&saved===legacy&&draftKey()!==legacyKey)tabRemove(legacyKey);
    updateProofLink();
    notify('Your unsaved idea is back. Save it when you’re ready.');
    if(saved.review&&account?.profile)queueMicrotask(()=>document.getElementById('review-shirt').click());
  }else if(id&&!dirty)notify(`Saved version ${revision}.`);
}
initialization=init();
initialization.then(()=>occasions.init()).catch(()=>{});
initialization.catch(fail);

function openCard(gift){
  const invalid=checkLettering();if(invalid){invalid.focus();return;}
  const saved=!dirty&&current&&writesEnabled&&revisionSelect.options[0]?.value;
  const version=editVersion;
  shareCard({design:{...payload(),...selection()},gift,createLink:saved?async()=>{
    requireWrites();
    if(version!==editVersion||dirty||revisionSelect.options[0]?.value!==saved)throw new Error('Save your changes before sharing.');
    const r=await client.rpc('share_design',{p_revision:saved,p_revoke:null});
    if(r.error)throw r.error;
    return 'https://notaijusti.com/d/'+r.data;
  }:null});
}
document.getElementById('share-design').onclick=()=>openCard(false);
document.getElementById('gift-announcement').onclick=()=>openCard(true);
starter.addEventListener('change',()=>{
  const selected=starter.value;
  if(!selected){chosenStarter='';return;}
  const [line1,line2,icon_key]=starters[selected];
  if(occasions.useIdea(null,{line1,line2,icon_key,id:'starter-'+selected})){
    chosenStarter=selected;
    notify('A starting point. Change the words until they sound like you.');
  }
  syncStarter();
});
mountWordingHelp({read:payload,apply:design=>{apply(design);changed();measure('ai_used');measure('personalized');}});
const applySuggestion=design=>{apply(design);changed();};
mountInspiration({read:()=>({...payload(),...selection()}),useIdea:occasions.useIdea});
mountDesignGuidance({read:payload,apply:applySuggestion});

window.notaiDesigner.previewDesign=()=>({...payload(),...selection()});
window.notaiDesigner.createMockup=shirtPreview;
window.notaiDesigner.updateMockup=updateShirtPreview;
const swap=document.getElementById('swap-lines');
swap.onclick=()=>{
  const first=document.getElementById('l1'),second=document.getElementById('l2');
  [first.value,second.value]=[second.value,first.value];
  // Both fields change together. Save a single draft and refresh the proof once.
  first.dispatchEvent(new Event('input',{bubbles:true}));
};
let renderedBackColor=null;
function refreshProof(){
  const d=payload(),side=document.getElementById('front').style.display==='none'?'back':'front';
  swap.disabled=Boolean(lineProblem(d.line2,true))||d.line1===d.line2;
  swap.title=swap.disabled?'Add a different second line to swap your wording.':'Switch the first and second lines';
  window.notaiRenderBlank(d.shirt_color,side);checkLettering();displayPrice();
  queueComparison();
  for(const [value,radio] of fontRefs)radio.checked=value===fontInput.value;
  document.getElementById('accent-selection').textContent=accentNames[d.accent_color.toLowerCase()]||d.accent_color;
  document.querySelectorAll('#colors .swatch').forEach(button=>{
    const hex=button.dataset.accentHex||(button.dataset.accentHex=button.getAttribute('aria-label').slice(7).toLowerCase());
    button.setAttribute('aria-pressed',String(hex===d.accent_color.toLowerCase()));
    button.title=accentNames[hex]||hex;
    button.setAttribute('aria-label',(accentNames[hex]||hex)+' accent');
  });
  document.getElementById('symbol-selection').textContent=d.occasion?.symbol?.label||symbolNames[d.icon_key]||d.icon_key;
  document.querySelectorAll('#icons .icon').forEach((button,i)=>{
    const key=Object.keys(icons)[i],selected=!d.occasion?.symbol?.image&&d.icon_key===key;
    button.setAttribute('aria-pressed',String(selected));
    if(button.dataset.accent!==d.accent_color){
      button.dataset.accent=d.accent_color;button.replaceChildren(iconNode(key,d.accent_color));
      const label=document.createElement('span');label.textContent=symbolNames[key]||key;button.append(label);
    }
    button.setAttribute('aria-label',key+' icon');
  });
  const img=document.getElementById('canonical-art'),source='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(d));
  if(img.getAttribute('src')!==source)img.src=source;
  img.hidden=side==='back';
  const back=document.getElementById('back');let backImage=back.querySelector('img');
  if(!backImage){backImage=new Image();backImage.alt='Back design. Your unique QR is assigned with your order.';backImage.style.cssText='display:block;width:100%;height:auto';back.replaceChildren(backImage);}
  if(renderedBackColor!==d.shirt_color){renderedBackColor=d.shirt_color;backImage.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(backArtwork(d));}
}
function checkLettering(){
  const d=payload();
  let first=null;
  for(const [id,line] of [['l1',d.line1],['l2',d.line2]]){
    const input=document.getElementById(id), bad=unsupportedCharacters(line,d.font_key);
    const problem=lineProblem(line,id==='l1');
    input.setAttribute('aria-invalid',String(Boolean(problem||bad.length)));
    document.getElementById(id+'-error').textContent=problem?problem:bad.length?'This typeface cannot print '+bad.map(c=>/\s|\p{C}/u.test(c)?'U+'+c.codePointAt(0).toString(16).toUpperCase():'“'+c+'”').join(', ')+'. Change the text to review your shirt.':'';
    if((problem||bad.length)&&!first)first=input;
  }
  return first;
}
const reviewDialog=document.getElementById('shirt-review');
document.getElementById('review-from-editor').onclick=()=>document.getElementById('review-shirt').click();
const asImage=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
document.getElementById('review-shirt').onclick=()=>{
  const invalid=checkLettering();if(invalid){invalid.focus();return;}
  const d=payload();
  if(catalogLoaded&&!catalogPrices.some(v=>garmentId(v)===Number(styleInput.value)&&v.color_key===d.shirt_color&&v.size_key===sizeInput.value)){notify('Choose an available shirt style, color and size before reviewing.',true);sizeInput.focus();return;}
  if(account?.profile&&!demoActive()&&!giftReturn){
    document.getElementById('continue-shirt').click();
    return;
  }
  document.getElementById('review-choice').textContent=(d.occasion?d.occasion.name+' · ':'')+choiceLabel(selection(),d.shirt_color)+' · '+displayPrice();
  document.getElementById('review-mockups').replaceChildren(shirtPreviewPair({...d,...selection()}));
  for(const [id,svg] of [['review-front',artwork(d)],['review-back',backArtwork(d)]]){
    const image=document.getElementById(id);image.src=asImage(svg);image.style.background=fabricColor(d.shirt_color);
  }
  document.getElementById('review-status').textContent='';
  document.getElementById('continue-shirt').textContent=demoActive()?'Save in this browser':account?(giftReturn?'Save & review my gift':'Save & review order'):'Sign in & continue';
  showReviewGuidance(document.getElementById('review-choice'),d);
  reviewDialog.showModal();
  measure('reviewed',{...d,...selection()});
};
document.getElementById('return-edit').onclick=()=>reviewDialog.close();
document.getElementById('continue-shirt').onclick=async e=>{
  const button=e.currentTarget;button.disabled=true;
  try{
    reviewRequested=true;
    if(current&&!dirty&&proofHref){location.assign(proofLink.href);return;}
    if(await persist()){
      if(demoActive()){reviewDialog.close();return;}
      if(proofHref)location.assign(proofLink.href);
    }else if(account&&!account.profile){const kept=rememberDraft();document.getElementById('review-status').replaceChildren(kept?'Your draft is kept in this tab. ':'Keep this page open to retain your edits. ',profileLink(!kept));}
  }catch(error){if(reviewDialog.open)document.getElementById('review-status').textContent=error.message;else fail(error);}
  finally{button.disabled=false;reviewRequested=false;}
};
document.getElementById('scan-demo').onclick=()=>{
  const dialog=document.getElementById('demo-window'),stage=document.getElementById('demo-stage');
  const back=document.getElementById('demo-back'),next=document.getElementById('demo-next');
  const design={...payload(),...selection()};
  const steps=[
    ['Wear your words','Every shirt has its own QR on the back. Your design and story stay private unless you choose to share them.','Turn it around'],
    ['A friend spots your shirt','They can scan the code or type the short address. This example won’t create a referral.','Try a scan'],
    ['A shirt from another human.','This is what your friend sees by default. They can start their own design and join your Human Network.','See the reward'],
    ['You earn $3 in store credit','When their qualifying first order ships in full, the credit goes to the shirt’s wearer. Their shirt can inspire the next person.','Back to my design']
  ];
  let index=0;
  function show(){
    const [title,copy,action]=steps[index],heading=document.createElement('h3'),body=document.createElement('p');
    heading.textContent=(index+1)+' / 4 · '+title;body.textContent=copy;
    stage.replaceChildren();
    if(index<2)stage.append(shirtPreview(design,index?{side:'back',artSrc:asImage(backArtwork(design,null,{example:true}))}:{}));
    else{
      const tile=document.createElement('div');tile.className='demo-scan-tile';
      tile.textContent=index===2?'Make my own design →':'+ $3';stage.append(tile);
    }
    stage.append(heading,body);next.textContent=action;back.hidden=index===0;
  }
  back.onclick=()=>{index--;show();};
  next.onclick=()=>{if(index===steps.length-1)dialog.close();else{index++;show();}};
  document.getElementById('demo-close').onclick=()=>dialog.close();
  show();dialog.showModal();
};
document.getElementById('network-example').addEventListener('toggle',e=>{
  const host=document.getElementById('sample-photos');if(!e.currentTarget.open||host.childElementCount)return;
  const sample={...payload(),shirt_color:'black',line1:'Always says hello',line2:'Usually on a bike'};
  for(const side of ['Front','Back']){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption'),mock=shirtPreview(sample,{side:side.toLowerCase(),...(side==='Back'?{artSrc:asImage(backArtwork(sample,null,{example:true}))}:{})});
    caption.textContent=side;
    if(side==='Back')mock.querySelector('.mockup-art').alt='Scan to make yours. Example QR.';
    figure.append(caption,mock);host.append(figure);
  }
});
window.addEventListener('notai:design-changed',refreshProof);
window.notaiDesigner.artworkPng=async()=>{const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(payload()));await image.decode();const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=1200;canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/png');};refreshProof();

if(giftReturn){
  document.querySelector('.order-purpose').hidden=true;
  document.querySelector('#review-controls h2').textContent='Review your gift';
  document.querySelector('#review-controls .field-hint').textContent='Confirm your design and size on the invitation. The giver pays for the shirt.';
  document.getElementById('review-title').textContent='Review your gift';
  document.querySelector('#shirt-review .proof-pair + p').textContent='Next, choose whether to share this design with the giver. No payment is needed.';
  for(const id of ['review-shirt','review-from-editor'])document.getElementById(id).textContent='Review my gift';
}
if(giftReturn){const a=document.createElement('a');a.href=giftReturn;a.textContent='Return to my gift invitation →';document.getElementById('save-design').after(a);}

for(const id of ['l1','l2','font','shirt-size'])document.getElementById(id)?.addEventListener('input',()=>{measure('design_started');if(document.getElementById('l1').value.trim()&&document.getElementById('l2').value.trim()&&['l1','l2'].some(k=>document.getElementById(k).value!==document.getElementById(k).defaultValue))measure('personalized');});

for(const id of ['colors','icons','shirts','font-cards','garment-cards'])document.getElementById(id)?.addEventListener('click',e=>{if(e.target.closest('button,label,input'))measure('design_started');});
