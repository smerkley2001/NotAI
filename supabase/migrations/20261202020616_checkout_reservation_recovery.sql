alter table public.orders
  add column checkout_attempt_id uuid,
  add column checkout_lease_until timestamptz,
  add column checkout_session_requested boolean not null default true;
-- Keep existing orders conservative because their provider outcome may be unknown.
alter table public.orders alter column checkout_session_requested set default false;

create function notai_private.claim_checkout(p_order uuid,p_auth_user uuid,p_attempt uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select o1.* into o from public.orders o1 join public.profiles p on p.id=o1.user_id
  where o1.id=p_order and p.auth_user_id=p_auth_user and p.archived_at is null
  for update of o1;
  if o.id is null or o.payment_status<>'pending' or p_attempt is null then return null; end if;
  if o.checkout_lease_until>now() then return null; end if;
  -- Stripe's idempotency retention is finite. An old uncertain request requires reconciliation.
  if o.stripe_session_id is null and o.checkout_session_requested and o.created_at<now()-interval '23 hours' then
    return null;
  end if;
  update public.orders set checkout_attempt_id=p_attempt,checkout_lease_until=now()+interval '3 minutes'
  where id=o.id;
  return jsonb_build_object('session_requested',o.checkout_session_requested,'session_id',o.stripe_session_id);
end $$;

create function notai_private.finish_checkout_attempt(
  p_order uuid,p_attempt uuid,p_abandon boolean default false,p_expired_session text default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare o public.orders;
begin
  select * into o from public.orders where id=p_order and checkout_attempt_id=p_attempt for update;
  if o.id is null then return false; end if;
  if p_abandon and o.payment_status='pending' and
    (o.stripe_session_id is null or o.stripe_session_id=p_expired_session) then
    update public.orders set payment_status='failed',updated_at=now() where id=o.id;
    if o.gift_invitation_id is not null then
      update public.gift_invitations set status='submitted'
      where id=o.gift_invitation_id and status='buying';
    end if;
    update public.referral_attributions set status='rejected' where order_id=o.id and status='pending';
  end if;
  update public.orders set checkout_attempt_id=null,checkout_lease_until=null where id=o.id;
  return true;
end $$;

revoke all on function notai_private.claim_checkout(uuid,uuid,uuid),
  notai_private.finish_checkout_attempt(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function notai_private.claim_checkout(uuid,uuid,uuid),
  notai_private.finish_checkout_attempt(uuid,uuid,boolean,text) to service_role;

create function public.claim_checkout(p_order uuid,p_auth_user uuid,p_attempt uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select notai_private.claim_checkout(p_order,p_auth_user,p_attempt);
$$;
create function public.finish_checkout_attempt(
  p_order uuid,p_attempt uuid,p_abandon boolean default false,p_expired_session text default null
) returns boolean language sql security invoker set search_path='' as $$
  select notai_private.finish_checkout_attempt(p_order,p_attempt,p_abandon,p_expired_session);
$$;
revoke all on function public.claim_checkout(uuid,uuid,uuid),
  public.finish_checkout_attempt(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.claim_checkout(uuid,uuid,uuid),
  public.finish_checkout_attempt(uuid,uuid,boolean,text) to service_role;
