import {demoActive,readDrafts,saveDraft,demoEntry,demoBanner} from './guest.js';
import {occasionEditor} from './occasion-editor.js';
import {iconSvg} from './icons-svg.js';
import {artwork,shirtPreview} from './proof.js';
import {unsupportedCharacters} from './print-lettering.js';
import {backArtwork} from './back-artwork.js';
import {client,member,requireWrites,notify,login,fail,writesEnabled} from './member.js';
import {icons,fonts,validateDesign,validateName,uuidPattern,shirtSizes,money} from './design-model.js';

let draftId=null;
let current=null,revision=0,dirty=false,loading=false,account=null;
let editVersion=0,pendingSave=null,proofHref=null,initialization;
const name=document.getElementById('design-name');
const save=document.getElementById('save-design');
const copy=document.getElementById('save-copy');
const restore=document.getElementById('restore-revision');
const history=document.getElementById('design-history');
const revisionSelect=document.getElementById('revision-select');
const proofLink=document.getElementById('proof-link');
const sizeInput=document.getElementById('shirt-size');
const draftKey='notai-unsaved-design';
let selectedOccasion=null;
const originalRead=window.notaiDesigner.read;
window.notaiDesigner.read=()=>({...originalRead(),...(selectedOccasion?{occasion:selectedOccasion}:{})});
const occasions=occasionEditor({
  read:payload,change:d=>{apply(d);changed();},
  edited:()=>Boolean(dirty||current||draftId),
  customWords:()=>Boolean(current||draftId||['l1','l2'].some(id=>document.getElementById(id).value!==document.getElementById(id).defaultValue))
});
// Choosing a standard icon explicitly replaces the uploaded occasion symbol.
document.getElementById('icons').addEventListener('click',event=>{
  if(event.target.closest('button')&&selectedOccasion?.symbol){
    const {symbol,...occasion}=selectedOccasion;selectedOccasion=occasion;
  }
},true);
for(const id of ['icons','colors'])document.getElementById(id)?.addEventListener('click',()=>occasions.render());
let catalogPrices=[];
let catalogLoaded=false;
function displayPrice(){
  const color=window.notaiDesigner.read().shirt;
  const row=catalogPrices.find(v=>v.color_key===color&&v.size_key===sizeInput.value);
  const floor=catalogPrices.reduce((low,v)=>!low||v.price_minor<low.price_minor?v:low,null);
  const price=row?money(row.price_minor,row.currency):floor?'From '+money(floor.price_minor,floor.currency):'$27.99';
  document.getElementById('preview-price').textContent=price;
  const availability=document.getElementById('shirt-availability');
  availability.hidden=!catalogLoaded||catalogPrices.some(v=>v.color_key===color);
  const colors=[...new Set(catalogPrices.map(v=>v.color_key))].join(', ');
  const message=colors?'You can preview this color. Shirt colors currently available to order are '+colors+'.':'Your design can be saved. Shirt ordering is currently unavailable.';
  if(availability.textContent!==message)availability.textContent=message;
  return price;
}
client.from('product_variants').select('color_key,size_key,price_minor,currency').eq('active',true)
  .then(({data})=>{if(Array.isArray(data)){catalogPrices=data;catalogLoaded=true;
    for(const swatch of document.querySelectorAll('#shirts .shirt')){
      const color=swatch.textContent.trim();
      if(!data.some(v=>v.color_key===color.toLowerCase())){
        swatch.textContent=color+' · Preview only';
        swatch.setAttribute('aria-label',color+' shirt, preview only');
      }
    }
    displayPrice();}}).catch(()=>{});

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
  proofLink.href=dirty||!proofHref?'#':proofHref+'&size='+encodeURIComponent(sizeInput.value);
  proofLink.textContent=dirty?'Save and review print proof':'Review print proof and order';
}
let reviewRequested=false;
function rememberDraft(){
  try{
    sessionStorage.setItem(draftKey,JSON.stringify({
      name:name.value,design:payload(),preferred_size:sizeInput.value,design_id:current,expected_revision:revision,
      account_id:account?.user.id||null,review:reviewRequested
    }));
    return true;
  }catch{return false;}
}
window.notaiDesigner.rememberDraft=rememberDraft;
function changed(){
  if(loading)return;
  editVersion++;
  dirty=true;
  const kept=demoActive()||rememberDraft();
  updateProofLink();
  notify(kept?'You have unsaved changes.':'Browser storage is unavailable. Save your design before leaving this page.',!kept);
}
async function load(id,atVersion=editVersion){
  const d=await client.from('designs').select('id,name,archived_at').eq('id',id).single();
  if(d.error)throw new Error('We couldn’t find that design in your account.');
  if(d.data.archived_at)throw new Error('Restore this design from your archive before editing.');
  const r=await client.from('design_revisions').select('*').eq('design_id',id).order('revision_number',{ascending:false});
  if(r.error)throw r.error;
  if(!r.data.length)throw new Error('No saved revision found.');
  current=id;
  revision=r.data[0].revision_number;
  // A slow save must preserve any typing that happened after its snapshot.
  if(editVersion===atVersion){
    name.value=d.data.name;
    apply(r.data[0]);
    dirty=false;
    sessionStorage.removeItem(draftKey);
  }else{
    dirty=true;
    rememberDraft();
  }
  revisionSelect.replaceChildren();
  for(const rev of r.data){
    const opt=document.createElement('option');
    opt.value=rev.id;
    opt.textContent=`Version ${rev.revision_number} · ${new Date(rev.created_at).toLocaleString()}`;
    opt.dataset.design=JSON.stringify(validateDesign(rev));
    revisionSelect.append(opt);
  }
  history.hidden=false;
  copy.hidden=false;
  proofHref='/proof.html?revision='+r.data[0].id;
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
async function saveCurrent(asCopy,draft){
  await initialization;
  if(demoActive()){
    const saved=saveDraft(asCopy?null:draftId,name.value,draft||payload());
    draftId=saved.id;
    loadDraft(saved);
    window.history.replaceState(null,'','/index.html?draft='+saved.id);
    notify('Design saved in this browser.');
    return true;
  }
  requireWrites();
  const d=draft||payload(),n=validateName(name.value),atVersion=editVersion;
  account=await member();
  if(!account){
    if(!rememberDraft())throw new Error('Your draft could not be kept. Please enable browser storage before signing in.');
    dirty=false;
    login('/index.html');
    return false;
  }
  if(!account.profile){
    const kept=rememberDraft();
    notify(kept?'Finish your profile to save your design. Your draft is kept in this tab.':'Your draft could not be kept in this browser. Keep this page open and complete your profile in another tab.',true);
    document.getElementById('status').append(' ',profileLink());
    return false;
  }
  notify('Saving your design…');
  const result=await client.rpc('save_design',{
    p_design_id:asCopy?null:current,p_expected_revision:asCopy?0:revision,
    p_name:asCopy?validateName(n.slice(0,113)+' (copy)'):n,p_design:d
  });
  if(result.error)throw result.error;
  await load(result.data.design_id,atVersion);
  historyReplace(result.data.design_id);
  notify(dirty?`Version ${result.data.revision_number} saved. Your newer edits are still unsaved.`:
    asCopy?'Your copy is saved.':`Design saved as version ${result.data.revision_number}.`);
  return !dirty;
}
function profileLink(){
  const link=document.createElement('a');link.href='/account.html';link.textContent='Complete my profile';return link;
}
function historyReplace(id){window.history.replaceState(null,'','/index.html?design='+id);}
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
  if(dirty&&!demoActive())rememberDraft();
  updateProofLink();
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
function loadDraft(d){
  name.value=d.name;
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
  let saved;
  try{
    saved=JSON.parse(sessionStorage.getItem(draftKey));
    if(saved){
      saved.design=validateDesign(saved.design);
      if(typeof saved.name!=='string'||saved.name.length>120)throw new Error();
    }
  }catch{sessionStorage.removeItem(draftKey);saved=null;}
  account=await member();
  if(saved?.account_id&&saved.account_id!==account?.user.id)saved=null;
  const params=new URLSearchParams(location.search);
  const id=params.get('design')||saved?.design_id;
  if(id){
    if(!uuidPattern.test(id))throw new Error('Invalid design link.');
    if(!account){login('/designs.html');return;}
    await load(id,atVersion);
    if(shirtSizes.includes(params.get('size')))sizeInput.value=params.get('size');
    updateProofLink();
    historyReplace(id);
  }
  if(saved&&(!id||saved.design_id===id)&&editVersion===atVersion){
    name.value=saved.name;
    if(shirtSizes.includes(saved.preferred_size))sizeInput.value=saved.preferred_size;
    apply(saved.design);
    // Retain the original revision check if another tab saved in the meantime.
    if(id&&Number.isInteger(saved.expected_revision))revision=saved.expected_revision;
    dirty=true;
    rememberDraft();
    updateProofLink();
    notify('Your unsaved idea is back. Save it when you’re ready.');
    if(saved.review&&account?.profile)queueMicrotask(()=>document.getElementById('review-shirt').click());
  }else if(id&&!dirty)notify(`Saved version ${revision}.`);
}
initialization=init();
initialization.then(()=>occasions.init()).catch(()=>{});
initialization.catch(fail);

document.getElementById('share-design').addEventListener('click',async()=>{try{requireWrites();if(dirty||!current)throw new Error('Save your current design before sharing.');const r=await client.rpc('share_design',{p_revision:revisionSelect.options[0].value,p_revoke:null});if(r.error)throw r.error;const out=document.getElementById('share-url');out.hidden=false;out.value='https://notaijusti.com/d/'+r.data;notify('Link created. Anyone with this link can view this saved version. Manage or revoke links in My shares.');}catch(e){fail(e);}});
document.getElementById('starter').addEventListener('change',e=>{if(!e.target.value)return;const ideas={soccer:['modest, but handsome','and a great soccer player','soccer'],family:['proud of my people','and always cheering them on','heart'],creative:['made of stories','and a little imagination','art'],quiet:['quietly curious','and still figuring it out','books']};const [line1,line2,icon_key]=ideas[e.target.value];const d=payload();apply({...d,line1,line2,icon_key});changed();notify('A starting point. Change the words until they sound like you.');});
document.getElementById('suggest-words').addEventListener('click',async e=>{const button=e.target;button.disabled=true;try{requireWrites();const session=await client.auth.getSession();if(!session.data.session)throw new Error('Sign in to use optional AI wording help.');const response=await fetch('/api/suggest',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.data.session.access_token},body:JSON.stringify({idea:document.getElementById('word-idea').value})});const data=await response.json();if(!response.ok)throw new Error(data.error);const out=document.getElementById('word-suggestions');out.replaceChildren();for(const suggestion of data.suggestions){const b=document.createElement('button');b.type='button';b.textContent=suggestion.line1+' / '+suggestion.line2;b.onclick=()=>{apply({...payload(),line1:suggestion.line1,line2:suggestion.line2});changed();notify('AI suggestion applied. Make it your own before saving.');};out.append(b);}}catch(e){fail(e);}finally{button.disabled=false;}});

