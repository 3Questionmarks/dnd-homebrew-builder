-- Downtime taken together: like a rest that goes a day at a time. Each player picks whether they rest each night and
-- where their food comes from, and can change it on the way.

alter table private.party_rests drop constraint party_rests_kind_check, drop constraint party_rests_hours_check;
alter table private.party_rests add constraint party_rests_kind_check check (kind in ('short', 'long', 'full', 'downtime')),
  add constraint party_rests_hours_check check (hours between 0.1 and 87600);

-- Notes written for each day of downtime are hidden and shown with the character's notes.
create or replace function private.section_of(p_path text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_path like 'details.%' then case
      when substr(p_path, 9) in ('age', 'height', 'weight', 'hair', 'eyes', 'skin', 'gender', 'alignment', 'faith', 'lifestyle') then 'about'
      when substr(p_path, 9) in ('personality', 'ideals', 'bonds', 'flaws', 'organizations', 'allies', 'enemies', 'backstory', 'other') then substr(p_path, 9)
    end
    when p_path in ('notes', 'journal', 'quests', 'possessions') then p_path
    when p_path = 'questTags' then 'quests'
    when p_path = 'downtimes' then 'notes'
    when p_path = 'currency' then 'coins'
    when p_path in ('portrait', 'name', 'level', 'classId', 'subclassId', 'speciesId', 'backgroundId', 'baseScores', 'choices',
      'inventory', 'hp', 'resourcesUsed', 'turnUsed', 'moveKind', 'econCollapsed', 'promptsOff', 'economyBase', 'effectRounds',
      'vendorAttitude', 'skillAbility', 'profOverride', 'defenses', 'toolAbility', 'toolSkills', 'customSkills', 'customProfs',
      'conditions', 'exhaustion', 'activeEffects', 'effectsOff', 'deathSaves', 'inspiration', 'statAdjust', 'customFeatures',
      'settings', 'abilityAdjust', 'startingApplied', 'magicPicks', 'cart', 'cartAdjust', 'levelWealth', 'ownDisplay', 'ownRules',
      'turnBased', 'hitDiceUsed', 'shortRestsTaken', 'longRestsTaken', 'clock', 'lastRestEnd', 'daysNoRest', 'daysNoFood',
      'daysStarving', 'foodBank', 'foodSinceRest', 'defaultAttack', 'downtime', 'pendingSaves', 'restProgress', 'restOrder',
      'inspirationDie', 'attackOverrides', 'resourceMax', 'twoHanded',
      'effectFrom', 'concentratingOn', 'partyTime') then 'sheet'
  end
$$;

create or replace function private.rest_name(p_kind text) returns text
language sql immutable set search_path = '' as $$ select case p_kind when 'short' then 'Short Rest' when 'long' then 'Long Rest' when 'full' then 'Full Rest' else 'downtime' end $$;

-- ---------- food ----------

-- For p_user = null, whoever may have it was settled before.
create or replace function private.food_aside(p_campaign uuid, p_user uuid, p_food jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_i private.party_items; v_e jsonb; v_at int; v_n numeric; v_have numeric; v_out jsonb := '[]';
begin
  if p_food is null or p_food = '[]' then return null; end if;
  if jsonb_typeof(p_food) is distinct from 'array' or p_user is not null and jsonb_array_length(p_food) > 50 then raise exception 'bad_data'; end if;
  for v in select value from jsonb_array_elements(p_food) loop
    select * into v_i from private.party_items i where i.id = (v ->> 'item')::uuid and i.campaign_id = p_campaign;
    if not found then raise exception 'food_gone'; end if;
    if p_user is not null then
      if not coalesce(private.is_mine(v_i.carrier) or private.in_my_group(v_i.carrier), false) then perform private.need(p_campaign, p_user, 'food'); end if;
      perform private.place(p_campaign, jsonb_build_object('base', v_i.base));
    end if;
    select e.value, e.ordinality - 1 into v_e, v_at from jsonb_array_elements(v_i.items) with ordinality e where e.value ->> 'uid' = v ->> 'uid' limit 1;
    v_n := (v ->> 'n')::numeric; v_have := (v_e ->> 'qty')::numeric;
    if v_n is null or v_n <= 0 or v_n <> trunc(v_n) then raise exception 'bad_data'; end if;
    if v_have is null or v_have < v_n then raise exception 'food_gone'; end if;
    if v_have > v_n then update private.party_items i set items = jsonb_set(i.items, array[v_at::text, 'qty'], to_jsonb(v_have - v_n)) where i.id = v_i.id;
    elsif jsonb_array_length(v_i.items) = 1 then delete from private.party_items i where i.id = v_i.id;
    elsif v_at = 0 then raise exception 'bad_data'; -- something that holds other things isn't food
    else update private.party_items i set items = i.items - v_at where i.id = v_i.id; end if;
    v_out := v_out || jsonb_build_object('item', v_i.id, 'carrier', v_i.carrier, 'base', v_i.base, 'by', v_i.added_by, 'entry', v_e || jsonb_build_object('qty', v_n));
  end loop;
  return v_out;
end $$;

-- How many more days the party's food lasts for each who eats it in downtime. What several of them eat from is shared evenly.
create function private.daily_food(p_rest uuid) returns table (character_id uuid, days int)
language sql stable security definer set search_path = '' as $$
  with wants as (select a.character_id, a.campaign_id, d.value ->> 'item' item, d.value ->> 'uid' uid, (d.value ->> 'n')::numeric n
      from private.rest_answers a cross join jsonb_array_elements(a.plan -> 'daily') d where a.rest_id = p_rest and a.state = 'yes' and a.ready),
    has as (select w.item, w.uid, floor(coalesce((select (e.value ->> 'qty')::numeric from private.party_items i left join private.campaign_bases b on b.id = i.base cross join jsonb_array_elements(i.items) e
      where i.id = w.item::uuid and i.campaign_id = w.campaign_id and coalesce(b.reachable, true) and e.value ->> 'uid' = w.uid limit 1), 0) / sum(w.n)) days from wants w group by w.item, w.uid, w.campaign_id)
  select w.character_id, least(min(h.days), 100000)::int from wants w join has h on h.item = w.item and h.uid = w.uid group by w.character_id
$$;
-- The day of the downtime each player's food or money runs out, for those it does before the end.
create function private.downtime_lasts(p_rest uuid) returns table (character_id uuid, days int)
language sql stable security definer set search_path = '' as $$
  select x.character_id, x.days from (
    select a.character_id, r.hours / 24 total, case when a.plan ? 'daily' then (r.done / 24)::int + f.days when a.plan ->> 'lasts' ~ '^[0-9]{1,5}$' then (a.plan ->> 'lasts')::int end days
    from private.party_rests r join private.rest_answers a on a.rest_id = r.id left join private.daily_food(p_rest) f on f.character_id = a.character_id
    where r.id = p_rest and r.kind = 'downtime' and a.state = 'yes' and a.ready) x where x.days < x.total
$$;

-- ---------- going through it ----------

create or replace function private.rest_on(p_rest uuid, p_to numeric, p_stopped boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests; v_c private.campaigns; v_total numeric; v_answers jsonb; v_g private.party_groups; v_was bigint; v_m record; v_n bigint; v_secs bigint; v_end boolean; v_moved boolean := false; v_d record; v_days int; v_food jsonb := '[]';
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
  v_secs := round((p_to - v_r.done) * 3600);
  perform private.add_step(v_r.campaign_id, v_r.group_id, gen_random_uuid(), 'rest', v_secs, coalesce(v_g.clock, v_c.clock) + v_secs,
    jsonb_build_object('kind', v_r.kind, 'hours', v_total, 'fed', v_r.fed) || case when v_r.hourly then jsonb_build_object('part', jsonb_build_object('id', p_rest, 'from', v_r.done, 'to', p_to, 'extra', v_r.extra, 'stopped', p_stopped)) else '{}' end, false);
  update private.party_steps s set answers = v_answers where s.campaign_id = v_r.campaign_id and s.n = (select c.step from private.campaigns c where c.id = v_r.campaign_id);
  if v_end then
    delete from private.party_rests r where r.id = p_rest;
    perform private.log_event(v_r.campaign_id, null, 'time', coalesce(v_g.name || ': ', 'Party ') || private.rest_name(v_r.kind) || case when p_stopped then ' broken off after ' else ': ' end || private.span_text(round(p_to * 3600)::bigint)
      || case when v_c.time_id is null then '' else '. It''s now ' || private.clock_text(coalesce(v_g.clock, v_c.clock) + v_secs) end);
  else update private.party_rests r set done = p_to, going = false where r.id = p_rest; end if;
end $$;

create or replace function public.start_rest(p_campaign uuid, p_id uuid, p_group uuid, p_kind text, p_hours numeric, p_hourly boolean, p_fed boolean, p_groups jsonb default '[]', p_from bigint default null, p_clock bigint default null, p_count boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_dm boolean := private.is_dm(p_campaign, v_me); v_c private.campaigns; v_groups uuid[]; v_others int;
begin
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if p_id is null or p_kind is null or p_kind not in ('short', 'long', 'full', 'downtime') or p_hours is null
    or (case when p_kind = 'downtime' then p_hours not between 24 and 87600 or p_hours % 24 <> 0 else p_hours not between 0.1 and 1000 end) then raise exception 'bad_data'; end if;
  if exists (select 1 from private.party_rests r where r.id = p_id) then return; end if;
  if p_group is not null then perform private.my_group(p_campaign, p_group);
  else
    if not v_dm and not exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = v_me and m.group_id is null) then raise exception 'not_with_party'; end if;
    -- with nobody else there, there's nobody to ask
    if exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id <> v_me and m.group_id is null) then perform private.need(p_campaign, v_me, case when p_kind = 'downtime' then 'downtime_start' else 'rest_start' end); end if;
  end if;
  if exists (select 1 from private.party_rests r where r.campaign_id = p_campaign and r.group_id is not distinct from p_group) then raise exception 'resting'; end if;
  if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) > 20 then raise exception 'bad_data'; end if;
  select coalesce(array_agg(g.id), '{}') into v_groups from private.party_groups g where g.campaign_id = p_campaign and p_groups ? g.id::text;
  if cardinality(v_groups) > 0 then
    if p_group is not null or p_kind = 'short' or p_clock is null or p_clock not between 0 and 100000000000 or p_clock - v_c.clock > 316224000
      or exists (select 1 from private.party_groups g where g.id = any (v_groups) and p_clock - g.clock > 316224000) then raise exception 'bad_data'; end if;
    perform private.need(p_campaign, v_me, case when p_kind = 'downtime' then 'downtime_start' else 'rest_start' end);
    if p_from is null or p_from < greatest(v_c.time_at, (select max(g.time_at) from private.party_groups g where g.id = any (v_groups))) then raise exception 'time_moved'; end if;
    if exists (select 1 from private.party_rests r where r.group_id = any (v_groups)) then raise exception 'resting'; end if;
  end if;
  insert into private.party_rests (id, campaign_id, group_id, kind, hours, hourly, fed, starter, by_name, until, groups, clock, count_time) values (p_id, p_campaign, p_group, p_kind, p_hours,
    p_kind = 'downtime' or coalesce(p_hourly, false) and p_kind <> 'short', coalesce(p_fed, false), v_me, private.name_of(v_me), now() + make_interval(secs => coalesce((v_c.settings ->> 'restWait')::int, 60)),
    v_groups, case when cardinality(v_groups) > 0 then p_clock end, coalesce(p_count, true));
  insert into private.rest_answers (rest_id, campaign_id, character_id, state) select p_id, p_campaign, m.character_id, case when m.user_id = v_me then 'yes' else 'asked' end
    from private.campaign_members m where m.campaign_id = p_campaign and (m.group_id is not distinct from p_group or m.group_id = any (v_groups));
  get diagnostics v_others = row_count;
  if v_others = 0 then raise exception 'not_found'; end if;
  if exists (select 1 from private.rest_answers a where a.rest_id = p_id and a.state = 'asked') then perform private.log_event(p_campaign, null, 'time', case when p_kind = 'downtime' then 'Asked for downtime: ' || private.span_text((p_hours * 3600)::bigint) else 'Asked for a ' || private.rest_name(p_kind) end); end if;
end $$;

create or replace function public.answer_rest(p_rest uuid, p_character uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest); v_a private.rest_answers;
begin
  if v_r.id is null then return; end if;
  if not private.is_mine(p_character) then raise exception 'not_found'; end if;
  select * into v_a from private.rest_answers a where a.rest_id = p_rest and a.character_id = p_character;
  if not found then raise exception 'not_found'; end if;
  -- downtime can be joined, left and changed on the way, by those who are there
  if v_r.done > 0 and (v_r.kind <> 'downtime' or not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.group_id is not distinct from v_r.group_id)) then raise exception 'rest_going'; end if;
  if v_a.state = (case when p_yes then 'yes' else 'no' end) then return; end if;
  update private.rest_answers a set state = case when p_yes then 'yes' else 'no' end, ready = false, plan = null, food = null where a.rest_id = p_rest and a.character_id = p_character;
  perform private.food_back(v_r.campaign_id, v_a.food);
  if v_r.done = 0 and not exists (select 1 from private.rest_answers a where a.rest_id = p_rest and a.state <> 'no') then
    delete from private.party_rests r where r.id = p_rest;
    perform private.log_event(v_r.campaign_id, null, 'time', 'Nobody took the ' || private.rest_name(v_r.kind));
  elsif not p_yes and not v_r.hourly and private.rest_ready(p_rest) then perform private.rest_on(p_rest, v_r.hours, false); end if;
