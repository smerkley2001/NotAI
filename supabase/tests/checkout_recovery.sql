do $test$
declare
  buyer uuid:=gen_random_uuid(); profile uuid:=gen_random_uuid(); variant uuid:=gen_random_uuid();
  design_id uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid(); gift uuid:=gen_random_uuid();
  gift_token text:=replace(gen_random_uuid()::text,'-',''); o jsonb; claim jsonb; attempt uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email,is_anonymous) values(buyer,'checkout-recovery@example.invalid',false);
  insert into public.profiles(id,auth_user_id,full_name) values(profile,buyer,'Checkout recovery fixture');
  insert into public.product_variants(id,sku,product_name,color_key,size_key,currency,price_minor)
  values(variant,'recovery-'||variant,'Recovery test shirt','black','M','USD',2799);
  insert into public.designs(id,user_id,name) values(design_id,profile,'Recovery fixture');
  insert into public.design_revisions(id,design_id,user_id,revision_number,line1,line2,icon_key,font_key,shirt_color,accent_color)
  values(rev,design_id,profile,1,'Fixture','Recovery','soccer','modern','black','#22b8ff');
  insert into public.credit_ledger(user_id,currency,amount_minor,kind,idempotency_key)
  values(profile,'USD',900,'adjustment','recovery-'||profile);
  insert into public.gift_invitations(id,user_id,token,message,recipient_id,revision_id,variant_id,status)
  values(gift,profile,gift_token,'Fixture',profile,rev,variant,'submitted');
  o:=public.prepare_order(buyer,rev,variant,1,500,null,gen_random_uuid(),gift_token,true);
  if (o->>'credit_minor')::bigint<>900 then raise exception 'Expected credit reservation'; end if;
  if (select status from public.gift_invitations where id=gift)<>'buying' then raise exception 'Expected gift reservation'; end if;
  if public.claim_checkout((o->>'id')::uuid,gen_random_uuid(),attempt) is not null then raise exception 'Wrong buyer claimed order'; end if;
  claim:=public.claim_checkout((o->>'id')::uuid,buyer,attempt);
  if claim is null or (claim->>'session_requested')::boolean then raise exception 'Fresh attempt not claimed'; end if;
  if public.claim_checkout((o->>'id')::uuid,buyer,gen_random_uuid()) is not null then raise exception 'Concurrent attempt claimed'; end if;
  if public.finish_checkout_attempt((o->>'id')::uuid,gen_random_uuid(),true,null) then raise exception 'Wrong token released'; end if;
  if not public.finish_checkout_attempt((o->>'id')::uuid,attempt,true,null) then raise exception 'Release failed'; end if;
  if (select payment_status from public.orders where id=(o->>'id')::uuid)<>'failed' then raise exception 'Order still reserves credit'; end if;
  if (select status from public.gift_invitations where id=gift)<>'submitted' then raise exception 'Gift still reserved'; end if;
  o:=public.prepare_order(buyer,rev,variant,1,500,null,gen_random_uuid(),gift_token,true);
  if (o->>'credit_minor')::bigint<>900 then raise exception 'Credit was not released'; end if;
  attempt:=gen_random_uuid();
  perform public.claim_checkout((o->>'id')::uuid,buyer,attempt);
  update public.orders set checkout_session_requested=true where id=(o->>'id')::uuid;
  perform public.finish_checkout_attempt((o->>'id')::uuid,attempt,false,null);
  claim:=public.claim_checkout((o->>'id')::uuid,buyer,attempt);
  if not (claim->>'session_requested')::boolean then raise exception 'Lost uncertain outcome'; end if;
  update public.orders set stripe_session_id='cs_recovery_'||buyer::text where id=(o->>'id')::uuid;
  perform public.finish_checkout_attempt((o->>'id')::uuid,attempt,true,null);
  if (select payment_status from public.orders where id=(o->>'id')::uuid)<>'pending' then raise exception 'Bound session released without expiry'; end if;
  perform public.claim_checkout((o->>'id')::uuid,buyer,attempt);
  perform public.finish_checkout_attempt((o->>'id')::uuid,attempt,true,'cs_recovery_'||buyer::text);
  if (select status from public.gift_invitations where id=gift)<>'submitted' then raise exception 'Expired session did not release gift'; end if;
  if has_function_privilege('authenticated','public.claim_checkout(uuid,uuid,uuid)','execute') or
     has_function_privilege('anon','public.finish_checkout_attempt(uuid,uuid,boolean,text)','execute') then
    raise exception 'Checkout recovery exposed to clients';
  end if;
end $test$;
