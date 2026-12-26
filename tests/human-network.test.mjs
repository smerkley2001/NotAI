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
  async function order(user,ref=null,beforePayment=null,quantity=1,gift=null){
    await role('authenticated',user);
    const rev=(await first("select public.save_design(null,0,'My shirt',$1) as r",[design])).r.revision_id;
    await role('service_role');
    const order=(await first('select public.prepare_order($1,$2,$3,$4,599,$5,$6,$7,false) as r',[user.id,rev,variant,quantity,ref,randomUUID(),gift])).r;
    const session='cs_'+order.id,intent='pi_'+order.id;
    await q('update public.orders set stripe_session_id=$2 where id=$1',[order.id,session]);
    const pay=()=>q("select public.process_payment($1,$2,'paid',$3,$4,$5,0,'USD',$6)",['evt_'+order.id,order.id,session,intent,order.total_minor,{address:{line1:'Test'}}]);
    if(beforePayment)await beforePayment();
    await pay();await pay();
    const shirt=await first('select qr_token from public.shirts s join public.order_items i on i.id=s.order_item_id where i.order_id=$1 order by s.unit_number limit 1',[order.id]);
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
  // Preserve existing text on a privacy-only update, even if the name would now be rejected.
  await q('update public.profiles set full_name=$1 where id=$2',['Alex\u200b',alex.profile]);
  for(const path of paths.filter(name=>name>=migration))await migrate(path);
  await publish(alex,false);
  assert.equal((await first('select full_name from public.profiles where id=$1',[alex.profile])).full_name,'Alex\u200b');
  await q('update public.profiles set full_name=$1 where id=$2',[alex.name,alex.profile]);
  await db.exec('reset role');
  // A shirt made before the change keeps its QR and frozen print job. Both addresses use the same privacy rules.
  const addressFor=async token=>(await first('select a.code from public.shirt_addresses a join public.shirts s on s.id=a.shirt_id where s.qr_token=$1',[token])).code;
  const readShirt=async address=>(await first('select public.read_shirt($1) as r',[address])).r;
  const alexCode=await addressFor(alexOrder.token),beaCode=await addressFor(beaOrder.token);
  assert.match(alexCode,/^[2-9A-HJ-NP-Z]{8}$/);assert.notEqual(alexCode,beaCode);
  assert.equal((await first('select renderer_version from public.order_print_jobs where order_id=$1',[alexOrder.id])).renderer_version,'notai-print-v1');
  await role('anon');
  const pageForAlex=await readShirt(alexOrder.token);
  for(const code of [alexCode,alexCode.toLowerCase(),alexCode.slice(0,4)+'-'+alexCode.slice(4)])
    assert.deepEqual(await readShirt(code),{...pageForAlex,token:alexOrder.token});
  assert.equal(await readShirt(alexCode.slice(0,2)+'-'+alexCode.slice(2)),null);
  await assert.rejects(q('select * from public.shirt_addresses'),/permission/);
  await role('authenticated',bea);
  assert.deepEqual(await q('select code from public.shirt_addresses'),[{code:beaCode}]);
  assert.deepEqual((await network(alex)).children,[{handle:null,branch:null}]);
  assert.deepEqual((await network(bea)).inspired_by,{handle:null});

  const draft={key:randomUUID(),name:'My first design',size:'5XL',style:12,review:true,design};
  const state={token:beaOrder.token,scanned_at:Date.now()-1000,draft};
  const cam=await signup('cam',{full_name:'Cam',notai_resume:state});
  const metadata=await first('select raw_user_meta_data as m from auth.users where id=$1',[cam.id]);
  assert.deepEqual(metadata.m,{full_name:'Cam'});
  await role('authenticated',cam);
  await assert.rejects(q('select public.resume_my_shirt()'),/profile/);
  await profile(cam);await role('authenticated',cam);
  const resume=async()=>(await first('select public.resume_my_shirt() as r')).r;
  const resumed=await resume();
  assert.equal(resumed.size,'5XL');
  assert.equal(resumed.style,12);
  const storedChoice=await first('select preferred_style,preferred_size from public.design_revisions where id=$1',[resumed.review_revision]);
  assert.deepEqual(storedChoice,{preferred_style:12,preferred_size:'5XL'});
  assert.equal(resumed.review_revision,(await first('select id from public.design_revisions where design_id=$1',[resumed.design_id])).id);
  assert.equal((await first('select r.line1 from public.design_revisions r where design_id=$1',[resumed.design_id])).line1,design.line1);
  await q('select public.remember_my_shirt($1)',[state]);assert.deepEqual(await resume(),resumed);
  assert.equal((await first('select count(*)::int as n from public.designs')).n,1);
  // An older device reconnecting must not overwrite the signup scan.
  await q('select public.remember_my_shirt($1)',[{token:alexOrder.token,scanned_at:Date.now()-86400000}]);
  // A size-only revision and a save by an older client both keep the correct choice.
  const edit=async(n,payload)=>(await first("select public.save_design($1,$2,'My shirt',$3) as r",[resumed.design_id,n,payload])).r;
  const changed=await edit(1,{...design,preferred_size:'3XL',preferred_style:438});
  const legacy=await edit(2,design);
  for(const revision of [changed,legacy]){
    assert.deepEqual(await first('select preferred_style,preferred_size from public.design_revisions where id=$1',[revision.revision_id]),{preferred_style:438,preferred_size:'3XL'});
  }
  assert.deepEqual(await first('select preferred_style,preferred_size from public.design_revisions where id=$1',[resumed.review_revision]),storedChoice);
  const shopOwner=await signup('ownerone'),secondOwner=await signup('ownertwo');
  await q('insert into public.shop_owners(auth_user_id) values($1),($2)',[shopOwner.id,secondOwner.id]);
  const camOrder=await order(cam,null,async()=>{
    assert.equal((await q('select id from public.owner_order_emails')).length,0);
  });
  // Replayed paid events queue one private message per owner, including on the recovery path.
  const claimOwners=()=>q('select * from public.claim_owner_order_emails($1)',[camOrder.id]);
  const deliveries=await claimOwners();
  assert.deepEqual(deliveries.map(d=>d.email).sort(),['ownerone@example.invalid','ownertwo@example.invalid']);
  assert.ok(deliveries.every(d=>Number(d.quantity)===1&&Number(d.total_minor)===camOrder.total_minor));
  assert.equal((await claimOwners()).length,0);
  const job=deliveries.find(d=>d.email==='ownerone@example.invalid');
  await q("update public.owner_order_emails set lease_until=now()-interval '1 second' where id=$1",[job.id]);
  const [retried]=await claimOwners();assert.equal(retried.id,job.id);assert.notEqual(retried.lease,job.lease);
  await q("update public.owner_order_emails set state='pending',lease=null,lease_until=null,first_attempt=now()-interval '1 day' where id=$1",[job.id]);
  assert.equal((await claimOwners()).length,0);
  assert.equal((await first('select state from public.owner_order_emails where id=$1',[job.id])).state,'review');
  await role('authenticated',cam);
  await assert.rejects(q('select * from public.owner_order_emails'),/permission/);
  await assert.rejects(claimOwners(),/permission/);
  await db.exec('reset role');
  await q('delete from public.shop_owners where auth_user_id=$1',[secondOwner.id]);
  assert.deepEqual(await q('select owner_id from public.owner_order_emails'),[{owner_id:shopOwner.id}]);
  await role('service_role');
  assert.equal((await first('select renderer_version from public.order_print_jobs where order_id=$1',[camOrder.id])).renderer_version,'notai-print-v4');
  assert.match(await addressFor(camOrder.token),/^[2-9A-HJ-NP-Z]{8}$/);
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
  assert.equal(await readShirt(beaOrder.token),null);
  assert.equal(await readShirt(beaCode),null);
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
  const giver=await customer('giver'),wearer=await customer('wearer'),firstFan=await customer('firstfan'),secondFan=await customer('secondfan');
  const original=await order(giver,null,null,2),past=await order(firstFan,original.token);
  await db.exec('reset role');const shirt=(await first('select id from public.shirts where qr_token=$1',[original.token])).id;
  await role('authenticated',giver);
  const issue=async()=>(await first('select public.manage_shirt_handoff($1,false) as token',[shirt])).token;
  const receipt=(orderId=original.id)=>q('select * from public.buyer_shirt_handoffs($1)',[orderId]);
  const states=async()=>(await receipt()).map(row=>row.state);
  const initialReceipt=await receipt();
  assert.deepEqual(initialReceipt.map(row=>row.unit_number),[1,2]);
  assert.deepEqual(Object.keys(initialReceipt[0]).sort(),['order_item_id','state','unit_number']);
  assert.deepEqual(await states(),['with_buyer','with_buyer']);
  const cancelled=await issue();
  assert.deepEqual(await states(),['pending','with_buyer']);
  await db.exec('reset role');
  await q("update notai_private.shirt_handoffs set expires_at=now()-interval '1 minute' where shirt_id=$1",[shirt]);
  await role('authenticated',giver);assert.deepEqual(await states(),['expired','with_buyer']);
  await q('select public.manage_shirt_handoff($1,true)',[shirt]);
  assert.deepEqual(await states(),['with_buyer','with_buyer']);
  const oldLink=await issue(),liveLink=await issue();const claim=token=>q('select public.claim_shirt_handoff($1)',[token]);
  await assert.rejects(claim(liveLink));await role('anon');await assert.rejects(claim(liveLink));await assert.rejects(receipt(),/permission/);
  await role('authenticated',wearer);assert.deepEqual(await receipt(),[]);for(const token of [original.token,alexCode,cancelled,oldLink])await assert.rejects(claim(token));
  await claim(liveLink);await assert.rejects(claim(liveLink));await role('authenticated',giver);await assert.rejects(issue());assert.equal((await q('select id from public.shirts where id=$1',[shirt])).length,0);
  assert.deepEqual(await states(),['accepted','with_buyer']);
  const giftToken=(await first("select public.gift_invite('Choose your shirt',null) as token")).token;
  await role('authenticated',wearer);
  const giftRev=(await first("select public.save_design(null,0,'My gift',$1) as r",[design])).r.revision_id;
  await q('select public.gift_reply($1,$2,$3)',[giftToken,giftRev,variant]);
  const namedGift=await order(giver,null,null,1,giftToken);
  await role('authenticated',giver);assert.deepEqual((await receipt(namedGift.id)).map(r=>r.state),['gift_assigned']);
  await role('authenticated',wearer);assert.deepEqual(await receipt(namedGift.id),[]);
  const future=await order(secondFan,original.token);await db.exec('reset role');
  for(const [purchase,expected] of [[past,giver],[future,wearer]])assert.equal((await first('select referrer_id from public.referral_attributions where order_id=$1',[purchase.id])).referrer_id,expected.profile);
  const earned=async()=>(await first("select coalesce(sum(amount_minor),0)::int as n from public.credit_ledger where order_id=$1 and attribution_id is not null",[past.id])).n;
  const dispute=async(status,at)=>q("select public.record_order_dispute($1,$2,'dp_fixture',$3,300,'USD',0,null,$4)",[past.id,past.intent,status,at]);
  assert.equal(await earned(),0);
  await dispute('needs_response',1);
  await q("update public.orders set fulfillment_status='shipped' where id=$1",[past.id]);
  assert.equal(await earned(),0);
  await dispute('won',2);await dispute('needs_response',1);await dispute('won',2);
  assert.equal(await earned(),300);
  await refund(past,100);
  assert.equal(await earned(),0);
  assert.deepEqual(await first('select story,story_public,design_public from public.shirts where id=$1',[shirt]),{story:'',story_public:false,design_public:false});
  // A package is durable across webhook replays, worker retries, late returns and unrelated accounts.
  const shipment=(await first("insert into public.shipments(order_id,user_id,tracking_number,provider_shipment_id,shipped_at) values($1,$2,'T1','printful:101:202',now()) returning id",[original.id,giver.profile])).id;
  await q("update public.shipments set tracking_number='T1' where id=$1",[shipment]);
  await role('authenticated',giver);await assert.rejects(q('select * from public.claim_shipment_emails(null)'));
  await role('service_role');const jobs=await q('select * from public.claim_shipment_emails($1)',[original.id]);assert.equal(jobs.length,1);assert.equal(jobs[0].email,'giver@example.invalid');
  assert.equal((await q('select * from public.claim_shipment_emails($1)',[original.id])).length,0);
  const frozen={to:['giver@example.invalid'],subject:'First'};
  await q('select public.begin_shipment_email($1,$2,$3)',[shipment,jobs[0].lease,frozen]);
  await q("update public.shipment_email_deliveries set lease_until=now()-interval '1 second' where shipment_id=$1",[shipment]);
  const retry=(await q('select * from public.claim_shipment_emails($1)',[original.id]))[0];assert.deepEqual(retry.message,frozen);
  assert.deepEqual((await first('select public.begin_shipment_email($1,$2,$3) as payload',[shipment,retry.lease,{subject:'Changed'}])).payload,frozen);
  await q("update public.shipment_email_deliveries set lease_until=now()-interval '1 hour',uncertain_since=now()-interval '25 hours' where shipment_id=$1",[shipment]);
  assert.equal((await q('select * from public.claim_shipment_emails($1)',[original.id])).length,0);
  assert.equal((await first('select state from public.shipment_email_deliveries where shipment_id=$1',[shipment])).state,'review');
  await db.exec('reset role');
  const details="fit_notes,measurements,catalog_image_url,supplier_cost_minor,supplier_checked_at";
  const selected=await first("select id,"+details+" from public.product_variants where active and catalog_image_url is not null and supplier_cost_minor is not null and measurements<>'{}'::jsonb limit 1");
  assert.ok(selected);
  await db.exec('begin');
  const repriced=await first("update public.product_variants set price_minor=price_minor+1 where id=$1 returning id,"+details,[selected.id]);
  assert.deepEqual(repriced,selected);
  const remapped=await first("update public.product_variants set provider_variant_id='test-new-mapping' where id=$1 returning "+details,[selected.id]);
  assert.deepEqual(remapped,{fit_notes:null,measurements:{},catalog_image_url:null,supplier_cost_minor:null,supplier_checked_at:null});
  await db.exec('rollback');
  // Customer recovery uses service-only transitions, the original order and a verified session generation.
  const recoveryBuyer=await customer('recoverybuyer');
  await role('authenticated',recoveryBuyer);
  const recoveryRev=(await first("select public.save_design(null,0,'Recover this',$1) as r",[design])).r.revision_id;
  await assert.rejects(q("select public.change_unpaid_checkout($1,$2,null,0,'cancel')",[randomUUID(),recoveryBuyer.id]),/permission/);
  await role('service_role');
  const recoveryOrder=(await first('select public.prepare_order($1,$2,$3,1,599,null,$4,null,false) as r',[recoveryBuyer.id,recoveryRev,variant,randomUUID()])).r;
  const change=(session,generation,action,user=recoveryBuyer.id)=>first('select public.change_unpaid_checkout($1,$2,$3,$4,$5) as r',[recoveryOrder.id,user,session,generation,action]);
  await q("update public.orders set stripe_session_id='cs_old_unpaid',checkout_session_requested=true where id=$1",[recoveryOrder.id]);
  await assert.rejects(change('cs_old_unpaid',0,'cancel',giver.id),/unavailable/);
  const expire=()=>q("select public.process_payment('evt_old_unpaid',$1,'expired','cs_old_unpaid',null,0,0,'USD','{}')",[recoveryOrder.id]);
  await expire();
  const renewed=(await change('cs_old_unpaid',0,'renew')).r;
  assert.equal(renewed.order_number,recoveryOrder.order_number);assert.equal(renewed.checkout_generation,1);assert.equal(renewed.payment_status,'pending');
  await q("select public.process_payment('evt_late_expiration',$1,'expired','cs_old_unpaid',null,0,0,'USD','{}')",[recoveryOrder.id]);
  await assert.rejects(change('cs_old_unpaid',0,'cancel'),/changed/);
  const lease=randomUUID();
  assert.equal((await first('select public.claim_checkout($1,$2,$3) as r',[renewed.id,recoveryBuyer.id,lease])).r.generation,1);
  await assert.rejects(change(null,1,'cancel'),/changed/);
  await q('select public.finish_checkout_attempt($1,$2,false,null)',[renewed.id,lease]);
  assert.equal((await change(null,1,'cancel')).r.fulfillment_status,'cancelled');
  assert.equal((await change(null,1,'cancel')).r.payment_status,'failed');
  await assert.rejects(change(null,1,'renew'),/changed/);
  const stale=(await first('select public.prepare_order($1,$2,$3,1,599,null,$4,null,false) as r',[recoveryBuyer.id,recoveryRev,variant,randomUUID()])).r;
  await q("update public.orders set created_at=now()-interval '25 hours' where id=$1",[stale.id]);
  await q("update public.product_variants set price_minor=price_minor+100 where id=$1",[variant]);
  await assert.rejects(q('select public.claim_checkout($1,$2,$3)',[stale.id,recoveryBuyer.id,randomUUID()]),/price needs review/);
  await q("select public.change_unpaid_checkout($1,$2,null,0,'replace')",[stale.id,recoveryBuyer.id]);
  const replace=async(user)=>first('select public.prepare_replacement_order($1,$2,$3,$4,1,599,null,$5,null,false) as r',[stale.id,user,recoveryRev,variant,randomUUID()]);
  await assert.rejects(replace(giver.id));
  const fresh=(await replace(recoveryBuyer.id)).r,replay=(await replace(recoveryBuyer.id)).r;
  assert.equal(fresh.id,replay.id);assert.equal(replay.existing_replacement,true);
  assert.equal(fresh.subtotal_minor,stale.subtotal_minor+100);
  await q("update public.product_variants set price_minor=price_minor-100 where id=$1",[variant]);
  // Expiration releases both reservations. Renew only if this order can claim them again.
  await role('authenticated',recoveryBuyer);
  const invite=(await first("select public.gift_invite('Recovery gift',null) as token")).token;
  await role('authenticated',wearer);await q('select public.gift_reply($1,$2,$3)',[invite,giftRev,variant]);
  await role('service_role');
  await q("insert into public.credit_ledger(user_id,currency,amount_minor,kind,idempotency_key) values($1,'USD',350,'adjustment','recovery-credit')",[recoveryBuyer.profile]);
  const giftOrder=(await first('select public.prepare_order($1,$2,$3,1,599,null,$4,$5,true) as r',[recoveryBuyer.id,recoveryRev,variant,randomUUID(),invite])).r;
  assert.equal(giftOrder.credit_minor,350);
  await q("update public.orders set stripe_session_id='cs_gift_recover' where id=$1",[giftOrder.id]);
  await q("select public.process_payment('gift_expiry_fixture',$1,'expired','cs_gift_recover',null,0,0,'USD','{}')",[giftOrder.id]);
  const giftChange=(session,generation,action)=>first('select public.change_unpaid_checkout($1,$2,$3,$4,$5) as r',[giftOrder.id,recoveryBuyer.id,session,generation,action]);
  await q("insert into public.credit_ledger(user_id,currency,amount_minor,kind,idempotency_key) values($1,'USD',-350,'adjustment','recovery-credit-used')",[recoveryBuyer.profile]);
  await assert.rejects(giftChange('cs_gift_recover',0,'renew'),/credit/);
  await q("insert into public.credit_ledger(user_id,currency,amount_minor,kind,idempotency_key) values($1,'USD',350,'adjustment','recovery-credit-restored')",[recoveryBuyer.profile]);
  await giftChange('cs_gift_recover',0,'renew');
  const giftStatus=async()=>(await first('select status from public.gift_invitations where token=$1',[invite])).status;
  assert.equal(await giftStatus(),'buying');
  await giftChange(null,1,'cancel');assert.equal(await giftStatus(),'submitted');
  await db.exec('reset role');
  {
  // Exercise protections against the real functions, permissions and triggers on synthetic purchases.
  const supporter=await customer('supporter'),initial=await order(supporter);
  await t.test('direct profile edits, gift and shirt RPCs, public stories and help use the text rules',async()=>{
    await db.exec('reset role');
    const shirt=(await first('select id from public.shirts where qr_token=$1',[initial.token])).id;
    const invalid=promise=>assert.rejects(promise,e=>e.code==='22023');
    const check=value=>first("select notai_private.customer_text($1,'name',200,false,false) as name",[value]);
    for(const sample of ['علی\u200cرضا','❤️','👩‍💻','अन्‍न','李小龍','文'.repeat(200)]){
      assert.equal((await check(sample)).name,sample);
    }
    for(const sample of ['\u200b','\u00a0','\u0301','\u2800','\u2066text','a\u202eb','\tname','A\nB','\ufefftitle','ab\u200dc','x\ufe0f','文'.repeat(201)]){
      await invalid(check(sample));
    }
    await role('authenticated',supporter);
    await assert.rejects(check('name'),/permission denied/);
    const rename=value=>first('update public.profiles set full_name=$1 where id=$2 returning full_name',[value,supporter.profile]);
    await invalid(rename('A\u200b'));
    assert.equal((await rename("  Jose\u0301 O'Neil  ")).full_name,"José O'Neil");
    const gift=value=>first('select public.gift_invite($1,null) as token',[value]);
    const story=value=>q('select public.shirt_settings($1,$2,true,false)',[shirt,value]);
    await invalid(gift('X\u202eY'));await invalid(story('\u2800'));
    const {token}=await gift("  O'Neil & 王\r\n❤️ ");
    await q("select public.gift_invite('',$1)",[token]);
    await story('  First\r\n\r\nSecond  ');
    await db.exec('reset role');
    assert.deepEqual(await first('select status,message from public.gift_invitations where token=$1',[token]),
      {status:'closed',message:"O'Neil & 王\n❤️"});
    assert.equal((await first('select story from public.shirts where id=$1',[shirt])).story,'First\n\nSecond');
    const showcase=name=>q("insert into public.customer_showcase(order_id,profile_id,display_name,story,photo_png,consent_at) values($1,$2,$3,'My story','fixture',now())",
      [initial.id,supporter.profile,name]);
    await invalid(showcase('A\nB'));await showcase('Zoë');
    await invalid(q('update public.customer_showcase set review_note=$1 where order_id=$2',['\u200b',initial.id]));
    await q("update public.customer_showcase set story='',display_name='',photo_png=null,consent_at=null,state='withdrawn' where order_id=$1",[initial.id]);
    for(const message of ['\u200b','a'.repeat(601),false,{}]){
      await invalid(q("insert into public.order_events(order_id,actor_id,event_type,details) values($1,$2,'buyer_review_requested',$3)",
        [initial.id,supporter.profile,{reason:'delivery',message}]));
    }
  });
  const protections=async(change=null,id=shopOwner.id)=>(await first('select public.shop_protections($1,1,$2) r',[id,change])).r;
  await role('authenticated',supporter);
  await assert.rejects(protections(),/permission denied/);
  await assert.rejects(q('select * from notai_private.referral_reviews'),/permission denied/);
  const save=(line1,line2,name)=>q('select public.save_design(null,0,$1,$2)',[name,{...design,line1,line2}]);
  await save('Café','','東京 stories');
  for(const unsafe of ['\u2800','\u202eHello','\nHello','\u00a0','\u200b','\u0300']){
    await assert.rejects(save(unsafe,'Human','Idea'),/visible/);
    await assert.rejects(save('Hello',unsafe,'Idea'),/visible/);
    await assert.rejects(save('Hello','',unsafe),/visible/);
  }
  await role('service_role');
  await assert.rejects(protections(null,supporter.id),/Owner access/);
  const limit=(cents,expected)=>protections({action:'limit',cents,expected});
  assert.equal((await protections()).ai_limit,500);
  await limit(45,500);
  await assert.rejects(limit(10,500),/Refresh/);
  await role('authenticated',supporter);
  await q('select public.reserve_image($1)',[randomUUID()]);
  await q('select public.reserve_ai($1)',[randomUUID()]);
  await assert.rejects(q('select public.reserve_ai($1)',[randomUUID()]),e=>e.code==='PT429');
  await role('service_role');assert.equal((await protections()).ai_spend,45);await limit(500,45);
  await t.test('wording and preview limits are independent, including failed and unfinished attempts',async()=>{
    const member=await customer('wordinglimit');
    await role('authenticated',member);
    const imageKeys=[randomUUID(),randomUUID(),randomUUID()];
    for(const key of imageKeys)await q('select public.reserve_image($1)',[key]);
    await q('select public.finish_image($1,false)',[imageKeys[0]]);
    await q('select public.finish_image($1,true)',[imageKeys[1]]);
    await assert.rejects(q('select public.reserve_image($1)',[randomUUID()]),/Image allowance/);
    const ids=Array.from({length:10},()=>randomUUID());
    for(const key of ids)await q('select public.reserve_ai($1)',[key]);
    await role('service_role');
    await q('select public.finish_ai($1,$2,null,null)',[ids[0],'gpt-6-luna']);
    await q("select public.finish_ai($1,$2,'test','[]'::jsonb)",[ids[1],'gpt-6-luna']);
    assert.equal((await protections()).ai_spend,45+3*40+10*5);
    await role('authenticated',member);
    await assert.rejects(q('select public.reserve_ai($1)',[randomUUID()]),/wording help/);
    await db.exec('reset role');
    await q("update notai_private.ai_requests set created_at=now()-interval '61 minutes' where id=$1",[ids[0]]);
    await role('authenticated',member);
    await q('select public.reserve_ai($1)',[randomUUID()]);
    await assert.rejects(q('select public.reserve_ai($1)',[randomUUID()]),/wording help/);
    await role('authenticated',supporter);
    await q('select public.reserve_ai($1)',[randomUUID()]);
    await role('service_role');
    assert.equal((await protections()).ai_spend,45+3*40+12*5);
  });
  const reserve=async(i)=>(await first('select public.reserve_signin_code($1,$2,$3,$4) r',
    ['b'.repeat(64),String(i).padStart(64,'0'),String(i+10).padStart(64,'0'),'d'.repeat(64)])).r;
  for(let i=0;i<6;i++)assert.equal(await reserve(i),'allow');
  assert.equal(await reserve(6),'password');
  for(let i=7;i<12;i++)await reserve(i);
  assert.equal(await reserve(12),'blocked');
  assert.equal((await protections()).codes,6);assert.equal((await protections()).step_up,6);
  await db.exec('reset role');
  const ask=reason=>first("insert into public.order_events(order_id,actor_id,event_type,details) values($1,$2,'buyer_review_requested',$3) returning id",
     [initial.id,supporter.profile,{reason,message:'Please review.'}]);
  await ask('delivery');const cancellation=await ask('cancel');
  await assert.rejects(ask('cancel'),e=>e.code==='23505');
  const answer=decision=>q("update public.order_events set event_type='buyer_review_answered',details=details||$2::jsonb where id=$1",
    [cancellation.id,{decision,reply:'Checked'}]);
  await assert.rejects(answer(undefined),/decision/);await assert.rejects(answer('cancelled'),/decision/);
  const claim=()=>q("select public.claim_reviewed_printful($1,$2,$3,'fixture',0)",[initial.id,shopOwner.id,randomUUID()]);
  await assert.rejects(claim(),/cancellation request/);
  await answer('declined');
  await assert.rejects(claim(),e=>!e.message.includes('cancellation request'));
  const shared={address:{line1:'10 Test Road',country:'US',postal_code:'10101'}};
  await q('update public.orders set shipping_address=$2 where id=$1',[initial.id,shared]);
  const ship=async(name,same=false)=>{
    const purchase=await order(await customer(name),initial.token);
    await db.exec('reset role');
    if(same)await q('update public.orders set shipping_address=$2 where id=$1',[purchase.id,shared]);
    await q("update public.orders set fulfillment_status='shipped' where id=$1",[purchase.id]);
    await q('select notai_private.settle_referral($1)',[purchase.id]);
    return purchase;
  };
  const amount=async target=>(await first('select coalesce(sum(amount_minor),0)::int n from public.credit_ledger where order_id=$1 and attribution_id is not null',[target.id])).n;
  assert.equal(await amount(await ship('fanone')),300);
  assert.equal(await amount(await ship('fantwo')),300);
  const held=await ship('fanthree');
  assert.equal(await amount(held),0);
  const desk=await protections(),review=desk.items[0];
  assert.equal(desk.count,1);assert.equal(review.reason,'velocity');
  const decide=(item,decision)=>protections({action:'review',id:item.id,decision,note:'Reviewed privately.'});
  await decide(review,'approved');assert.equal(await amount(held),300);
  await assert.rejects(decide(review,'approved'));assert.equal(await amount(held),300);
  await refund(held,100);await db.exec('reset role');assert.equal(await amount(held),0);
  const match=await ship('fanfour',true);
  const matched=(await protections()).items[0];assert.equal(matched.reason,'address');
  await decide(matched,'declined');assert.equal(await amount(match),0);
  const revoked=await ship('fanfive'),pending=(await protections()).items[0];
  await refund(revoked,100);await db.exec('reset role');
  await assert.rejects(decide(pending,'approved'));assert.equal(await amount(revoked),0);
  assert.equal((await protections()).count,0);
  const firstVisit=randomUUID(),ad=randomUUID();
  await q("insert into public.growth_events(session_id,event,device,source,campaign,first_session_id) values($1,'visit','mobile','direct',null,null),($2,'visit','mobile','paid','teachers.ad2',$1)",[firstVisit,ad]);
  await q("insert into public.growth_order_sessions(order_id,session_id) values($1,$2)",[initial.id,ad]);
  await role('authenticated',shopOwner);
  const report=(await first("select public.shopping_performance(current_date-1,current_date,null,null) r")).r;
  assert.equal(report.campaigns.find(x=>x.campaign==='teachers.ad2').orders,1);
  assert.ok(report.first_campaigns.some(x=>x.source==='direct'&&x.orders===1&&x.visits===1));
  await db.exec('reset role');
  }
  // Keep the original commerce regression running alongside the new flow.
  await db.exec('begin;\n'+await readFile('supabase/tests/qr_commerce.sql','utf8'));
});
