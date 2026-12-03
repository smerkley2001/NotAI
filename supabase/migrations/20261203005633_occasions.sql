begin;

create table public.occasions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (length(slug) <= 64 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  event_date date,
  featured boolean not null default false,
  featured_from date, featured_to date, order_from date, order_to date,
  colors jsonb not null default '[]' check (jsonb_typeof(colors)='array' and jsonb_array_length(colors)<=12),
  garment_colors jsonb not null default '["black"]' check (jsonb_typeof(garment_colors)='array' and jsonb_array_length(garment_colors) between 1 and 4 and garment_colors <@ '["black","white","charcoal","navy"]'),
  symbols jsonb not null default '[]' check (jsonb_typeof(symbols)='array' and jsonb_array_length(symbols)<=12),
  starters jsonb not null default '[]' check (jsonb_typeof(starters)='array' and jsonb_array_length(starters)<=12),
  version integer not null default 1 check(version>0),
  check (featured_to>=featured_from), check(order_to>=order_from)
);
create table public.occasion_versions (
  id uuid not null references public.occasions(id),
  version integer not null, definition jsonb not null,
  primary key(id,version)
);
alter table public.occasions enable row level security;
alter table public.occasion_versions enable row level security;
revoke all on public.occasions,public.occasion_versions from public,anon,authenticated,service_role;
grant select,insert,update on public.occasions to service_role;
grant select on public.occasion_versions to service_role;

create function notai_private.version_occasion() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.id<>old.id or new.slug<>old.slug then
      raise exception 'An existing occasion must keep its permanent link';
    end if;
    new.version:=old.version+1;
  else
    new.version:=1;
  end if;
  return new;
end $$;
create trigger occasion_version before update or insert on public.occasions
for each row execute function notai_private.version_occasion();
create function notai_private.archive_occasion_version() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.occasion_versions(id,version,definition) values(new.id,new.version,to_jsonb(new));
  return new;
end $$;
create trigger occasion_history after update or insert on public.occasions
for each row execute function notai_private.archive_occasion_version();
create trigger occasion_version_immutable before update or delete on public.occasion_versions
for each row execute function public.notai_immutable_record();
revoke all on function notai_private.archive_occasion_version(),notai_private.version_occasion() from public,anon,authenticated;

alter table public.design_revisions add column occasion jsonb;
alter table public.orders add column occasion_id uuid references public.occasions(id);
create index orders_by_occasion on public.orders(occasion_id,order_number) where occasion_id is not null;

