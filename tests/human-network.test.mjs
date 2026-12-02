import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

test('paid introductions, signup continuation, privacy, repeat purchases and refunds',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const q=async(sql,params=[]) => (await db.query(sql,params)).rows;
  const first=async(sql,params=[]) => (await q(sql,params))[0];
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}');
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to anon,authenticated,service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  `);
  const paths=(await readdir('supabase/migrations')).filter(name=>name.endsWith('.sql')).sort();
  const migration=paths.find(name=>name.endsWith('_human_network_participation.sql'));
  const migrate=name=>readFile('supabase/migrations/'+name,'utf8').then(sql=>db.exec(sql));
  for(const path of paths.filter(name=>name<migration))await migrate(path);
  async function role(name,account){
    await db.exec('reset role');
    await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({role:name,sub:account?.id,is_anonymous:false})]);
    await db.exec('set role '+name);
  }
  const design={line1:'A real human',line2:'who loves soccer',font_key:'modern',icon_key:'soccer',shirt_color:'black',accent_color:'#22b8ff'};
  const variant=(await first("select id from public.product_variants where sku='BC3001-BLK-M'")).id;
  async function signup(name,metadata={}){
    await db.exec('reset role');
    const user={id:randomUUID(),profile:randomUUID(),name};
    await q('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[user.id,name+'@example.invalid',metadata]);
    return user;
  }
  async function profile(user){
    await db.exec('reset role');
    await q('insert into public.profiles(id,auth_user_id,full_name,handle) values($1,$2,$3,$4)',[user.profile,user.id,user.name,user.name]);
  }
  async function customer(name){const user=await signup(name);await profile(user);return user;}
  async function order(user,ref=null,beforePayment=null){
    await role('authenticated',user);
    const rev=(await first("select public.save_design(null,0,'My shirt',$1) as r",[design])).r.revision_id;
    await role('service_role');
    const order=(await first('select public.prepare_order($1,$2,$3,1,599,$4,$5,null,false) as r',[user.id,rev,variant,ref,randomUUID()])).r;
    const session='cs_'+order.id,intent='pi_'+order.id;
    await q('update public.orders set stripe_session_id=$2 where id=$1',[order.id,session]);
    const pay=()=>q("select public.process_payment($1,$2,'paid',$3,$4,$5,0,'USD',$6)",['evt_'+order.id,order.id,session,intent,order.total_minor,{address:{line1:'Test'}}]);
    if(beforePayment)await beforePayment();
    await pay();await pay();
    const shirt=await first('select qr_token from public.shirts s join public.order_items i on i.id=s.order_item_id where i.order_id=$1',[order.id]);
    return {...order,token:shirt.qr_token,intent};
  }
  async function refund(order,amount){
    await role('service_role');
    await q("select public.process_payment($1,$2,'refund','ch',$3,$4,0,'USD','{}')",['refund_'+order.id+amount,order.id,order.intent,amount]);
  }
  async function network(user,branch=null,after=null){
    await role('authenticated',user);
    return (await first('select public.network_branch($1,$2) as r',[branch,after])).r;
  }
  async function publish(user,visible=true){
    await role('authenticated',user);
    await q('update public.profiles set network_visibility=$2 where id=$1',[user.profile,visible?'public':'private']);
  }
  // Backfill a real paid introduction whose original credit was already reversed.
  const alex=await customer('alex'),bea=await customer('bea');
  const alexOrder=await order(alex),beaOrder=await order(bea,alexOrder.token);
  await refund(beaOrder,100);
  await db.exec('reset role');
  for(const path of paths.filter(name=>name>=migration))await migrate(path);
  assert.deepEqual((await network(alex)).children,[{handle:null,branch:null}]);
  assert.deepEqual((await network(bea)).inspired_by,{handle:null});

  const draft={key:randomUUID(),name:'My first design',size:'XL',design};
  const state={token:beaOrder.token,scanned_at:Date.now()-1000,draft};
  const cam=await signup('cam',{full_name:'Cam',notai_resume:state});
  const metadata=await first('select raw_user_meta_data as m from auth.users where id=$1',[cam.id]);
  assert.deepEqual(metadata.m,{full_name:'Cam'});
  await role('authenticated',cam);
  await assert.rejects(q('select public.resume_my_shirt()'),/profile/);
  await profile(cam);await role('authenticated',cam);
  const resume=async()=>(await first('select public.resume_my_shirt() as r')).r;
  const resumed=await resume();
  assert.equal(resumed.size,'XL');
  assert.equal((await first('select r.line1 from public.design_revisions r where design_id=$1',[resumed.design_id])).line1,design.line1);
  await q('select public.remember_my_shirt($1)',[state]);assert.deepEqual(await resume(),resumed);
  assert.equal((await first('select count(*)::int as n from public.designs')).n,1);
  // An older device reconnecting must not overwrite the signup scan.
  await q('select public.remember_my_shirt($1)',[{token:alexOrder.token,scanned_at:Date.now()-86400000}]);
  const camOrder=await order(cam);
  const attr=await first('select referrer_id from public.referral_attributions where order_id=$1',[camOrder.id]);
  assert.equal(attr.referrer_id,bea.profile);
  const dee=await customer('dee'),em=await customer('emma'),fox=await customer('fox');
  const deeOrder=await order(dee,camOrder.token);await order(em,deeOrder.token);await order(fox,beaOrder.token);
  await order(bea,alexOrder.token);
  for(const user of [alex,bea,cam,dee,em,fox])await publish(user);
  const root=await network(alex);assert.equal(root.children.length,1);
  const throughBea=await network(alex,root.children[0].branch);
  assert.deepEqual(throughBea.children.map(x=>x.handle).sort(),['cam','fox']);
  const fromCam=throughBea.children.find(x=>x.handle==='cam').branch;
  const fromDee=(await network(alex,fromCam)).children[0].branch;
  assert.equal((await network(alex,fromDee)).children[0].handle,'emma');
  assert.deepEqual((await network(cam)).inspired_by,{handle:'bea'});
  assert.deepEqual((await network(fox,fromCam)).children,[]);
  await publish(bea,false);
  assert.deepEqual((await network(alex)).children,[{handle:null,branch:null}]);
  assert.deepEqual((await network(alex,fromDee)).children,[]);
  await publish(bea);
  await order(alex,camOrder.token);
  assert.equal((await network(alex)).inspired_by,null);
  await refund(beaOrder,beaOrder.total_minor);
  assert.equal((await network(alex)).children[0].handle,'bea');
  await role('anon');
  assert.equal((await first('select public.read_shirt($1) as r',[beaOrder.token])).r,null);
  await assert.rejects(q('select public.network_branch()'),/permission/);
  await assert.rejects(q("select public.remember_my_shirt('{}')"),/permission/);
  await assert.rejects(q('select * from notai_private.shirt_continuations'),/permission/);
  const late=await customer('late');await role('authenticated',late);
  await q('select public.remember_my_shirt($1)',[{token:alexOrder.token,scanned_at:Date.now()-31*86400000}]);
  await q('select public.remember_my_shirt($1)',[{token:beaOrder.token,scanned_at:Date.now()}]);
  const lateOrder=await order(late);
  assert.equal((await first('select count(*)::int as n from public.referral_attributions where order_id=$1',[lateOrder.id])).n,0);
  const waiting=await customer('waiting');
  const closedSource=await order(dee);
  const alreadyInCheckout=await order(waiting,closedSource.token,()=>refund(closedSource,closedSource.total_minor));
  assert.equal((await first('select status from public.referral_attributions where order_id=$1',[alreadyInCheckout.id])).status,'rejected');
  assert.equal((await network(waiting)).inspired_by,null);
  await db.exec('reset role');
  const bulk=await q("insert into public.profiles(full_name,handle,network_visibility) select 'Member '||n,'page_'||n,'public' from generate_series(1,26) n returning id");
  for(const p of bulk)await q('insert into notai_private.network_people(profile_id,parent_id) values($1,$2)',[p.id,fox.profile]);
  const page1=await network(fox),page2=await network(fox,null,page1.next);
  assert.equal(page1.children.length,24);assert.equal(page2.children.length,2);assert.equal(page2.next,null);
  assert.equal(new Set([...page1.children,...page2.children].map(p=>p.handle)).size,26);
  await db.exec('reset role');
  // Keep the original commerce regression running alongside the new flow.
  await db.exec('begin;\n'+await readFile('supabase/tests/qr_commerce.sql','utf8'));
});