end $$;

create or replace function public.ready_rest(p_rest uuid, p_character uuid, p_ready boolean, p_plan jsonb default null, p_food jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest); v_a private.rest_answers;
begin
  if v_r.id is null then raise exception 'rest_over'; end if;
  if not private.is_mine(p_character) then raise exception 'not_found'; end if;
  select * into v_a from private.rest_answers a where a.rest_id = p_rest and a.character_id = p_character;
  if not found then raise exception 'not_found'; end if;
  -- downtime can be joined, left and changed on the way, by those who are there
  if v_r.done > 0 and (v_r.kind <> 'downtime' or not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.group_id is not distinct from v_r.group_id)) then raise exception 'rest_going'; end if;
  if p_ready and (jsonb_typeof(p_plan) is distinct from 'object' or octet_length(p_plan::text) > 60000) then raise exception 'bad_data'; end if;
  -- in downtime the party's food is a day's worth, taken as the days go by. Here it's only checked that they may have it
  if v_r.kind = 'downtime' and p_ready then
    perform private.food_back(v_r.campaign_id, private.food_aside(v_r.campaign_id, private.me(), p_food));
    update private.rest_answers a set state = 'yes', ready = true, plan = p_plan - 'daily' || case when jsonb_array_length(p_food) > 0 then jsonb_build_object('daily', p_food) else '{}' end where a.rest_id = p_rest and a.character_id = p_character;
    return;
  end if;
  perform private.food_back(v_r.campaign_id, v_a.food);
  update private.rest_answers a set state = 'yes', ready = coalesce(p_ready, false), plan = case when p_ready then p_plan else a.plan end,
    food = case when p_ready then private.food_aside(v_r.campaign_id, private.me(), p_food) end where a.rest_id = p_rest and a.character_id = p_character;
  if p_ready and not v_r.hourly and private.rest_ready(p_rest) then perform private.rest_on(p_rest, v_r.hours, false); end if;
