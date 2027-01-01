CREATE OR REPLACE FUNCTION notai_private.record_shipment(p_order uuid, p_carrier text, p_tracking text, p_key uuid, p_delivered boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders;shipment uuid; prior public.shipments;
begin
 select * into o from public.orders where id=p_order and payment_status='paid' for update;if o.id is null then raise exception 'Only fully paid orders can be fulfilled';end if;
 if notai_private.dispute_hold(p_order) then raise exception 'Order has a payment dispute';end if;
 if p_carrier is null or length(btrim(p_carrier)) not between 1 and 100 or p_tracking is null or length(btrim(p_tracking)) not between 1 and 150 or p_key is null or p_delivered is null then raise exception 'Carrier and tracking required';end if;
 select * into prior from public.shipments
   where provider_shipment_id='manual:'||p_key::text and order_id=p_order for update;
 if found then
   if prior.carrier is distinct from btrim(p_carrier) or prior.tracking_number is distinct from btrim(p_tracking) then
     raise exception 'Shipment details changed for this request' using errcode='NA409';
   end if;
   -- An old handoff may be replayed after delivery. Only allow forward progress.
   if p_delivered and prior.delivered_at is null and prior.returned_at is null and o.fulfillment_status='shipped' then
     update public.shipments set delivered_at=now() where id=prior.id;
     update public.orders set fulfillment_status='delivered',updated_at=now() where id=o.id;
   end if;
   return prior.id;
 end if;
  if exists(select 1 from public.shipment_shirts ss join public.order_items i on i.id=(select order_item_id from public.shirts where id=ss.shirt_id) where i.order_id=p_order) then raise exception 'Order already has a shipment';end if;
  insert into public.shipments(order_id,user_id,carrier,tracking_number,provider_shipment_id,shipped_at,delivered_at) values(o.id,o.user_id,btrim(p_carrier),btrim(p_tracking),'manual:'||p_key::text,now(),case when p_delivered then now() else null end) returning id into shipment;
  insert into public.shipment_shirts(shipment_id,shirt_id,user_id) select shipment,s.id,s.user_id from public.shirts s join public.order_items i on i.id=s.order_item_id where i.order_id=o.id;
 update public.orders set fulfillment_status=case when p_delivered then 'delivered' else 'shipped' end,updated_at=now() where id=o.id;
 insert into public.order_events(order_id,event_type,details) values(o.id,'shipment_recorded',jsonb_build_object('shipment_id',shipment));return shipment;
end $function$;
