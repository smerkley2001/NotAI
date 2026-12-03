begin;
alter table notai_private.shirt_continuations
  add column preferred_style integer check (preferred_style in (12,71,438));

CREATE OR REPLACE FUNCTION notai_private.stage_shirt(p_account uuid, p_state jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare source_id uuid; scan_time timestamptz; idea jsonb:=p_state->'draft'; idea_key uuid; idea_time timestamptz;
begin
  -- Discard embedded artwork before the bounded handoff. save_design restores the published edition.
  p_state:=p_state #- '{draft,design,occasion,symbol,image}';
  idea:=p_state->'draft';
  if p_account is null or jsonb_typeof(p_state) is distinct from 'object' or octet_length(p_state::text)>6000 then return; end if;
  if p_state->>'token' ~ '^[a-f0-9]{32}$' and p_state->>'scanned_at' ~ '^[0-9]{13}$' then
    scan_time:=least(now(),to_timestamp((p_state->>'scanned_at')::bigint/1000.0));
    if scan_time>now()-interval '30 days' then
      source_id:=notai_private.referral_shirt(p_state->>'token',p_account);
      if source_id is not null then
        insert into notai_private.shirt_continuations(account_id,source_shirt_id,scanned_at) values(p_account,source_id,scan_time)
        on conflict(account_id) do update set source_shirt_id=excluded.source_shirt_id,scanned_at=excluded.scanned_at
        where shirt_continuations.scanned_at is null or shirt_continuations.scanned_at<excluded.scanned_at;
      end if;
    end if;
  end if;
  if jsonb_typeof(idea)='object' and jsonb_typeof(idea->'design')='object' and length(btrim(idea->>'name')) between 1 and 120
     and idea->>'key' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' and octet_length(idea::text)<=3500 then
    idea_key:=(idea->>'key')::uuid;
    idea_time:=case when idea->>'at' ~ '^[0-9]{13}$' then least(now(),to_timestamp((idea->>'at')::bigint/1000.0)) else now() end;
    if idea_time<=now()-interval '30 days' then return; end if;
    insert into notai_private.shirt_continuations(account_id,draft_key,draft,draft_at,preferred_size,preferred_style,review_requested)
    values(p_account,idea_key,jsonb_build_object('name',idea->>'name','design',idea->'design'),idea_time,
      case when idea->>'size' in ('XS','S','M','L','XL','2XL','3XL','4XL','5XL') then idea->>'size' end,
      case when idea->>'style' in ('12','71','438') then (idea->>'style')::integer end,
      coalesce(idea->'review'='true'::jsonb,false))
    on conflict(account_id) do update set draft_key=excluded.draft_key,draft=excluded.draft,draft_at=excluded.draft_at,
      preferred_size=excluded.preferred_size,preferred_style=excluded.preferred_style,review_requested=excluded.review_requested,review_revision=null,saved_design_id=null
    where shirt_continuations.draft_key is distinct from excluded.draft_key
      and (shirt_continuations.draft_at is null or excluded.draft_at>=shirt_continuations.draft_at);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION notai_private.resume_my_shirt()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid:=notai_private.current_profile(); account uuid:=(select auth.uid()); c notai_private.shirt_continuations; saved jsonb;
begin
  select * into c from notai_private.shirt_continuations where account_id=account for update;
  if not found then return null; end if;
  if c.draft is not null and c.draft_at>now()-interval '30 days' then
    begin
      saved:=notai_private.save_design(null,0,c.draft->>'name',c.draft->'design');
      c.saved_design_id:=(saved->>'design_id')::uuid;
      if c.review_requested then
        select r.id into c.review_revision from public.design_revisions r
        where r.design_id=c.saved_design_id and r.user_id=owner_id and r.revision_number=(saved->>'revision_number')::integer;
      end if;
    exception when raise_exception then
      -- Invalid guest input cannot block a confirmed customer from finishing a profile.
      c.saved_design_id:=null;
    end;
    update notai_private.shirt_continuations set draft=null,saved_design_id=c.saved_design_id,review_revision=c.review_revision where account_id=account;
  end if;
  if c.saved_design_id is not null and c.draft_at>now()-interval '30 days'
     and exists(select from public.designs where id=c.saved_design_id and user_id=owner_id and archived_at is null) then
    return jsonb_build_object('design_id',c.saved_design_id,'size',c.preferred_size)||jsonb_strip_nulls(jsonb_build_object('style',c.preferred_style))||case when c.review_revision is null then '{}'::jsonb else jsonb_build_object('review_revision',c.review_revision) end;
  end if;
  if c.scanned_at>now()-interval '30 days' then return jsonb_build_object('start',true); end if;
  return null;
end $function$;

-- Product notes, measurements, image and cost describe one supplier mapping.
-- Invalidate them atomically for any writer that changes the underlying garment.
create function notai_private.clear_remapped_variant_details()
returns trigger language plpgsql set search_path='' as $$
begin
  new.fit_notes := null;
  new.measurements := '{}'::jsonb;
  new.catalog_image_url := null;
  new.supplier_cost_minor := null;
  new.supplier_checked_at := null;
  return new;
end $$;
revoke all on function notai_private.clear_remapped_variant_details() from public,anon,authenticated;
create trigger clear_remapped_variant_details before update on public.product_variants
for each row when (
  (old.fulfillment_provider,old.provider_product_id,old.provider_variant_id,old.color_key,old.size_key)
  is distinct from
  (new.fulfillment_provider,new.provider_product_id,new.provider_variant_id,new.color_key,new.size_key)
) execute function notai_private.clear_remapped_variant_details();
commit;
