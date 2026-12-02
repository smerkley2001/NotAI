-- The QR token stays permanent. A separately allocated code is easier to type from fabric.
create table public.shirt_addresses (
  shirt_id uuid primary key references public.shirts(id) on delete cascade,
  code text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{8}$')
);
alter table public.shirt_addresses enable row level security;
revoke all on public.shirt_addresses from public, anon, authenticated, service_role;
grant select on public.shirt_addresses to authenticated, service_role;
create policy read_own_shirt_address on public.shirt_addresses for select to authenticated
  using (exists (select from public.shirts s where s.id=shirt_id));

create function notai_private.assign_shirt_address(p_shirt uuid) returns void
language plpgsql set search_path='' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  entropy bytea;
  candidate text;
begin
  loop
    entropy := sha256(uuid_send(gen_random_uuid()));
    select string_agg(substr(alphabet,1+get_byte(entropy,n)%32,1),'' order by n)
      into candidate from generate_series(0,7) as bytes(n);
    insert into public.shirt_addresses(shirt_id,code) values(p_shirt,candidate) on conflict do nothing;
    exit when found or exists (select from public.shirt_addresses where shirt_id=p_shirt);
  end loop;
end $$;
create function notai_private.new_shirt_address() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform notai_private.assign_shirt_address(new.id);
  return new;
end $$;
revoke all on function notai_private.assign_shirt_address(uuid), notai_private.new_shirt_address()
  from public, anon, authenticated;
create trigger assign_printed_shirt_address after insert on public.shirts
  for each row execute function notai_private.new_shirt_address();
do $$ declare shirt uuid; begin
  for shirt in select id from public.shirts loop
    perform notai_private.assign_shirt_address(shirt);
  end loop;
end $$;

-- Reuse the canonical reader's paid, active and privacy checks. A missing/private-ineligible
-- result remains SQL NULL, so it never discloses the long token for an inactive shirt.
create function notai_private.read_short_shirt(p_code text) returns jsonb
language sql stable security definer set search_path='' as $$
  select notai_private.read_shirt(s.qr_token) || jsonb_build_object('token',s.qr_token)
  from public.shirt_addresses a join public.shirts s on s.id=a.shirt_id
  where p_code ~* '^[2-9A-HJ-NP-Z]{4}-?[2-9A-HJ-NP-Z]{4}$'
    and a.code=upper(replace(p_code,'-',''));
$$;
revoke all on function notai_private.read_short_shirt(text) from public, anon, authenticated;
grant execute on function notai_private.read_short_shirt(text) to anon, authenticated, service_role;
create or replace function public.read_shirt(p_token text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select case when length(p_token)=32 then notai_private.read_shirt(p_token)
              else notai_private.read_short_shirt(p_token) end;
$$;
