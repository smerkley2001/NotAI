-- Validate new customer text at the point of persistence, including direct
-- profile edits and the existing gift and shirt RPCs. No backfill, no new grants.
create function notai_private.customer_text(
  raw_value text, field_name text, max_chars integer, multiline boolean, optional boolean
) returns text language plpgsql immutable set search_path='' as $$
declare cleaned text; checked text;
begin
  if optional and raw_value='' then return ''; end if;
  if raw_value is null or length(raw_value)>max_chars*3 then
    raise exception 'Please check the % (up to % characters).',field_name,max_chars using errcode='22023';
  end if;
  cleaned:=normalize(case when multiline then replace(replace(raw_value,E'\r\n',E'\n'),E'\r',E'\n') else raw_value end,NFC);
  checked:=case when multiline then replace(cleaned,E'\n',' ') else cleaned end;
  -- Check a copy so that legitimate joined names, emoji and newlines survive.
  checked:=regexp_replace(checked,U&'(?<=[\2300-\27ff\2b00-\2bff\+01f000-\+01faff])[\fe0e\fe0f]','','g');
  checked:=regexp_replace(checked,U&'(?<=[\2300-\27ff\+01f000-\+01faff])\200d(?=[\2300-\27ff\+01f000-\+01faff])','','g');
  checked:=regexp_replace(checked,U&'(?<=[\0620-\06ff\0900-\0dff])[\200c\200d](?=[\0620-\06ff\0900-\0dff])','','g');
  if length(cleaned)>max_chars or not notai_private.visible_text(checked)
     or checked ~ U&'[\007f-\009f\+0110bd\+0110cd\+013430-\+01343f]' then
    raise exception 'Use visible text without hidden formatting for the % (up to % characters).',field_name,max_chars using errcode='22023';
  end if;
  return btrim(cleaned,U&' \000a\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\202f\205f\3000');
end $$;
revoke all on function notai_private.customer_text(text,text,integer,boolean,boolean) from public,anon,authenticated;

-- Validate changed fields only. Closing a gift, withdrawing a photo, changing
-- visibility and answering a historical request never revalidate unrelated text.
create function notai_private.check_customer_text() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  case tg_table_name
    when 'profiles' then
      if tg_op='INSERT' or new.full_name is distinct from old.full_name then
        new.full_name:=notai_private.customer_text(new.full_name,'profile name',200,false,false);
      end if;
    when 'gift_invitations' then
      if tg_op='INSERT' or new.message is distinct from old.message then
        new.message:=notai_private.customer_text(new.message,'gift message',500,true,true);
      end if;
    when 'shirts' then
      if tg_op='INSERT' or new.story is distinct from old.story then
        new.story:=notai_private.customer_text(new.story,'shirt story',1000,true,true);
      end if;
    when 'customer_showcase' then
      if tg_op='INSERT' or new.story is distinct from old.story then
        new.story:=notai_private.customer_text(new.story,'customer story',600,true,new.state='withdrawn');
      end if;
      if tg_op='INSERT' or new.display_name is distinct from old.display_name then
        new.display_name:=notai_private.customer_text(new.display_name,'public name',60,false,true);
      end if;
      if tg_op='INSERT' or new.review_note is distinct from old.review_note then
        new.review_note:=notai_private.customer_text(new.review_note,'review note',300,true,true);
      end if;
    when 'order_events' then
      if tg_op='INSERT' or new.details->'message' is distinct from old.details->'message' then
        if jsonb_typeof(new.details->'message') is distinct from 'string' then
          raise exception 'Enter a customer message.' using errcode='22023';
        end if;
        new.details:=jsonb_set(new.details,'{message}',to_jsonb(notai_private.customer_text(new.details->>'message','message',600,true,false)));
      end if;
      if new.event_type='buyer_review_answered' then
        if jsonb_typeof(new.details->'reply') is distinct from 'string' then
          raise exception 'Enter a reply.' using errcode='22023';
        end if;
        new.details:=jsonb_set(new.details,'{reply}',to_jsonb(notai_private.customer_text(new.details->>'reply','reply',600,true,false)));
      end if;
  end case;
  return new;
end $$;
revoke all on function notai_private.check_customer_text() from public,anon,authenticated;
create trigger customer_profile_text before insert or update of full_name on public.profiles
  for each row execute function notai_private.check_customer_text();
create trigger customer_gift_text before insert or update of message on public.gift_invitations
  for each row execute function notai_private.check_customer_text();
create trigger customer_story_text before insert or update of story on public.shirts
  for each row execute function notai_private.check_customer_text();
create trigger customer_showcase_text before insert or update of story,display_name,review_note on public.customer_showcase
  for each row execute function notai_private.check_customer_text();
create trigger customer_request_text before insert or update of details,event_type on public.order_events
  for each row when(new.event_type in ('buyer_review_requested','buyer_review_answered'))
  execute function notai_private.check_customer_text();