end $$;

create or replace function public.go_on_rest(p_rest uuid, p_from numeric, p_hours numeric default null, p_auto boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest); v_total numeric; v_to numeric; v_stop numeric;
begin
  if v_r.id is null then return; end if;
  if p_auto then if v_r.hourly or not private.rest_ready(p_rest) then return; end if;
  elsif not private.runs_rest(v_r) then raise exception 'no_permission'; end if;
  if p_from is distinct from v_r.done then return; end if;
  if v_r.done = 0 and not exists (select 1 from private.rest_answers a where a.rest_id = p_rest and a.state = 'yes') then raise exception 'nobody_rests'; end if;
  if p_hours is not null and (p_hours <= 0 or p_hours <> trunc(p_hours) or (v_r.kind = 'downtime' and p_hours % 24 <> 0)) then raise exception 'bad_data'; end if;
  v_total := v_r.hours + v_r.extra;
  v_to := case when v_r.hourly then least(v_total, v_r.done + coalesce(p_hours, v_total)) else v_total end;
  -- downtime waits on the day someone's food or money runs out. Going on from there, they go without
  if v_r.kind = 'downtime' then
    select min(l.days) * 24 into v_stop from private.downtime_lasts(p_rest) l where l.days * 24 > v_r.done;
    v_to := least(v_to, v_stop);
  end if;
  perform private.rest_on(p_rest, v_to, false);
