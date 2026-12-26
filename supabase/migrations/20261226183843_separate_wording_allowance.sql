-- Keep every wording reservation, including in-flight and failed attempts.
-- Image previews have their own allowance. Both still use reserve_ai_cost.
create or replace function notai_private.reserve_ai(p_key uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := notai_private.current_profile();
begin
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 1));
  if (select count(*) from notai_private.ai_requests
      where user_id = owner_id
        and created_at > now() - interval '1 hour'
        and (model is null or model not like 'image:%')) >= 10 then
    raise exception 'Please try wording help again later';
  end if;
  insert into notai_private.ai_requests(id, user_id) values (p_key, owner_id);
end;
$$;
