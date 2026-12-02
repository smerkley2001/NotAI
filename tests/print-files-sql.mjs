// Isolated PostgreSQL via PGlite. Never connects to a hosted database.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key,email text,is_anonymous boolean default false);
  create function auth.uid() returns uuid language sql as $$select null::uuid$$;
  create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
`);
await db.exec(await readFile('supabase/migrations/20261002233722_initial_notai_schema.sql','utf8'));
await db.exec(await readFile('supabase/migrations/20261202043950_order_print_files.sql','utf8'));
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const [user,profile,design,revision,variant,order,item,shirt]=Array.from({length:8},(_,i)=>id(i+1));
await db.exec(`
  insert into auth.users(id,email) values('${user}','print-test@example.invalid');
  insert into public.profiles(id,auth_user_id,full_name) values('${profile}','${user}','Print test');
  insert into public.designs(id,user_id) values('${design}','${profile}');
  insert into public.design_revisions(id,design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color)
  values('${revision}','${design}','${profile}',1,'Test','Human','soccer','modern','#22b8ff','black');
  insert into public.product_variants(id,sku,product_name,color_key,size_key,price_minor)
  values('${variant}','TEST','Test','black','M',2799);
  insert into public.orders(id,user_id,idempotency_key,subtotal_minor,total_minor,contact_email,shipping_address)
  values('${order}','${profile}','test',2799,2799,'print-test@example.invalid','{}');
  insert into public.order_items(id,order_id,user_id,revision_id,variant_id,quantity,unit_price_minor,product_snapshot,personalization_snapshot)
  values('${item}','${order}','${profile}','${revision}','${variant}',1,2799,'{}','{}');
  insert into public.shirts(id,order_item_id,user_id,unit_number) values('${shirt}','${item}','${profile}',1);
`);
const result=async(sql,params=[]) => (await db.query(sql,params)).rows[0];
assert.equal((await result('select count(*)::int as count from order_print_jobs')).count,0);
await db.exec('set role service_role');
assert.equal((await result('select claim_order_print_job($1) as claim',[order])).claim.state,'ineligible');
await db.exec(`begin;update public.orders set payment_status='paid' where id='${order}';`);
assert.equal((await result('select count(*)::int as count from order_print_jobs')).count,1);
await db.exec('rollback');
assert.equal((await result('select count(*)::int as count from order_print_jobs')).count,0);
await db.exec(`update public.orders set payment_status='paid' where id='${order}';`);
let claim=(await result('select claim_order_print_job($1) as claim',[order])).claim;
assert.equal(claim.state,'claimed');
assert.equal((await result('select claim_order_print_job($1) as claim',[order])).claim.state,'busy');
await db.query('select fail_order_print_job($1,$2)',[order,id(90)]);
assert.equal((await result('select state from order_print_jobs')).state,'processing');
await db.exec(`update order_print_jobs set lease_until=now()-interval '1 second'`);
const old=claim.lease;claim=(await result('select claim_order_print_job($1) as claim',[order])).claim;
assert.notEqual(claim.lease,old);
const files=[];
for(const side of ['front','back'])for(const format of ['svg','png'])files.push({shirt_id:shirt,side,format,sha256:'a'.repeat(64),mime_type:format==='png'?'image/png':'image/svg+xml',byte_length:100,width_px:3000,height_px:3600,dpi:300,
storage_path:`${order}/${item}/notai-print-v1/${side==='back'?shirt+'/':''}${side}-${'a'.repeat(64)}.${format}`});
const complete=(lease,manifest)=>db.query('select complete_order_print_job($1,$2,$3)',[order,lease,JSON.stringify(manifest)]);
await assert.rejects(complete(old,files),/lease/);
await assert.rejects(complete(claim.lease,files.slice(1)),/Incomplete/);
await assert.rejects(complete(claim.lease,[files[0],files[0],files[2],files[3]]),/Duplicate/);
await assert.rejects(complete(claim.lease,files.map(f=>({...f,shirt_id:id(999)}))),/Invalid/);
await assert.rejects(complete(claim.lease,files.map(f=>({...f,storage_path:'another-order/file.png'}))),/Invalid/);
assert.equal((await result('select count(*)::int as count from order_print_files')).count,0);
await db.exec(`update orders set payment_status='refunded'`);
await assert.rejects(complete(claim.lease,files),/paid order/);
await db.exec(`update orders set payment_status='paid'`);
await complete(claim.lease,files);
assert.equal((await result('select count(*)::int as count from order_print_files')).count,4);
assert.equal((await result('select claim_order_print_job($1) as claim',[order])).claim.state,'ready');
await db.query('select fail_order_print_job($1,$2)',[order,claim.lease]);
assert.equal((await result('select state from order_print_jobs')).state,'ready');
await assert.rejects(db.exec("update order_print_files set sha256=repeat('b',64)"),/permission denied/);
await assert.rejects(db.exec("update shirts set qr_token='changed'"),/permanent/);
await db.exec('reset role');
assert.equal((await result("select public from storage.buckets where id='order-print-files'")).public,false);
await db.exec('set role authenticated');
await assert.rejects(db.exec('select * from order_print_files'),/permission denied/);
await assert.rejects(db.exec('select * from order_print_jobs'),/permission denied/);
await assert.rejects(db.query('select claim_order_print_job($1)',[order]),/permission denied/);
await db.exec('reset role');
await assert.rejects(db.exec("update order_print_files set sha256=repeat('b',64)"),/immutable/);
await db.close();
console.log('Print-file SQL checks passed: atomic payment queue, leases, incomplete/foreign manifests, refunds, immutable files, QR identity, and role access.');
