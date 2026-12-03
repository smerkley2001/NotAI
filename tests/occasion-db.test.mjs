import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('occasion snapshots survive edits, sales respect availability and QR visibility follows wearer consent',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}');
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    grant usage on schema auth to anon,authenticated,service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  `);
  for(const file of (await readdir('supabase/migrations')).filter(p=>p.endsWith('.sql')).sort()){
    await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
  }
  const row=async(sql,values=[]) => (await db.query(sql,values)).rows[0];
  const user=randomUUID(),profile=randomUUID();
  await row('insert into auth.users(id,email) values($1,$2)',[user,'test@example.invalid']);
  await row('insert into public.profiles(id,auth_user_id,full_name) values($1,$2,$3)',[profile,user,'Test Wearer']);
  const giver=randomUUID();
  await row('insert into auth.users(id,email) values($1,$2)',[giver,'giver@example.invalid']);
  await row('insert into public.profiles(id,auth_user_id,full_name) values($1,$2,$3)',[randomUUID(),giver,'Gift Giver']);
  const signIn=async id=>{
    await db.exec('set role authenticated');
    await row("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,role:'authenticated',is_anonymous:false})]);
  };
  const xmas=await row("select * from occasions where slug='christmas'");
  await signIn(giver);
  const gift=(await row("select gift_invite('For Christmas') as token")).token;
  await signIn(user);
  await assert.rejects(db.query("update occasions set status='archived'"));
  const design={line1:'My traditions',line2:'and my family',font_key:'modern',shirt_color:'black',accent_color:'#C94343',icon_key:'tree',
    occasion:{id:xmas.id,version:1,name:'Forged',symbol:{key:'tree',label:'Forged',image:'wrong'}}};
  const save=async(d)=> (await row("select save_design(null,0,'A test design',$1) as saved",[d])).saved;
  await assert.rejects(save({...design,occasion:{...design.occasion,version:2}}));
  const saved=await save(design);
  const snapshot=(await row('select occasion from design_revisions where id=$1',[saved.revision_id])).occasion;
  assert.equal(snapshot.name,'Christmas');assert.equal(snapshot.symbol.image,null);assert.equal(snapshot.symbol.label,'Christmas tree');
  const {token}=await row('select share_design($1,null) as token',[saved.revision_id]);
  await db.exec('set role service_role');
  await row("update occasions set name='Christmas collection' where id=$1",[xmas.id]);
  const variant=(await row("select id from product_variants where sku='BC3001-BLK-M'")).id;
  await signIn(user);
  await row('select gift_reply($1,$2,$3)',[gift,saved.revision_id,variant]);
  await signIn(giver);
  const giftDesign=(await row('select gift_submissions() as gifts')).gifts[0].design;
  assert.deepEqual(giftDesign.occasion,snapshot);
  const giftCopy=await save(giftDesign);
  await db.exec('set role service_role');
  const giftOrder=(await row('select prepare_order($1,$2,$3,1,599,null,$4,$5,false) as o',[giver,giftCopy.revision_id,variant,randomUUID(),gift])).o;
  assert.deepEqual((await row('select personalization_snapshot from order_items where order_id=$1',[giftOrder.id])).personalization_snapshot.occasion,snapshot);
  await signIn(user);
  await db.exec('set role service_role');
  const buy=async()=> (await row('select prepare_order($1,$2,$3,2,599,null,$4,null,false) as o',[user,saved.revision_id,variant,randomUUID()])).o;
  const order=await buy();
  const item=await row('select * from order_items where order_id=$1',[order.id]);
  assert.deepEqual(item.personalization_snapshot.occasion,snapshot);assert.equal((await row('select occasion_id from orders where id=$1',[order.id])).occasion_id,xmas.id);
  await row("update orders set payment_status='paid' where id=$1",[order.id]);
  assert.equal(Number((await row('select * from occasion_sales()')).shirts_count),2);
  const shirt=await row("update shirts set qr_state='active' where order_item_id=$1 returning id,qr_token",[item.id]);
  await row(`update occasions set garment_colors='["white"]' where id=$1`,[xmas.id]);
  await assert.rejects(buy(),/garment color/);
  await row("update occasions set order_to=current_date-2 where id=$1",[xmas.id]);await assert.rejects(buy(),/closed/);
  await row("update occasions set status='archived',order_to=null where id=$1",[xmas.id]);await assert.rejects(buy(),/closed/);
  await db.exec('set role anon');
  assert.equal((await row('select read_shirt($1) as s',[shirt.qr_token])).s.design,null);
  assert.deepEqual((await row('select read_share($1) as s',[token])).s.design.occasion,snapshot);
  await signIn(user);
  await row("select shirt_settings($1,'',false,true)",[shirt.id]);
  await db.exec('set role anon');
  assert.deepEqual((await row('select read_shirt($1) as s',[shirt.qr_token])).s.design.occasion,snapshot);
});
