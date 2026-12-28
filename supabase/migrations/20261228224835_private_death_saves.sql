-- Private death saves (rule privateDeathSaves): a character whose sheet says so (settings.deathSavesHidden) keeps its
-- death saves from the other players. Their history lines can go to the DM only, as rolls can, and the sheet others
-- see shows none until three failures. The DM sees them as before.

create or replace function public.add_events(p_campaign uuid, p_character uuid, p_events jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_e jsonb; v_at timestamptz; v_some boolean;
begin
  if p_character is null then perform private.need_dm(p_campaign);
  elsif not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.campaign_id = p_campaign and m.user_id = v_me) then raise exception 'not_found'; end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 100 or octet_length(p_events::text) > 200000 then raise exception 'too_big'; end if;
  for v_e in select value from jsonb_array_elements(p_events) loop
    if (v_e ->> 'kind') not in ('damage', 'heal', 'temp', 'death', 'add', 'remove', 'roll') or v_e ->> 'kind' is null then raise exception 'bad_data'; end if;
    v_some := v_e ? 'to';
    if v_some and (v_e ->> 'kind' not in ('roll', 'death') or jsonb_typeof(v_e -> 'to') <> 'array') then raise exception 'bad_data'; end if;
    v_at := to_timestamp((v_e ->> 'time')::double precision / 1000);
    if v_at > now() or v_at < now() - interval '30 days' then v_at := now(); end if;
    perform private.log_event(p_campaign, p_character, v_e ->> 'kind', coalesce(v_e ->> 'text', ''), v_some, jsonb_strip_nulls(jsonb_build_object('result', v_e -> 'result', 'detail', left(v_e ->> 'detail', 1000),
      'natural', case when jsonb_typeof(v_e -> 'natural') = 'number' then v_e -> 'natural' end,
      'dice', case when v_e ->> 'kind' = 'roll' and jsonb_typeof(v_e -> 'dice') = 'object' and octet_length((v_e -> 'dice')::text) <= 6000 then v_e -> 'dice' end)), v_at);
    if v_some then
      update private.campaign_events e set shown_to = array(select distinct m.user_id from private.campaign_members m where m.campaign_id = p_campaign and m.user_id <> v_me and v_e -> 'to' ? m.user_id::text)
        where e.id = currval(pg_get_serial_sequence('private.campaign_events', 'id'));
    end if;
  end loop;
end $$;

-- also leaves out the display setting dice, which nobody else needs
create or replace function private.redact(p_data jsonb, p_visibility jsonb, p_who text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, case
      when e.key = 'details' then (select coalesce(jsonb_object_agg(d.key, d.value), '{}')
        from jsonb_each(case when jsonb_typeof(e.value) = 'object' then e.value else '{}' end) d
        where private.shows(p_visibility, 'details.' || d.key, p_who))
      when e.key = 'settings' and jsonb_typeof(e.value) = 'object' then e.value - array['sheetBackground', 'themeColors', 'abilityColors', 'speedColors', 'armorColors', 'historyColors', 'damageColors', 'uiColors', 'sheetLayout', 'gifts', 'dice']
      when e.key = 'deathSaves' and p_who <> 'dm' and p_data -> 'settings' -> 'deathSavesHidden' = 'true'::jsonb
        then case when jsonb_typeof(e.value -> 'fail') = 'number' and (e.value ->> 'fail')::numeric >= 3 then e.value else '{"success": 0, "fail": 0}'::jsonb end
      else e.value end), '{}')
  from jsonb_each(p_data) e where e.key = 'details' or private.shows(p_visibility, e.key, p_who)
$$;