create function notai_private.occasion_snapshot(p_design jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare ref jsonb:=nullif(p_design->'occasion','null'::jsonb);
        edition jsonb; symbol jsonb; selected text:=p_design->>'icon_key'; result jsonb;
begin
  if ref is null then
    if selected='tree' then raise exception 'Choose an occasion for this symbol'; end if;
    return null;
  end if;
  select v.definition into edition from public.occasion_versions v
   where v.id=(ref->>'id')::uuid and v.version=(ref->>'version')::integer and v.definition->>'status'='published';
  if edition is null then raise exception 'This occasion edition is unavailable'; end if;
  result:=jsonb_build_object('id',edition->'id','version',edition->'version','slug',edition->'slug','name',edition->'name');
  if ref->'symbol'->>'key' is not null or selected='tree' then
    select s into symbol from jsonb_array_elements(edition->'symbols') s
     where s->>'key'=coalesce(ref->'symbol'->>'key',selected);
    if symbol is null then raise exception 'Choose a symbol from this occasion'; end if;
    if (symbol->>'image' is not null and selected<>'star') or
       (symbol->>'image' is null and selected<>symbol->>'key') then raise exception 'Invalid occasion symbol'; end if;
    result:=result||jsonb_build_object('symbol',symbol);
  end if;
  return result;
end $$;
revoke all on function notai_private.occasion_snapshot(jsonb) from public,anon,authenticated;

create or replace function notai_private.save_design(p_design_id uuid,p_expected_revision integer,p_name text,p_design jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; target_id uuid; current_revision integer; new_revision uuid;
begin
 owner_id:=notai_private.current_profile();
 if p_name is null or length(btrim(p_name)) not between 1 and 120 then raise exception 'Name must be 1–120 characters'; end if;
 if jsonb_typeof(p_design) is distinct from 'object'
 or jsonb_typeof(p_design->'line1') is distinct from 'string' or p_design->>'line1' is null or length(p_design->>'line1')>32
 or jsonb_typeof(p_design->'line2') is distinct from 'string' or p_design->>'line2' is null or length(p_design->>'line2')>32
 or p_design->>'icon_key' is null or p_design->>'icon_key' not in ('soccer','volleyball','basketball','guitar','art','paw','books','star','heart','gaming','tree')
 or p_design->>'font_key' is null or p_design->>'font_key' not in ('modern','classic','tech-mono','friendly','clean')
 or p_design->>'shirt_color' is null or p_design->>'shirt_color' not in ('charcoal','black','navy','white')
 or p_design->>'accent_color' is null or p_design->>'accent_color' !~ '^#[0-9A-Fa-f]{6}$'
 then raise exception 'Invalid personalization'; end if;
 if p_design_id is null then
  if p_expected_revision is distinct from 0 then raise exception 'New design must start at revision 0'; end if;
  insert into public.designs(user_id,name) values(owner_id,btrim(p_name)) returning id into target_id;
  current_revision:=0;
 else
  select id into target_id from public.designs where id=p_design_id and user_id=owner_id and archived_at is null for update;
  if target_id is null then raise exception 'Design not found' using errcode='42501'; end if;
  select coalesce(max(revision_number),0) into current_revision from public.design_revisions where design_id=target_id;
  if p_expected_revision is distinct from current_revision then raise exception 'Design changed in another tab; reload or save a copy' using errcode='40001'; end if;
  update public.designs set name=btrim(p_name),updated_at=now() where id=target_id;
 end if;
 insert into public.design_revisions(design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color,format_version,layout,occasion)
 values(target_id,owner_id,current_revision+1,p_design->>'line1',p_design->>'line2',p_design->>'icon_key',p_design->>'font_key',p_design->>'accent_color',p_design->>'shirt_color',1,'{}',notai_private.occasion_snapshot(p_design))
 returning id into new_revision;
 return jsonb_build_object('design_id',target_id,'revision_id',new_revision,'revision_number',current_revision+1);
end $$;

create or replace function notai_private.personalization(r public.design_revisions) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('line1',r.line1,'line2',r.line2,'icon_key',r.icon_key,
  'font_key',r.font_key,'accent_color',r.accent_color,'shirt_color',r.shirt_color))
  || case when r.occasion is null then '{}'::jsonb else jsonb_build_object('occasion',r.occasion) end;
$$;

create function notai_private.check_occasion_order() returns trigger language plpgsql set search_path='' as $$
declare ref jsonb:=new.personalization_snapshot->'occasion'; current_occasion public.occasions;
        today date:=(current_timestamp at time zone 'America/Chicago')::date;
begin
  if ref is null then return new; end if;
  select * into strict current_occasion from public.occasions where id=(ref->>'id')::uuid for share;
  if current_occasion.status<>'published' or current_occasion.order_from>today or current_occasion.order_to<today then
    raise exception 'Ordering is closed for this occasion.';
  end if;
  if not current_occasion.garment_colors ? (new.personalization_snapshot->>'shirt_color') then
    raise exception 'Choose an available garment color for this occasion.';
  end if;
  update public.orders set occasion_id=current_occasion.id where id=new.order_id;
  return new;
end $$;
create trigger order_occasion before insert on public.order_items for each row execute function notai_private.check_occasion_order();
revoke all on function notai_private.check_occasion_order() from public,anon,authenticated;

create function public.occasion_sales() returns table(occasion_id uuid,orders_count bigint,shirts_count bigint)
language sql stable security invoker set search_path='' as $$
 select o.occasion_id,count(distinct o.id),sum(i.quantity)::bigint
 from public.orders o join public.order_items i on i.order_id=o.id
 where o.occasion_id is not null and o.payment_status in ('paid','partially_refunded') group by o.occasion_id;
$$;
revoke all on function public.occasion_sales() from public,anon,authenticated;
grant execute on function public.occasion_sales() to service_role;

insert into public.occasions
(slug,name,description,status,event_date,featured,featured_from,featured_to,colors,symbols,starters)
values('christmas','Christmas','For the traditions you keep, the people you gather with, and the part of Christmas that feels like you.',
'published','2026-12-25',true,'2026-11-01','2026-12-25',
'["#C94343","#18724B","#E6B64D"]',
'[{"key":"tree","label":"Christmas tree","image":null},{"key":"star","label":"Christmas star","image":null},{"key":"heart","label":"Christmas heart","image":null}]',
'[{"name":"Tree tradition","line1":"first to hang the lights","line2":"last to take them down","icon_key":"tree","accent_color":"#18724B"},
  {"name":"The family baker","line1":"keeper of the cookie recipe","line2":"generous with the sprinkles","icon_key":"heart","accent_color":"#C94343"},
  {"name":"Christmas morning","line1":"up before the sunrise","line2":"for the people around my tree","icon_key":"star","accent_color":"#E6B64D"}]');

commit;
