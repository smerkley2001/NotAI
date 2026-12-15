// First-party, opt-in measurement; no customer identity, wording, photo, URL or referrer is sent.
import {shortSlugs} from './collections.js';
const key='notai-measurement-consent',sessionKey='notai-measurement-session';
const global=window;
const blocked=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'||navigator.doNotTrack==='yes';
function choice(){try{return localStorage.getItem(key);}catch{return 'no';}}
function demo(){try{return sessionStorage.getItem('notai-demo')==='true';}catch{return true;}}
export function growthStatus(){
 if(!global.notaiGrowthStatus)global.notaiGrowthStatus=fetch('/api/growth?action=status',{cache:'no-store',signal:AbortSignal.timeout(1800)}).then(r=>r.ok?r.json():null).then(x=>global.notaiGrowthReady=x?.enabled===true).catch(()=>global.notaiGrowthReady=false);
 return global.notaiGrowthStatus;
}
function coarseSource(){
 if(document.body.dataset.page==='shirt'||location.pathname.startsWith('/s/'))return 'qr';
 const params=new URLSearchParams(location.search),medium=(params.get('utm_medium')||'').toLowerCase();
 if(['cpc','ppc','paid','paid_social','display'].includes(medium))return 'paid';
 if(['social','social_media'].includes(medium))return 'social';
 try{const host=new URL(document.referrer).hostname.toLowerCase();if(/(^|\.)(google|bing|duckduckgo|yahoo)\./.test(host)||host==='duckduckgo.com')return 'search';if(/(^|\.)(facebook|instagram|tiktok|pinterest|reddit|youtube|linkedin)\.com$/.test(host))return 'social';if(host&&host!==location.hostname)return 'other';}catch{}
 return 'direct';
}
// Record only a known collection identifier and an optional numbered ad.
function campaign(){
 const slug=document.body.dataset.collection;
 const code=new URLSearchParams(location.search).get('utm_campaign')||slug;
 if(!code||!/^([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.ad\d{1,3})?$/.test(code)||code.length>70)return;
 const [base]=code.split('.');
 if(base===slug||shortSlugs.includes(base))return code;
}
function session(){
 if(blocked()||choice()!=='yes'||demo())return null;
 try{
  let s=JSON.parse(sessionStorage.getItem(sessionKey)||'null');
  if(!s||Date.now()-s.at>=86400000||Date.now()<s.at){
   s={id:crypto.randomUUID(),at:Date.now(),device:matchMedia('(max-width:800px)').matches?'mobile':'desktop',source:coarseSource(),campaign:campaign()};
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
  try{localStorage.setItem(key,value);if(value!=='yes')sessionStorage.removeItem(sessionKey);}catch{}
  draw();window.dispatchEvent(new Event('notai:measurement-choice'));if(value==='yes')measure('visit');
 }
 yes.onclick=()=>choose('yes');no.onclick=()=>choose('no');
 (document.querySelector('footer')||document.querySelector('main')||document.querySelector('.wrap')||document.body).append(foot);
 draw();measure('visit');
}
