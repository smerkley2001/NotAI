-- Receipts refer to immutable revisions. Do not duplicate names or artwork.
create table notai_private.design_save_receipts(
  user_id uuid not null, request_key uuid not null, fingerprint bytea not null, revision_id uuid not null,
  primary key(user_id,request_key),
  foreign key(revision_id,user_id) references public.design_revisions(id,user_id) on delete cascade
);
create index design_save_receipts_revision on notai_private.design_save_receipts(revision_id,user_id);
alter table notai_private.design_save_receipts enable row level security;
revoke all on notai_private.design_save_receipts from public,anon,authenticated;

-- Keep existing callers of the four-argument save working. The editor supplies
-- a key for each explicit save, including a new design or Save a copy.
create function notai_private.save_design(p_design_id uuid,p_expected_revision integer,p_name text,p_design jsonb,p_request_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  owner_id uuid:=notai_private.current_profile();
  receipt notai_private.design_save_receipts;
  fingerprint bytea;
  saved jsonb;
  revision public.design_revisions;
begin
  if p_request_key is null then raise exception 'Missing save request.';end if;
  fingerprint:=sha256(convert_to(jsonb_build_array(p_design_id,p_expected_revision,p_name,p_design)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text||p_request_key::text,11));
  select * into receipt from notai_private.design_save_receipts where user_id=owner_id and request_key=p_request_key;
  if found then
    if receipt.fingerprint is distinct from fingerprint then
      raise exception 'This save request already recorded different changes. Reopen your design.' using errcode='22023';
    end if;
  else
    saved:=notai_private.save_design(p_design_id,p_expected_revision,p_name,p_design);
    insert into notai_private.design_save_receipts(user_id,request_key,fingerprint,revision_id)
      values(owner_id,p_request_key,fingerprint,(saved->>'revision_id')::uuid) returning * into receipt;
  end if;
  select * into strict revision from public.design_revisions where id=receipt.revision_id and user_id=owner_id;
  return jsonb_build_object('design_id',revision.design_id,'revision_id',revision.id,
    'revision_number',revision.revision_number,'revision',to_jsonb(revision)-'user_id');
end $$;
create function public.save_design(p_design_id uuid,p_expected_revision integer,p_name text,p_design jsonb,p_request_key uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select notai_private.save_design(p_design_id,p_expected_revision,p_name,p_design,p_request_key);
$$;
revoke all on function public.save_design(uuid,integer,text,jsonb,uuid),
  notai_private.save_design(uuid,integer,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_design(uuid,integer,text,jsonb,uuid),
  notai_private.save_design(uuid,integer,text,jsonb,uuid) to authenticated;
