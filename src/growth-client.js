// First-party, opt-in measurement; no customer identity, wording, photo, URL or referrer is sent.
import {shortSlugs} from './collections.js';
const key='notai-measurement-consent',sessionKey='notai-measurement-session';
const global=window;
const pendingKey='notai-confirmation-measurement';
const lifetime=24*60*60*1000;
const blocked=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'||navigator.doNotTrack==='yes';
function choice(){try{return localStorage.getItem(key);}catch{return 'no';}}
function demo(){try{return sessionStorage.getItem('notai-demo')==='true';}catch{return true;}}
export function growthStatus(){
 if(!global.notaiGrowthStatus)global.notaiGrowthStatus=fetch('/api/growth?action=status',{cache:'no-store',signal:AbortSignal.timeout(1800)}).then(r=>r.ok?r.json():null).then(x=>global.notaiGrowthReady=x?.enabled===true).catch(()=>global.notaiGrowthReady=false);
 return global.notaiGrowthStatus;
}
const entry=new URLSearchParams(location.search);
const paidMedia=['cpc','ppc','paid','paid_social','display'];
const socialMedia=['social','social_media'];
function coarseSource(){
 if(document.body.dataset.page==='shirt'||location.pathname.startsWith('/s/'))return 'qr';
 const medium=(entry.get('utm_medium')||'').toLowerCase();
 if(paidMedia.includes(medium))return 'paid';
 if(socialMedia.includes(medium))return 'social';
 try{const host=new URL(document.referrer).hostname.toLowerCase();if(/(^|\.)(google|bing|duckduckgo|yahoo)\./.test(host)||host==='duckduckgo.com')return 'search';if(/(^|\.)(facebook|instagram|tiktok|pinterest|reddit|youtube|linkedin)\.com$/.test(host))return 'social';if(host&&host!==location.hostname)return 'other';}catch{}
 return 'direct';
}
// Record only a known collection identifier and an optional numbered ad.
function campaign(){
 const slug=document.body.dataset.collection||entry.get('collection')||entry.get('occasion')||entry.get('from_collection');
 const code=entry.get('utm_campaign')||slug;
 if(!code||!/^([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.ad\d{1,3})?$/.test(code)||code.length>70)return;
 const [base]=code.split('.');
 if(base===slug||shortSlugs.includes(base))return code;
}
// Carry only the public collection and a validated ad label in the links.
// No visitor ID, storage or telemetry is required before a choice.
export function connectCollectionLinks(){
 const slug=document.body.dataset.collection;
 if(!slug||demo()||blocked())return;
 const links=Array.from(document.querySelectorAll('a[data-customize]'),a=>[a,a.getAttribute('href')]);
 const medium=(entry.get('utm_medium')||'').toLowerCase();
 const campaignCode=campaign();
 function update(){
   for(const [a,href] of links){
     if(choice()==='no'||blocked()){a.setAttribute('href',href);continue;}
     const link=new URL(href,location.href);
     if(link.origin!==location.origin)continue;
     if(!link.searchParams.has('occasion')&&!link.searchParams.has('collection'))link.searchParams.set('from_collection',slug);
     if(paidMedia.includes(medium)||socialMedia.includes(medium))link.searchParams.set('utm_medium',medium);
     link.searchParams.set('utm_campaign',campaignCode?.split('.')[0]===slug?campaignCode:slug);
     a.href=link.pathname+link.search;
   }
 }
 update();
 window.addEventListener('notai:measurement-choice',update);
 window.addEventListener('pageshow',update);
}
function current(s){
 return !!s&&typeof s.id==='string'&&Number.isFinite(s.at)&&Date.now()>=s.at&&Date.now()-s.at<lifetime;
}
export function clearMeasurementSession(){
 try{sessionStorage.removeItem(sessionKey);localStorage.removeItem(pendingKey);}catch{}
}
// Only a verified signup in this browser may resume this opt-in visit.
// Keep identity out of the measurement API, the URL and the email itself.
async function confirmationKey(userId){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('notai-signup/'+userId));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function rememberMeasurement(userId){
 try{
  const visit=JSON.parse(sessionStorage.getItem(sessionKey));
  if(!userId||!current(visit)||blocked()||choice()!=='yes'||demo())return;
  const key=await confirmationKey(userId);
  if(choice()==='yes')localStorage.setItem(pendingKey,JSON.stringify({key,visit}));
 }catch{} // Optional measurement must never interrupt signup.
}
export async function resumeMeasurement(user){
 try{
  const pending=JSON.parse(localStorage.getItem(pendingKey));
  if(!pending)return;
  if(!current(pending.visit)||blocked()||choice()!=='yes'){
   localStorage.removeItem(pendingKey);return;
  }
  if(!user?.email_confirmed_at||demo()||pending.key!==await confirmationKey(user.id))return;
  if(choice()!=='yes'||blocked())return;
  const active=JSON.parse(sessionStorage.getItem(sessionKey)||'null');
  // Confirmation may be opened after a second campaign in this tab.
  if(!current(active)||active.id===pending.visit.id||
     (!active.first&&active.source!=='paid'&&active.at>=pending.visit.at)){
    sessionStorage.setItem(sessionKey,JSON.stringify(pending.visit));
  }
  localStorage.removeItem(pendingKey);
 }catch{}
}
function session(){
 if(blocked()||choice()!=='yes'||demo())return null;
 try{
  let s=JSON.parse(sessionStorage.getItem(sessionKey)||'null');
  const source=coarseSource(),code=campaign(),continuing=current(s);
  // A different paid campaign starts a new attribution window without
  // extending the original 24-hour lifetime or rewriting earlier purchases.
  const newAd=continuing&&source==='paid'&&code&&(s.source!=='paid'||s.campaign!==code);
  if(!continuing||newAd){
   s={id:crypto.randomUUID(),at:continuing?s.at:Date.now(),device:matchMedia('(max-width:800px)').matches?'mobile':'desktop',
      source,campaign:code,...(newAd?{first:s.first||s.id}:{})};
   sessionStorage.setItem(sessionKey,JSON.stringify(s));
  }
  return s;
 }catch{return null;}
}
// Never wait for telemetry or a status fetch while a customer submits payment.
export function measuredSession(){return global.notaiGrowthReady===true?session()?.id||null:null;}
const send=async(action,body)=>{
 try{return (await fetch('/api/growth?action='+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true,signal:AbortSignal.timeout(3000)})).ok;}catch{return false;}
};
async function sendEvent(s,event,d){
 const memo=global.notaiGrowthSent||(global.notaiGrowthSent=new Map()),k=s.id+':'+event;
 if(memo.has(k))return memo.get(k);
 const p=send('event',{session_id:s.id,event,device:s.device,source:s.source,
  ...(event==='visit'&&s.campaign?{campaign:s.campaign}:{}),
  ...(event==='visit'&&s.first?{first_session_id:s.first}:{}),
  ...(event==='idea_used'&&d?.idea?{idea_key:d.idea}:{}),
  ...(d?{style:d.preferred_style,color:d.shirt_color,size:d.preferred_size,occasion:!!d.occasion}:{})});
 memo.set(k,p);if(!await p&&memo.get(k)===p)memo.delete(k);return p;
}
export async function measure(event,d){
 if(blocked()||demo()||choice()!=='yes'||!await growthStatus())return;
 const s=session();if(!s)return;
 await sendEvent(s,'visit');
 if(event==='personalized'&&session()?.id===s.id)await sendEvent(s,'design_started');
 if(event!=='visit'&&session()?.id===s.id)await sendEvent(s,event,d);
}
export function measureScan(token){
 // The token is already public on this shirt page; it is not retained in the measurement database.
 const attempt=async()=>{if(!await growthStatus())return;const s=session();if(s)await send('scan',{session_id:s.id,token});};
 attempt();window.addEventListener('notai:measurement-choice',attempt);
}
export async function mountMeasurement(){
 if(blocked()||choice()==='no')clearMeasurementSession();
 else try{
   const pending=localStorage.getItem(pendingKey);
   if(pending&&!current(JSON.parse(pending)?.visit))localStorage.removeItem(pendingKey);
 }catch{}
 if(!await growthStatus()||demo())return;
 const foot=document.createElement('aside');foot.className='measurement-choice';foot.setAttribute('aria-label','Optional usage measurement');
 const message=document.createElement('p'),actions=document.createElement('div');actions.className='card-actions';
 const yes=document.createElement('button'),no=document.createElement('button');for(const b of [yes,no]){b.type='button';b.className='secondary';}
 yes.textContent='Allow measurement';no.textContent='No thanks';actions.append(yes,no);foot.append(message,actions);
 function draw(){
  const value=choice();message.textContent=blocked()?'Your browser privacy preference disables optional measurement.':value==='yes'?'Optional site measurement is on. No personal designs, photos or contact details are collected.':value==='no'?'Optional site measurement is off.':'Allow optional measurement of visits, campaign and starter choices, and purchases? We exclude your words, photos and contact details.';
  yes.hidden=blocked()||value==='yes';no.hidden=blocked()||value==='no';no.textContent=value==='yes'?'Turn off measurement':'No thanks';
 }
 function choose(value){
  try{localStorage.setItem(key,value);}catch{}
  if(value!=='yes')clearMeasurementSession();
  draw();window.dispatchEvent(new Event('notai:measurement-choice'));if(value==='yes')measure('visit');
 }
 yes.onclick=()=>choose('yes');no.onclick=()=>choose('no');
 window.addEventListener('storage',e=>{
   if(e.key&&e.key!==key)return;
   if(choice()!=='yes')clearMeasurementSession();
   draw();window.dispatchEvent(new Event('notai:measurement-choice'));
 });
 (document.querySelector('footer')||document.querySelector('main')||document.querySelector('.wrap')||document.body).append(foot);
 draw();measure('visit');
}
