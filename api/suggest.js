import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';
import {db,authenticated,respondError,noStore} from '../lib/server.js';
import {wordingInput,wordingRequest,wordingSuggestions} from '../lib/wording.js';
import {SUPABASE_URL,SUPABASE_KEY} from '../src/config.js';

const issue=(message,status)=>Object.assign(new Error(message),{status});
function available(){
  return process.env.NOTAI_AI_WRITING_ENABLED==='true'&&Boolean(process.env.OPENAI_API_KEY)&&Boolean(process.env.NOTAI_WRITING_MODEL)&&
    !(process.env.VERCEL_ENV==='preview'&&(process.env.NOTAI_PREVIEW_WRITES!=='true'||!process.env.SUPABASE_URL||process.env.SUPABASE_URL===SUPABASE_URL));
}
export default async function handler(req,res){
  noStore(res);
  if(req.method==='GET')return res.status(200).json({available:available(),requires_sign_in:true});
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return res.status(405).end();}
  let id,store;
  try{
    await authenticated(req);
    if(!available())throw issue('AI wording help is temporarily unavailable. You can still write your own words or choose a design starter.',503);
    let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body;}catch{throw issue('Enter a short description of your idea.',400);}
    const input=wordingInput(body);
    store=db();
    const scoped=createClient(process.env.SUPABASE_URL||SUPABASE_URL,process.env.SUPABASE_PUBLISHABLE_KEY||SUPABASE_KEY,{global:{headers:{Authorization:req.headers.authorization}},auth:{persistSession:false}});
    const key=randomUUID();const reserved=await scoped.rpc('reserve_ai',{p_key:key});
    if(reserved.error){
      if(reserved.error.code==='PT429')throw issue('AI wording help has reached today’s shop limit. You can still write your own words or choose a starter.',429);
      if(reserved.error.code==='42501')throw issue('Complete your account profile to use AI wording help.',403);
      if(reserved.error.code==='P0001')throw issue('You have used your 10 wording requests for this hour. Please try again later.',429);
      throw issue('Wording help could not start. Please try again in a moment.',503);
    }
    id=key;
    const response=await fetch('https://api.openai.com/v1/responses',{
      method:'POST',headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify(wordingRequest(input,process.env.NOTAI_WRITING_MODEL)),signal:AbortSignal.timeout(20000)
    });
    if(!response.ok)throw issue(response.status===429?'AI wording help is busy. Please try again in a few minutes.':'AI wording help is temporarily unavailable. Please try again shortly.',503);
    const data=await response.json();const suggestions=wordingSuggestions(data,input.font);
    const done=await store.rpc('finish_ai',{p_key:id,p_model:process.env.NOTAI_WRITING_MODEL,p_provider:data.id,p_suggestions:suggestions});
    if(done.error)throw issue('Your ideas could not be recorded. Please try again.',503);
    id=null;
    return res.status(200).json({generation_id:key,suggestions});
  }catch(error){
    if(id&&store){try{await store.rpc('finish_ai',{p_key:id,p_model:process.env.NOTAI_WRITING_MODEL||null,p_provider:null,p_suggestions:null});}catch{}}
    if(error.name==='TimeoutError'||error.name==='AbortError')error=issue('Wording help took too long. Please try again.',503);
    respondError(res,error);
  }
}
