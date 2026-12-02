import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {printfulClient,placements} from '../lib/printful.js';

// Read-only verification. Never create, confirm, or charge an order here.
export async function verifyPrintful({env=process.env,request=fetch}={}) {
  const token=env.PRINTFUL_TOKEN;
  const storeId=env.PRINTFUL_STORE_ID;
  if(typeof token!=='string'||token.length<20||/\s/.test(token)) {
    throw new Error('Set the private PRINTFUL_TOKEN in the server environment.');
  }
  if(typeof storeId!=='string'||!/^\d{1,16}$/.test(storeId)||!Number.isSafeInteger(Number(storeId))||Number(storeId)<=0) {
    throw new Error('Set PRINTFUL_STORE_ID to the intended store ID.');
  }

  let response;
  try {
    response=await request('https://api.printful.com/stores',{
      method:'GET',
      headers:{Authorization:'Bearer '+token,Accept:'application/json'},
      redirect:'error',
      signal:AbortSignal.timeout(10000)
    });
  } catch {
    throw new Error('Printful could not be reached. Retry the connection check.');
  }
  if(response.status===401||response.status===403) {
    throw new Error('Printful rejected the credential. Check its expiration and store permissions.');
  }
  if(!response.ok) throw new Error('Printful is temporarily unavailable. Retry the connection check.');

  let data;
  try {data=await response.json();}
  catch {throw new Error('Printful returned an unreadable response.');}
  if(data?.code!==200||!Array.isArray(data.result)) {
    throw new Error('Printful returned an unexpected store response.');
  }
  if(data.result.length!==1||String(data.result[0]?.id)!==storeId) {
    throw new Error('The credential must be restricted to the configured Not AI store.');
  }
  const name=data.result[0]?.name;
  if(typeof name!=='string'||!name.trim()||name.length>200||name.includes(token)||/[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error('Printful returned an invalid store name.');
  }
  return {id:Number(storeId),name};
}

export async function verifyLaunchConfiguration(provider=printfulClient()){
  const [access,catalog]=await Promise.all([
    provider.call('GET','/oauth/scopes'),provider.call('GET','/mockup-generator/printfiles/71?technique=DTG')
  ]);
  const scopes=new Set(access.scopes?.map(row=>row.scope));
  if(!scopes.has('orders')||!scopes.has('webhooks'))throw new Error('The store token needs order and webhook write permissions.');
  for(const id of [9527,4016,4017,4018,4019,4020])placements(catalog,id);
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  try {
    const store=await verifyPrintful();
    console.log(`Printful connection verified: ${store.name} (store ${store.id}).`);
  } catch(error) {
    console.error('Printful connection verification failed: '+error.message);
    process.exitCode=1;
  }
}
