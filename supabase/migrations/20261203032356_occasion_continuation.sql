create or replace function notai_private.stage_shirt(p_account uuid,p_state jsonb) returns void
language plpgsql security definer set search_path='' as $$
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
    insert into notai_private.shirt_continuations(account_id,draft_key,draft,draft_at,preferred_size,review_requested)
    values(p_account,idea_key,jsonb_build_object('name',idea->>'name','design',idea->'design'),idea_time,
      case when idea->>'size' in ('XS','S','M','L','XL','2XL') then idea->>'size' end,coalesce(idea->'review'='true'::jsonb,false))
    on conflict(account_id) do update set draft_key=excluded.draft_key,draft=excluded.draft,draft_at=excluded.draft_at,
      preferred_size=excluded.preferred_size,review_requested=excluded.review_requested,review_revision=null,saved_design_id=null
    where shirt_continuations.draft_key is distinct from excluded.draft_key
      and (shirt_continuations.draft_at is null or excluded.draft_at>=shirt_continuations.draft_at);
  end if;
end $$;

