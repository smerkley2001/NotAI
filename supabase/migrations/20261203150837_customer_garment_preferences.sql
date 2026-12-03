begin;
alter table public.design_revisions
  add column preferred_style integer check (preferred_style in (12,71,438)),
  add column preferred_size text check (preferred_size in ('XS','S','M','L','XL','2XL','3XL','4XL','5XL'));
CREATE OR REPLACE FUNCTION notai_private.save_design(p_design_id uuid, p_expected_revision integer, p_name text, p_design jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid; target_id uuid; current_revision integer; new_revision uuid;
 selected_style integer; selected_size text;
begin
 owner_id:=notai_private.current_profile();
 if p_name is null or length(btrim(p_name)) not between 1 and 120 then raise exception 'Name must be 1–120 characters'; end if;
 if jsonb_typeof(p_design) is distinct from 'object'
 or jsonb_typeof(p_design->'line1') is distinct from 'string' or p_design->>'line1' is null or length(p_design->>'line1')>32
 or jsonb_typeof(p_design->'line2') is distinct from 'string' or p_design->>'line2' is null or length(p_design->>'line2')>32
 or p_design->>'icon_key' is null or p_design->>'icon_key' not in ('soccer','volleyball','basketball','guitar','art','paw','books','star','heart','gaming','tree')
 or p_design->>'font_key' is null or p_design->>'font_key' not in ('modern','classic','tech-mono','friendly','clean')
 or p_design->>'shirt_color' is null or p_design->>'shirt_color' not in ('charcoal','black','navy','white','red','royal','sport-grey','forest-green')
 or p_design->>'accent_color' is null or p_design->>'accent_color' !~ '^#[0-9A-Fa-f]{6}$'
 then raise exception 'Invalid personalization'; end if;
 if p_design->>'preferred_style' is not null then
   if p_design->>'preferred_style' not in ('12','71','438') then raise exception 'Unknown shirt style'; end if;
   selected_style:=(p_design->>'preferred_style')::integer;
 end if;
 selected_size:=p_design->>'preferred_size';
 if selected_size not in ('XS','S','M','L','XL','2XL','3XL','4XL','5XL') then raise exception 'Unknown shirt size'; end if;
 if p_design_id is null then
  if p_expected_revision is distinct from 0 then raise exception 'New design must start at revision 0'; end if;
  insert into public.designs(user_id,name) values(owner_id,btrim(p_name)) returning id into target_id;
  current_revision:=0;
 else
  select id into target_id from public.designs where id=p_design_id and user_id=owner_id and archived_at is null for update;
  if target_id is null then raise exception 'Design not found' using errcode='42501'; end if;
  select coalesce(max(revision_number),0) into current_revision from public.design_revisions where design_id=target_id;
  if p_expected_revision is distinct from current_revision then raise exception 'Design changed in another tab; reload or save a copy' using errcode='40001'; end if;
  select coalesce(selected_style,r.preferred_style),coalesce(selected_size,r.preferred_size)
  into selected_style,selected_size from public.design_revisions r
  where r.design_id=target_id and r.revision_number=current_revision;
  update public.designs set name=btrim(p_name),updated_at=now() where id=target_id;
 end if;
 insert into public.design_revisions(design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color,format_version,layout,occasion,preferred_style,preferred_size)
 values(target_id,owner_id,current_revision+1,p_design->>'line1',p_design->>'line2',p_design->>'icon_key',p_design->>'font_key',p_design->>'accent_color',p_design->>'shirt_color',1,'{}',notai_private.occasion_snapshot(p_design),selected_style,selected_size)
 returning id into new_revision;
 return jsonb_build_object('design_id',target_id,'revision_id',new_revision,'revision_number',current_revision+1);
end $function$
;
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
      saved:=notai_private.save_design(null,0,c.draft->>'name',(c.draft->'design') || jsonb_build_object('preferred_style',c.preferred_style,'preferred_size',c.preferred_size));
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
end $function$
;
commit;
