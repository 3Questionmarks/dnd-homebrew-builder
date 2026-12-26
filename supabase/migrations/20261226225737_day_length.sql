-- Days of another length than 24 hours, set in the campaign's calendar (values.calendar.dayHours in its rules). Party time
-- is kept in seconds since the adventure's first day began, so what day that makes depends on it: when it changes, every
-- time that's kept is moved to the same day and time in days of the new length. The app does the same to characters
-- (fitDay in src/engine/clock.ts), which is why both have the same limits.

create function private.day_secs(p_rules jsonb) returns bigint
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_rules #> '{values,calendar,dayHours}') = 'number' and p_rules #>> '{values,calendar,dayHours}' ~ '^[0-9]{1,3}$'
    then case when (p_rules #>> '{values,calendar,dayHours}')::int between 2 and 100 then (p_rules #>> '{values,calendar,dayHours}')::bigint * 3600 else 86400 end
    else 86400 end
$$;

-- A time past the end of a shorter day is its last moment.
create function private.same_time(p_clock numeric, p_old bigint, p_new bigint) returns bigint
language sql immutable set search_path = '' as $$
  select (floor(p_clock / p_old) * p_new + least(floor(p_clock - floor(p_clock / p_old) * p_old), p_new - 1))::bigint
$$;

create function private.day_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old bigint := private.day_secs(old.rules); v_new bigint := private.day_secs(new.rules); k text;
begin
  update private.campaigns c set clock = private.same_time(c.clock, v_old, v_new) where c.id = new.id;
  update private.party_groups g set clock = private.same_time(g.clock, v_old, v_new) where g.campaign_id = new.id;
  update private.party_rests r set clock = private.same_time(r.clock, v_old, v_new) where r.campaign_id = new.id and r.clock is not null;
  -- those who still have to go through these end up at the right time
  update private.party_steps s set clock = private.same_time(s.clock, v_old, v_new) where s.campaign_id = new.id;
  foreach k in array array['deadline', 'endedAt'] loop
    update private.party_quests q set data = jsonb_set(q.data, array[k], to_jsonb(private.same_time((q.data ->> k)::numeric, v_old, v_new))), version = q.version + 1
      where q.campaign_id = new.id and jsonb_typeof(q.data -> k) = 'number';
  end loop;
  return null;
end $$;
create trigger day_changed after update of rules on private.campaigns for each row when (private.day_secs(old.rules) <> private.day_secs(new.rules)) execute function private.day_changed();

-- ---------- times in the campaign's history ----------

drop function private.span_text(bigint);
create function private.span_text(p_seconds bigint, p_day bigint default 86400) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(x.n || ' ' || x.unit || case when x.n = 1 then '' else 's' end, ' ' order by x.o), 'no time') from (values
    (1, p_seconds / p_day, 'day'), (2, p_seconds % p_day / 3600, 'hour'), (3, p_seconds % 3600 / 60, 'minute'), (4, p_seconds % 60, 'second')) x (o, n, unit) where x.n > 0
$$;
drop function private.clock_text(bigint);
create function private.clock_text(p_clock bigint, p_day bigint) returns text
language sql immutable set search_path = '' as $$
  select 'day ' || (p_clock / p_day + 1) || ', ' || lpad((p_clock % p_day / 3600)::text, 2, '0') || ':' || lpad((p_clock % 3600 / 60)::text, 2, '0')
$$;

