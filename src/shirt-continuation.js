import {garmentFor} from './garments.js';
import {shirtSizes,uuidPattern,validateDesign,validateName} from './design-model.js';

const referralKey='notai-referral';
const lifetime=30*86400000;
function read(storage,key){
  try{return JSON.parse(globalThis[storage].getItem(key));}catch{return null;}
}
export function rememberScan(token){
  const now=Date.now(), scan={token,scanned_at:now,expires:now+lifetime};
  try{localStorage.setItem(referralKey,JSON.stringify(scan));}catch{}
  return scan;
}
function currentScan(userId){
  const scan=read('localStorage',referralKey);
  if(!scan||!/^([a-f0-9]{32})$/.test(scan.token)||!Number.isFinite(scan.expires)||scan.expires<=Date.now()||
     (scan.owner&&scan.owner!==userId))return null;
  return {token:scan.token,scanned_at:scan.scanned_at??scan.expires-lifetime};
}
export const draftStorageKey=(gift,accountId,designId)=>'notai-unsaved-design'+(gift?':'+gift:'')+
  (accountId?':'+accountId+':'+(designId||'new'):'');
const receiptKey=gift=>'notai-onboarding-draft'+(gift?':'+gift:'');
export const draftOwner=gift=>read('sessionStorage',receiptKey(gift))?.owner;
function guestIdea(userId,gift){
  const raw=read('sessionStorage',draftStorageKey(gift));
  if(!raw||raw.account_id||raw.design_id)return null;
  try{
    const idea={name:validateName(raw.name),design:validateDesign(raw.design),
      size:shirtSizes.includes(raw.preferred_size)?raw.preferred_size:null,
      ...(garmentFor(raw.preferred_style)?{style:Number(raw.preferred_style)}:{}),...(raw.review===true?{review:true}:{})};
    // Published artwork is recovered from the immutable occasion edition.
    if(idea.design.occasion?.symbol)delete idea.design.occasion.symbol.image;
    const signature=JSON.stringify(idea);
    const previous=read('sessionStorage',receiptKey(gift));
    if(previous?.signature===signature&&previous.owner&&previous.owner!==userId)return null;
    const receipt=previous?.signature===signature&&uuidPattern.test(previous.key)?previous:{key:crypto.randomUUID(),signature,at:Date.now()};
    sessionStorage.setItem(receiptKey(gift),JSON.stringify(receipt));
    return {...idea,key:receipt.key,at:receipt.at};
  }catch{return null;}
}
export function shirtState(userId=null,withDraft=false,gift=null){
  const scan=currentScan(userId);
  const draft=withDraft?guestIdea(userId,gift):null;
  return scan||draft?{...scan,...(draft?{draft}:{})}:null;
}
export async function bindShirt(client,user,state=shirtState(user?.id),gift=null){
  if(!user||user.is_anonymous||!state)return;
  const {error}=await client.rpc('remember_my_shirt',{p_state:state});
  if(error)throw error;
  scopeShirt(state,user.id,gift);
}
export function scopeShirt(state,userId,gift=null){
  if(!state||!userId)return;
  const draft=read('sessionStorage',receiptKey(gift));
  if(draft?.key&&draft.key===state.draft?.key){
    try{sessionStorage.setItem(receiptKey(gift),JSON.stringify({...draft,owner:userId}));}catch{}
  }
  const scan=read('localStorage',referralKey);
  if(scan&&scan.token===state.token&&(scan.scanned_at??scan.expires-lifetime)===state.scanned_at){
    try{localStorage.setItem(referralKey,JSON.stringify({...scan,owner:userId}));}catch{}
  }
}
export async function resumeShirt(client){
  const {data,error}=await client.rpc('resume_my_shirt');
  if(error)throw error;
  if(!data)return null;
  if(!uuidPattern.test(data.design_id||''))return data.start?'/index.html':null;
  const proof=uuidPattern.test(data.review_revision||'');
  const query=new URLSearchParams(proof?{revision:data.review_revision}:{design:data.design_id});
  if(shirtSizes.includes(data.size))query.set('size',data.size);
  if(garmentFor(data.style))query.set('style',String(data.style));
  // Surprise is a local presentation hint. Only a real gift token locks a
  // recipient variant or affects fulfillment and network ownership.
  const local=read('sessionStorage','notai-unsaved-design');
  if(local?.surprise===true&&!local.account_id&&!local.design_id)query.set('surprise','1');
  return (proof?'/checkout.html?':'/index.html?')+query;
}
