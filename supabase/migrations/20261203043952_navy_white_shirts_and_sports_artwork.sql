begin;
-- Verified against Printful product 71 on 2026-12-03.
-- Preserve existing product IDs, order snapshots and historical renderer versions.
insert into public.product_variants
(sku,product_name,color_key,size_key,currency,price_minor,active,fulfillment_provider,provider_variant_id,fit_notes,measurements)
select 'BC3001-'||v.code||'-'||v.size,b.product_name,v.color,v.size,b.currency,b.price_minor,v.available,'Printful',v.variant,b.fit_notes,b.measurements
from (values
 ('NVY','navy','XS','9546',true),('NVY','navy','S','4111',true),('NVY','navy','M','4112',true),
 ('NVY','navy','L','4113',true),('NVY','navy','XL','4114',true),('NVY','navy','2XL','4115',true),
 ('WHT','white','XS','9526',false),('WHT','white','S','4011',true),('WHT','white','M','4012',true),
 ('WHT','white','L','4013',true),('WHT','white','XL','4014',true),('WHT','white','2XL','4015',true)
) as v(code,color,size,variant,available)
join public.product_variants b on b.sku='BC3001-BLK-'||v.size
on conflict (sku) do nothing;
update public.occasions set garment_colors='["black","navy","white"]'::jsonb
where slug='christmas' and garment_colors='["black"]'::jsonb;
alter table public.order_print_jobs alter column renderer_version set default 'notai-print-v4';
commit;
