-- Buyers retain a per-unit receipt after another wearer takes ownership of a shirt.
-- Derive it from the live handoff, so cancellation, expiry and acceptance need no second write.
create function notai_private.buyer_shirt_handoffs(p_order uuid)
returns table(order_item_id uuid,unit_number integer,state text)
language sql stable security definer set search_path='' as $$
  select i.id, s.unit_number,
    case when o.gift_invitation_id is not null and s.wearer_id is not null then 'gift_assigned'
         when s.wearer_id is not null then 'accepted'
         when o.payment_status<>'paid' or s.qr_state<>'active' then 'unavailable'
         when h.expires_at>now() then 'pending'
         when h.expires_at is not null then 'expired'
         else 'with_buyer' end
  from public.orders o
  join public.order_items i on i.order_id=o.id
  join public.shirts s on s.order_item_id=i.id
  left join notai_private.shirt_handoffs h on h.shirt_id=s.id
  where o.id=p_order and o.user_id=(select notai_private.current_profile())
    and o.payment_status in ('paid','partially_refunded')
  order by i.id,s.unit_number;
$$;
create function public.buyer_shirt_handoffs(p_order uuid)
returns table(order_item_id uuid,unit_number integer,state text)
language sql stable security invoker set search_path='' as $$
  select * from notai_private.buyer_shirt_handoffs(p_order);
$$;
revoke all on function public.buyer_shirt_handoffs(uuid), notai_private.buyer_shirt_handoffs(uuid)
  from public, anon, authenticated;
grant execute on function public.buyer_shirt_handoffs(uuid), notai_private.buyer_shirt_handoffs(uuid)
  to authenticated;
