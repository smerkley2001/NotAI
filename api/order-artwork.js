import {authenticated,db,noStore,respondError,validUuid} from '../lib/server.js';

// Print jobs and storage stay private. History needs only the renderer for this page.
export default async function orderArtwork(req,res){
  noStore(res);
  if(req.method!=='GET')return res.status(405).json({error:'Use GET.'});
  try{
    const user=await authenticated(req);
    const raw=req.query?.ids;
    const ids=typeof raw==='string'&&raw.length<=24*37?raw.split(','):[];
    if(!ids.length||ids.length>24||!ids.every(validUuid))return res.status(400).json({error:'Choose up to 24 orders.'});
    const store=db();
    const profile=await store.from('profiles').select('id').eq('auth_user_id',user.id).is('archived_at',null).maybeSingle();
    if(profile.error)throw profile.error;
    const versions={};
    if(profile.data){
      const result=await store.from('orders').select('id,order_print_jobs(renderer_version)')
        .eq('user_id',profile.data.id).in('id',ids);
      if(result.error)throw result.error;
      for(const row of result.data){
        const version=row.order_print_jobs?.renderer_version;
        if(version)versions[row.id]=version;
      }
    }
    res.status(200).json({versions});
  }catch(error){respondError(res,error);}
}