end $$;

create or replace function public.extend_rest(p_rest uuid, p_extra int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest);
begin
  if v_r.id is null then return; end if;
  if not private.runs_rest(v_r) then raise exception 'no_permission'; end if;
  if v_r.done = 0 or v_r.kind = 'downtime' or p_extra is null or p_extra not between 1 and 200 then raise exception 'bad_data'; end if;
  update private.party_rests r set extra = p_extra where r.id = p_rest and r.extra = p_extra - 1;
end $$;

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests, 'settings', c.settings,
    'invite', case when c.dm = private.me() then c.invite end,
    'waiting', case when c.dm = private.me() then (select count(*) from private.campaign_homebrew h where h.campaign_id = c.id and h.status = 'waiting') end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('character', m.character_id, 'player', private.name_of(m.user_id), 'mine', m.user_id = private.me(),
        'card', m.card, 'version', ch.version, 'visibility', case when m.user_id = private.me() then m.visibility end,
        'gift_from', case when m.user_id = private.me() then m.gift_from end,
        'name', left(ch.data ->> 'name', 60), 'folder', m.user_id,
        -- null = hidden from this player
        'coins', case when m.user_id = private.me() or private.shows(m.visibility, 'currency', case when c.dm = private.me() then 'dm' else 'all' end)
          then case when jsonb_typeof(ch.data -> 'currency') = 'object' then ch.data -> 'currency' else '{}' end end,
        'portrait', (select jsonb_build_object('img', p.key, 'file', p.value) from jsonb_each_text(ch.pictures) p where p.key = ch.data #>> '{portrait,img}'),
        'time', case when m.user_id = private.me() then private.time_key(coalesce(c.time_id, c.id), m.joined_at) end, 'step', private.time_step(ch.data, private.time_key(coalesce(c.time_id, c.id), m.joined_at)),
        'group', m.group_id, 'behind', c.time_id is not null and (private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)) is null or exists (
          select 1 from private.party_steps s where s.campaign_id = c.id and s.n > private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)) and (s.who is null or m.character_id = any (s.who))))) order by m.joined_at), '[]')
      from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'character', e.character_id, 'who', e.actor_name, 'mine', e.actor = private.me(), 'about_me', e.subject = private.me(),
        'name', e.character_name, 'kind', e.kind, 'text', e.text, 'data', e.data, 'private', e.private, 'at', e.at) order by e.id desc), '[]')
      from (select * from private.campaign_events x where x.campaign_id = c.id and x.id > coalesce((p_since ->> c.id::text)::bigint, 0)
        and (not x.private or c.dm = private.me() or x.subject = private.me() or x.actor = private.me())
        order by x.id desc limit 200) e),
    -- what waits for this player's characters, and what they have on others
    'casts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'group', x.group_id, 'to', x.target, 'from', x.caster, 'by', x.caster_name, 'what', x.what,
        'concentration', x.concentration, 'status', x.status, 'step', x.step, 'mine', x.caster_user = private.me()) order by x.created_at, x.id), '[]')
      from private.casts x join private.campaign_members t on t.character_id = x.target
      where x.campaign_id = c.id and ((x.status = 'waiting' and t.user_id = private.me())
        or (x.caster_user = private.me() and (x.status = 'waiting' or (x.status = 'applied' and private.lasts(x.what)))))),
    -- casts a character still has on it that have ended, been undone or no longer exist
    'over', (select coalesce(jsonb_object_agg(o.id, o.ids), '{}') from (
      select ch.id, jsonb_agg(f.id) ids from private.campaign_members m join private.characters ch on ch.id = m.character_id, private.cast_ids(ch.data) f (id)
      where m.campaign_id = c.id and m.user_id = private.me() and not exists (select 1 from private.casts x where x.id::text = f.id and x.target = ch.id and x.status = 'applied')
      group by ch.id) o),
    -- gifts waiting for an answer: to this player's characters, and from them
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'from', g.giver, 'to', g.target, 'items', g.items, 'coins', g.coins, 'name', g.name, 'carry', g.carry, 'party', g.party) order by g.created_at, g.id), '[]')
      from private.gifts g where g.campaign_id = c.id
        and exists (select 1 from private.campaign_members m where m.character_id in (g.giver, g.target) and m.user_id = private.me())),
    -- party time, and what this player's characters haven't been through yet
    'time', case when c.time_id is not null then jsonb_build_object('id', c.time_id, 'step', c.step, 'clock', c.clock, 'start', c.start_date,
      -- those who have split off, and who's been asked to go with them
      'groups', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'clock', g.clock, 'asking', g.asking) order by g.created_at, g.id), '[]') from private.party_groups g where g.campaign_id = c.id),
      'asks', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'group', a.group_id, 'to', a.target, 'by', a.by) order by a.created_at, a.id), '[]') from private.group_asks a where a.campaign_id = c.id),
      'steps', private.steps_left(c.id)) end,
    -- with party time off, rests taken together reach each character the same way, but each keeps its own clock
    'own', case when c.time_id is null then jsonb_build_object('id', c.id, 'step', c.step, 'clock', c.clock, 'start', c.start_date, 'steps', private.steps_left(c.id)) end,
    -- rests being taken together. What someone picked is only sent to them
    'rests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'group', r.group_id, 'kind', r.kind, 'hours', r.hours, 'hourly', r.hourly, 'fed', r.fed, 'done', r.done, 'extra', r.extra,
        'by', r.by_name, 'mine', r.starter = private.me(), 'groups', r.groups, 'left', greatest(0, ceil(extract(epoch from r.until - now()))),
        'answers', (select coalesce(jsonb_agg(jsonb_build_object('character', a.character_id, 'state', a.state, 'ready', a.ready)
            || case when r.kind = 'downtime' then jsonb_build_object('lasts', (select l.days from private.downtime_lasts(r.id) l where l.character_id = a.character_id)) else '{}' end || case when m.user_id = private.me() then jsonb_build_object('plan', a.plan) else '{}' end order by m.joined_at), '[]')
          from private.rest_answers a join private.campaign_members m on m.character_id = a.character_id where a.rest_id = r.id)) order by r.created_at), '[]') from private.party_rests r where r.campaign_id = c.id)
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname in ('daily_food', 'downtime_lasts')
  loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
end $$;