-- As before, by the campaign's own days.
create or replace function public.save_party_time(p_campaign uuid, p_on boolean, p_clock bigint, p_start jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c private.campaigns; k text;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if not coalesce(p_on, false) then
    if v_c.time_id is null then return; end if;
    delete from private.party_steps s where s.campaign_id = p_campaign;
    delete from private.party_groups g where g.campaign_id = p_campaign; -- everyone's in the main party again
    update private.campaigns c set time_id = null where c.id = p_campaign;
    perform private.log_event(p_campaign, null, 'time', 'Switched party time off: everyone keeps their own clock again');
    return;
  end if;
  if jsonb_typeof(p_start) is distinct from 'object' then raise exception 'bad_data'; end if;
  foreach k in array array['year', 'month', 'day'] loop
    if coalesce(p_start ->> k, '') !~ '^-?[0-9]{1,7}$' then raise exception 'bad_data'; end if;
  end loop;
  p_start := jsonb_build_object('year', (p_start ->> 'year')::int, 'month', (p_start ->> 'month')::int, 'day', (p_start ->> 'day')::int);
  if v_c.time_id is not null then
    update private.campaigns c set start_date = p_start where c.id = p_campaign;
    return;
  end if;
  if p_clock is null or p_clock not between 0 and 100000000000 then raise exception 'bad_data'; end if;
  update private.campaigns c set time_id = gen_random_uuid(), clock = p_clock, time_at = c.step, start_date = p_start where c.id = p_campaign;
  perform private.log_event(p_campaign, null, 'time', 'Started party time at ' || private.clock_text(p_clock, private.day_secs(v_c.rules)));
end $$;

create or replace function public.move_party_time(p_campaign uuid, p_id uuid, p_from bigint, p_kind text, p_seconds bigint, p_rest jsonb default null, p_group uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_c private.campaigns; v_g private.party_groups; v_went bigint := 0; v_clock bigint; v_hours numeric; v_stopped numeric; v_name text; v_day bigint;
begin
  select * into v_c from private.campaigns c where c.id = p_campaign; v_day := private.day_secs(v_c.rules);
  if p_group is null then
    -- the main party's clock is for those who are with it
    if not private.is_dm(p_campaign, v_me) and not exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = v_me and m.group_id is null) then raise exception 'not_with_party'; end if;
    perform private.need(p_campaign, v_me, case p_kind when 'rest' then 'rest_start' when 'set' then 'time_set' else 'time_pass' end);
  else
    v_g := private.my_group(p_campaign, p_group);
    v_c.clock := v_g.clock; v_c.time_at := v_g.time_at;
  end if;
  if v_c.time_id is null then raise exception 'time_off'; end if;
  if p_id is null then raise exception 'bad_data'; end if;
  if exists (select 1 from private.party_steps s where s.campaign_id = p_campaign and s.id = p_id) then return; end if;
  if p_from is null or p_from > v_c.step then raise exception 'bad_data'; end if;
  if p_from < v_c.time_at then raise exception 'time_moved'; end if;
  if p_kind = 'rest' then
    if jsonb_typeof(p_rest) is distinct from 'object' or coalesce(p_rest ->> 'kind', '') not in ('short', 'long', 'full') or jsonb_typeof(p_rest -> 'hours') is distinct from 'number'
      or (p_rest ? 'stopped' and jsonb_typeof(p_rest -> 'stopped') is distinct from 'number') then raise exception 'bad_data'; end if;
    v_hours := (p_rest ->> 'hours')::numeric; v_stopped := (p_rest ->> 'stopped')::numeric;
    if v_hours not between 0.1 and 1000 or (v_stopped is not null and (v_stopped < 0.1 or v_stopped >= v_hours)) then raise exception 'bad_data'; end if;
    p_rest := jsonb_strip_nulls(jsonb_build_object('kind', p_rest ->> 'kind', 'hours', v_hours, 'stopped', v_stopped));
    v_went := round(coalesce(v_stopped, v_hours) * 3600);
  elsif p_kind = 'pass' then
    if p_seconds is null or p_seconds not between 1 and 316224000 then raise exception 'bad_data'; end if;
    v_went := p_seconds; p_rest := null;
  elsif p_kind = 'set' then
    if p_seconds is null or p_seconds not between 0 and 100000000000 then raise exception 'bad_data'; end if;
    p_rest := null;
  else raise exception 'bad_data'; end if;
  v_clock := case when p_kind = 'set' then p_seconds else v_c.clock + v_went end;
  if v_clock > 100000000000 then raise exception 'bad_data'; end if;
  perform private.add_step(p_campaign, p_group, p_id, p_kind, v_went, v_clock, p_rest, false);

  v_name := case p_rest ->> 'kind' when 'short' then 'Short Rest' when 'long' then 'Long Rest' when 'full' then 'Full Rest' end;
  if p_kind = 'rest' then
    perform private.log_event(p_campaign, null, 'time', coalesce(v_g.name || ': ', 'Party ') || v_name || case when v_stopped is null then ': ' || private.span_text(v_went, v_day) else ' broken off after ' || private.span_text(v_went, v_day) end || '. It''s now ' || private.clock_text(v_clock, v_day));
  elsif p_kind = 'set' then perform private.log_event(p_campaign, null, 'time', 'Set ' || coalesce('the clock of ' || v_g.name, 'party time') || ' to ' || private.clock_text(v_clock, v_day));
  elsif v_went >= 60 then perform private.log_event(p_campaign, null, 'time', coalesce(v_g.name || ': ', '') || private.span_text(v_went, v_day) || ' passed. It''s now ' || private.clock_text(v_clock, v_day));
  end if;
end $$;

create or replace function private.join_up(p_campaign uuid, p_group private.party_groups, p_clock bigint, p_count boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_was bigint; v_by bigint; v_g uuid;
begin
  if p_clock is null or p_clock not between 0 and 100000000000 then raise exception 'bad_data'; end if;
  select c.clock into v_was from private.campaigns c where c.id = p_campaign;
  foreach v_g in array array[null, p_group.id] loop
    v_by := p_clock - case when v_g is null then v_was else p_group.clock end;
    if coalesce(p_count, true) and v_by > 316224000 then raise exception 'bad_data'; end if;
    if v_by > 0 and coalesce(p_count, true) then perform private.add_step(p_campaign, v_g, gen_random_uuid(), 'pass', v_by, p_clock, null, true);
    elsif v_by <> 0 then perform private.add_step(p_campaign, v_g, gen_random_uuid(), 'set', 0, p_clock, null, false); end if;
  end loop;
  delete from private.party_groups g where g.id = p_group.id; -- its characters are in the main party from here
  perform private.log_event(p_campaign, null, 'group', p_group.name || ' rejoined the main party. It''s now ' || private.clock_text(p_clock, (select private.day_secs(c.rules) from private.campaigns c where c.id = p_campaign)));
end $$;

create or replace function private.rest_on(p_rest uuid, p_to numeric, p_stopped boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests; v_c private.campaigns; v_total numeric; v_answers jsonb; v_g private.party_groups; v_was bigint; v_m record; v_n bigint; v_secs bigint; v_end boolean; v_moved boolean := false; v_d record; v_days int; v_food jsonb := '[]'; v_day bigint;
begin
  update private.party_rests r set going = true where r.id = p_rest returning * into v_r;
  v_total := v_r.hours + v_r.extra; v_end := p_stopped or not v_r.hourly or p_to >= v_total;
  if v_r.done = 0 then
    -- those who split off and didn't decline are back for it, at the time that was set
    for v_m in select m.character_id, m.group_id, g.clock from private.rest_answers a join private.campaign_members m on m.character_id = a.character_id join private.party_groups g on g.id = m.group_id
      where a.rest_id = p_rest and a.state <> 'no' and v_r.group_id is null and m.group_id = any (v_r.groups) order by m.joined_at
    loop
      if not v_moved and v_r.clock is not null then
        select c.clock into v_was from private.campaigns c where c.id = v_r.campaign_id;
        if v_r.clock > v_was and v_r.count_time then perform private.add_step(v_r.campaign_id, null, gen_random_uuid(), 'pass', v_r.clock - v_was, v_r.clock, null, true);
        elsif v_r.clock <> v_was then perform private.add_step(v_r.campaign_id, null, gen_random_uuid(), 'set', 0, v_r.clock, null, false); end if;
      end if;
      v_moved := true;
      select c.clock into v_was from private.campaigns c where c.id = v_r.campaign_id;
      update private.campaign_members m set group_id = null where m.character_id = v_m.character_id;
      if v_was <> v_m.clock then
        update private.campaigns c set step = c.step + 1 where c.id = v_r.campaign_id returning c.step into v_n;
        insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, gap, who) values (v_r.campaign_id, v_n, gen_random_uuid(),
          case when v_was > v_m.clock and v_r.count_time then 'pass' else 'set' end, case when v_was > v_m.clock and v_r.count_time then v_was - v_m.clock else 0 end, v_was,
          v_was > v_m.clock and v_r.count_time, array[v_m.character_id]);
      end if;
    end loop;
    if v_moved then perform private.tidy_groups(v_r.campaign_id); end if;
    select coalesce(jsonb_object_agg(a.character_id, case when a.state = 'no' then '{"as": "no"}'::jsonb else jsonb_build_object('as', 'yes', 'plan', a.plan) end), '{}') into v_answers
      from private.rest_answers a where a.rest_id = p_rest and (a.state = 'no' or a.state = 'yes' and a.ready);
    update private.rest_answers a set food = null where a.rest_id = p_rest; -- eaten
  end if;
  -- downtime says what everyone chose with every stretch, as they can change it on the way, and the party's food goes day by day
  if v_r.kind = 'downtime' then
    v_days := (p_to - v_r.done) / 24; v_answers := '{}';
    for v_d in select a.character_id, a.state, a.plan, coalesce(least(f.days, v_days), 0) days from private.rest_answers a left join private.daily_food(p_rest) f on f.character_id = a.character_id
      where a.rest_id = p_rest and (a.state = 'no' or a.state = 'yes' and a.ready)
    loop
      v_answers := v_answers || jsonb_build_object(v_d.character_id, case when v_d.state = 'no' then '{"as": "no"}'::jsonb else jsonb_build_object('as', 'yes', 'plan', v_d.plan - 'daily' || jsonb_build_object('fed', v_d.days)) end);
      if v_d.state = 'yes' and v_d.days > 0 then
        v_food := v_food || (select jsonb_agg(d.value || jsonb_build_object('n', (d.value ->> 'n')::numeric * v_d.days)) from jsonb_array_elements(v_d.plan -> 'daily') d);
      end if;
    end loop;
    perform private.food_aside(v_r.campaign_id, null, (select jsonb_agg(jsonb_build_object('item', x.item, 'uid', x.uid, 'n', x.n)) from (
      select f.value ->> 'item' item, f.value ->> 'uid' uid, sum((f.value ->> 'n')::numeric) n from jsonb_array_elements(v_food) f group by 1, 2) x));
  end if;
  select * into v_c from private.campaigns c where c.id = v_r.campaign_id;
  if v_r.group_id is not null then select * into v_g from private.party_groups g where g.id = v_r.group_id; end if;
  -- a day of downtime is counted as 24 hours, however long the campaign's days are
  v_day := private.day_secs(v_c.rules);
  v_secs := case when v_r.kind = 'downtime' then round((p_to - v_r.done) / 24 * v_day) else round((p_to - v_r.done) * 3600) end;
  perform private.add_step(v_r.campaign_id, v_r.group_id, gen_random_uuid(), 'rest', v_secs, coalesce(v_g.clock, v_c.clock) + v_secs,
    jsonb_build_object('kind', v_r.kind, 'hours', v_total, 'fed', v_r.fed) || case when v_r.hourly then jsonb_build_object('part', jsonb_build_object('id', p_rest, 'from', v_r.done, 'to', p_to, 'extra', v_r.extra, 'stopped', p_stopped)) else '{}' end, false);
  update private.party_steps s set answers = v_answers where s.campaign_id = v_r.campaign_id and s.n = (select c.step from private.campaigns c where c.id = v_r.campaign_id);
  if v_end then
    delete from private.party_rests r where r.id = p_rest;
    perform private.log_event(v_r.campaign_id, null, 'time', coalesce(v_g.name || ': ', 'Party ') || private.rest_name(v_r.kind) || case when p_stopped then ' broken off after ' else ': ' end || private.span_text(round(p_to * 3600)::bigint, case when v_r.kind = 'downtime' then 86400 else v_day end)
      || case when v_c.time_id is null then '' else '. It''s now ' || private.clock_text(coalesce(v_g.clock, v_c.clock) + v_secs, v_day) end);
  else update private.party_rests r set done = p_to, going = false where r.id = p_rest; end if;
end $$;

revoke all on function private.day_secs(jsonb), private.same_time(numeric, bigint, bigint), private.day_changed(), private.span_text(bigint, bigint), private.clock_text(bigint, bigint) from public, anon, authenticated;