function refreshProof(){checkLettering();displayPrice();document.querySelectorAll('#icons .icon').forEach((button,i)=>{const key=Object.keys(icons)[i];button.innerHTML=iconSvg(key,payload().accent_color);button.setAttribute('aria-label',key+' icon');});const img=document.getElementById('canonical-art');img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(payload()));img.hidden=document.getElementById('front').style.display==='none';const back=document.getElementById('back');let backImage=back.querySelector('img');if(!backImage){backImage=new Image();backImage.alt='Back design. Your unique QR is assigned with your order.';backImage.style.cssText='display:block;width:100%;height:auto';back.replaceChildren(backImage);}backImage.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(backArtwork(payload()));}
function checkLettering(){
  const d=payload();
  let first=null;
  for(const [id,line] of [['l1',d.line1],['l2',d.line2]]){
    const input=document.getElementById(id), bad=unsupportedCharacters(line,d.font_key);
    input.setAttribute('aria-invalid',String(bad.length>0));
    document.getElementById(id+'-error').textContent=bad.length?'This typeface cannot print '+bad.map(c=>/\s|\p{C}/u.test(c)?'U+'+c.codePointAt(0).toString(16).toUpperCase():'“'+c+'”').join(', ')+'. Change the text to review your shirt.':'';
    if(bad.length&&!first)first=input;
  }
  return first;
}
const reviewDialog=document.getElementById('shirt-review');
const asImage=svg=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
document.getElementById('review-shirt').onclick=()=>{
  const invalid=checkLettering();if(invalid){invalid.focus();return;}
  const d=payload();
  document.getElementById('review-choice').textContent=(d.occasion?d.occasion.name+' · ':'')+d.shirt_color+' · Size '+sizeInput.value+' · '+displayPrice();
  for(const [id,svg] of [['review-front',artwork(d)],['review-back',backArtwork(d)]]){
    const image=document.getElementById(id);image.src=asImage(svg);image.style.background=d.shirt_color==='white'?'white':d.shirt_color==='navy'?'#162234':d.shirt_color==='charcoal'?'#49494b':'#191919';
  }
  document.getElementById('review-status').textContent='';
  document.getElementById('continue-shirt').textContent=demoActive()?'Save in this browser':account?'Continue with this design':'Continue to my account';
  reviewDialog.showModal();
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
    }else if(account&&!account.profile){document.getElementById('review-status').replaceChildren('Your draft is kept in this tab. ',profileLink());}
  }catch(error){document.getElementById('review-status').textContent=error.message;}
  finally{button.disabled=false;reviewRequested=false;}
};
document.getElementById('network-example').addEventListener('toggle',e=>{
  const host=document.getElementById('sample-photos');if(!e.currentTarget.open||host.childElementCount)return;
  const sample={...payload(),shirt_color:'black',line1:'Always says hello',line2:'Usually on a bike'};
  for(const side of ['Front','Back']){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption'),mock=shirtPreview(sample);
    caption.textContent=side;
    if(side==='Back'){const photo=mock.querySelector('.shirt-photo');photo.src='/shirt-black-back.png';photo.alt='Black shirt seen from the back';const art=mock.querySelector('.mockup-art');art.src=asImage(backArtwork(sample,null,{example:true}));art.alt='Scan to make yours. Example QR.';}
    figure.append(caption,mock);host.append(figure);
  }
});
window.addEventListener('notai:design-changed',refreshProof);
window.notaiDesigner.artworkPng=async()=>{const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(payload()));await image.decode();const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=1200;canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/png');};refreshProof();

const giftReturn=sessionStorage.getItem('notai-gift-return');if(giftReturn&&/^[a-f0-9]{32}$/.test(giftReturn)){const a=document.createElement('a');a.href='/gift/'+giftReturn;a.textContent='Return to my gift invitation →';document.getElementById('save-design').after(a);}
