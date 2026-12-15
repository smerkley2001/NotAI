import {createHmac,randomUUID} from 'node:crypto';
import {canonicalOrigin,db,noStore} from '../lib/server.js';
import {sendTransactionalEmail} from '../lib/transactional-email.js';

const later='We couldn’t send a code. Try again in a minute or use your password.';
const fail=(status,message=later)=>Object.assign(new Error(message),{status});

// No account lookup is exposed. Supabase owns generation, verification,
// expiry and single use. Only the mailbox gets the code, never the caller.
export async function requestCode(req,env=process.env,connect=db,send=sendTransactionalEmail){
  if(env.VERCEL_ENV!=='production'||!env.RESEND_API_KEY||!env.CRON_SECRET||!env.SUPABASE_SERVICE_ROLE_KEY)throw fail(503);
  if(![canonicalOrigin,'https://notaijusti.com'].includes(req.headers.origin)||
     !/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail(403);
  const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
  if(email.length>254||!/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email))throw fail(400,'Enter a valid email address.');
  const store=connect(),now=Date.now();
  const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown').slice(0,200);
  // Reuse the private, expiring counters. Never write addresses or codes to the rate table.
  for(const [scope,seconds,limit] of [['ip:'+ip,900,12],['email:'+email,60,1],['email:'+email,900,4],['all',900,180]]){
    const bucket=createHmac('sha256',env.CRON_SECRET).update('sign-in:'+seconds+':'+Math.floor(now/(seconds*1000))+':'+scope).digest('hex');
    const budget=await store.rpc('consume_growth_budget',{p_bucket:bucket,p_limit:limit});
    if(budget.error)throw fail(503);
    if(budget.data!==true)throw fail(429,'Please wait a minute before requesting another code, or use your password.');
  }
  const {data,error}=await store.auth.admin.generateLink({type:'magiclink',email});
  const code=data?.properties?.email_otp;
  if(error||data?.user?.email?.toLowerCase()!==email||typeof code!=='string'||!/^\d{6,10}$/.test(code))throw fail(503);
  const note='Enter this one-time code in the tab where you requested it. Never share it. If you didn’t request it, ignore this email.';
  await send({
    from:'Not AI, Just I. <orders@notify.notaijusti.com>',to:[email],subject:'Your Not AI, Just I. sign-in code',
    text:['Not AI, Just I.',code,note].join('\n\n'),
    html:'<div style="font:16px/1.6 Arial,sans-serif;color:#192e29;max-width:480px"><strong>Not AI, Just I.</strong><h1 style="font-size:22px">Your sign-in code</h1><p style="font-size:30px;letter-spacing:4px">'+code+'</p><p>'+note+'</p></div>'
  },'notai-signin/'+randomUUID(),env.RESEND_API_KEY);
}

export default async function handler(req,res){
  noStore(res);
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end();}
  try{await requestCode(req);return res.status(204).end();}
  catch(e){
    const status=[400,403,429].includes(e.status)?e.status:503;
    const error=status===429?'Please wait before requesting another code.':status===400?'Check your email address.':later;
    return res.status(status).json({error});
  }
}
