import {createHash} from 'node:crypto';
import {rendererVersion,supportedRenderers,renderFront,renderBack,printSpec} from './print-renderer.js';
export const printBucket='order-print-files';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const pending=()=>Object.assign(new Error('Print files are still being prepared. Please try again shortly.'),{status:503});
const unavailable=()=>Object.assign(new Error('Only a fully paid, uncancelled order can have print files prepared.'),{status:409});
async function checked(promise){const result=await promise;if(result.error)throw result.error;return result.data;}

export async function readPrintFiles(store,orderId){return checked(store.from('order_print_files').select('*').eq('order_id',orderId).order('shirt_id').order('side').order('format'));}

export async function downloadPrintFile(store,file){
  const blob=await checked(store.storage.from(printBucket).download(file.storage_path));
  const bytes=Buffer.from(await blob.arrayBuffer());
  if(bytes.length!==file.byte_length||hash(bytes)!==file.sha256)throw new Error('Stored print file failed its integrity check.');
  return bytes;
}

async function storeFile(store,path,bytes,mime){
  const result=await store.storage.from(printBucket).upload(path,bytes,{contentType:mime,cacheControl:'31536000',upsert:false});
  if(result.error){
    // A previous attempt may have uploaded successfully before its response was lost.
    // Never replace an archived file. Only accept an existing byte-for-byte match.
    const existing=await checked(store.storage.from(printBucket).download(path));
    const prior=Buffer.from(await existing.arrayBuffer());
    if(prior.length!==bytes.length||hash(prior)!==hash(bytes))throw new Error('Print file storage conflict.');
  }
}

export async function ensureOrderPrintFiles(store,orderId,{front=renderFront,back=renderBack}={}){
  const claim=await checked(store.rpc('claim_order_print_job',{p_order:orderId}));
  if(claim.state==='ineligible')return {state:'ineligible',files:[]};
  if(claim.state==='ready')return {state:'ready',files:await readPrintFiles(store,orderId)};
  if(claim.state!=='claimed')throw pending();
  try {
    if(!supportedRenderers.has(claim.renderer_version))throw new Error('This order requires its original print renderer.');
    const items=await checked(store.from('order_items').select('id,quantity,personalization_snapshot,product_snapshot').eq('order_id',orderId).order('id'));
    const total=items.reduce((sum,item)=>sum+item.quantity,0);
    if(!items.length||total<1||total>10)throw new Error('Unexpected order quantity.');
    const files=[];
    const shirtFields=claim.renderer_version===rendererVersion?'id,qr_token,unit_number,shirt_addresses(code)':'id,qr_token,unit_number';
    for(const item of items){
      const shirts=await checked(store.from('shirts').select(shirtFields).eq('order_item_id',item.id).order('unit_number'));
      if(shirts.length!==item.quantity||shirts.some((s,i)=>s.unit_number!==i+1))throw new Error('Order shirt count does not match.');
      const prefix=`${orderId}/${item.id}/${claim.renderer_version}`;
      const frontFiles=await front(item.personalization_snapshot,claim.renderer_version);
      const frontMeta=[];
      for(const format of ['svg','png']){
        const bytes=frontFiles[format],digest=hash(bytes),mime=format==='png'?'image/png':'image/svg+xml';
        const path=`${prefix}/front-${digest}.${format}`;
        await storeFile(store,path,bytes,mime);
        frontMeta.push({side:'front',format,storage_path:path,sha256:digest,mime_type:mime,byte_length:bytes.length,...printSpec});
      }
      for(const shirt of shirts){
        files.push(...frontMeta.map(file=>({...file,shirt_id:shirt.id})));
        const backFiles=await back(item.personalization_snapshot,shirt.qr_token,claim.renderer_version,shirt.shirt_addresses?.code);
        for(const format of ['svg','png']){
          const bytes=backFiles[format],digest=hash(bytes),mime=format==='png'?'image/png':'image/svg+xml';
          const path=`${prefix}/${shirt.id}/back-${digest}.${format}`;
          await storeFile(store,path,bytes,mime);
          files.push({shirt_id:shirt.id,side:'back',format,storage_path:path,sha256:digest,mime_type:mime,byte_length:bytes.length,...printSpec});
        }
      }
    }
    // The database commits the complete manifest and ready state together.
    await checked(store.rpc('complete_order_print_job',{p_order:orderId,p_lease:claim.lease,p_files:files}));
    return {state:'ready',files:await readPrintFiles(store,orderId)};
  }catch(error){
    // Keep diagnostics out of public responses; an owner can retry, and Stripe retries 5xx.
    try{await store.rpc('fail_order_print_job',{p_order:orderId,p_lease:claim.lease});}catch{}
    throw error.status?error:pending();
  }
}

export async function requireOrderPrintFiles(store,orderId){
  const result=await ensureOrderPrintFiles(store,orderId);
  if(result.state!=='ready')throw unavailable();
  return result.files;
}
