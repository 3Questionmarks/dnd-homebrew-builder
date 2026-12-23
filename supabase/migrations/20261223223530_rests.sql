-- Resting together. Someone asks for a rest, the others accept or decline, those who rest pick what they get back, and
-- then it's taken: a step of party time that says what each of them chose, so it happens to their sheet once, whenever
-- it's next open. Longer rests can go hour by hour.

alter table private.campaigns add column settings jsonb not null default '{}'; -- how the campaign runs: {"restWait": seconds}
alter table private.party_steps add column answers jsonb;                     -- for a rest: {character: {as: yes|no, plan}}. Anyone not in it was away, and chooses later

create table private.party_rests (
  id uuid primary key,                           -- made up by the app, so sending it again after a lost reply does nothing
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  group_id uuid references private.party_groups (id) on delete cascade, -- null = the main party
  kind text not null check (kind in ('short', 'long', 'full')),
  hours numeric not null check (hours between 0.1 and 1000),
  hourly boolean not null default false,
  fed boolean not null default false,            -- food is provided
  starter uuid not null references auth.users (id) on delete cascade,
  by_name text not null,
  until timestamptz not null,                    -- anyone who hasn't answered by then counts as away
  groups uuid[] not null default '{}',           -- split groups asked to come back for it
  clock bigint,                                  -- what time it is for everyone once they have
  count_time boolean not null default true,
  done numeric not null default 0,               -- hours rested so far
  extra int not null default 0,                  -- hours added by interruptions
  going boolean not null default false,          -- only while its own step is being taken
  created_at timestamptz not null default clock_timestamp()
);
create unique index party_rests_one on private.party_rests (campaign_id, coalesce(group_id, campaign_id));
create index party_rests_group on private.party_rests (group_id);
create index party_rests_starter on private.party_rests (starter);
alter table private.party_rests enable row level security;
create trigger nudge after insert or update or delete on private.party_rests for each row execute function private.nudge();

create table private.rest_answers (
  rest_id uuid not null references private.party_rests (id) on delete cascade,
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  character_id uuid not null references private.campaign_members (character_id) on delete cascade,
  state text not null default 'asked' check (state in ('asked', 'yes', 'no')),
  ready boolean not null default false,
  plan jsonb,                                    -- what they picked, for their own app
  food jsonb,                                    -- food of the party's set aside for them: [{item, carrier, base, by, entry}]
  primary key (rest_id, character_id)
);
create index rest_answers_character on private.rest_answers (character_id);
create index rest_answers_campaign on private.rest_answers (campaign_id);
alter table private.rest_answers enable row level security;
create trigger nudge after insert or update or delete on private.rest_answers for each row execute function private.nudge();

-- ---------- the party's food ----------

-- Put food that was set aside back where it was, or with nobody if that's gone.
create function private.food_back(p_campaign uuid, p_food jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_e jsonb; v_i private.party_items; v_at int;
begin
  if p_food is null or not exists (select 1 from private.campaigns c where c.id = p_campaign) then return; end if;
  for v in select value from jsonb_array_elements(p_food) loop
    v_e := v -> 'entry';
    select * into v_i from private.party_items i where i.id = (v ->> 'item')::uuid and i.campaign_id = p_campaign;
    if found then
      select e.ordinality - 1 into v_at from jsonb_array_elements(v_i.items) with ordinality e where e.value ->> 'uid' = v_e ->> 'uid' limit 1;
      update private.party_items i set items = case when v_at is null then i.items || jsonb_build_array(v_e)
        else jsonb_set(i.items, array[v_at::text, 'qty'], to_jsonb((i.items #>> array[v_at::text, 'qty'])::numeric + (v_e ->> 'qty')::numeric)) end where i.id = v_i.id;
    else
      insert into private.party_items (id, campaign_id, items, carrier, base, added_by) values ((v ->> 'item')::uuid, p_campaign, jsonb_build_array(v_e - 'in'),
        (select m.character_id from private.campaign_members m where m.character_id = (v ->> 'carrier')::uuid and m.campaign_id = p_campaign),
        (select b.id from private.campaign_bases b where b.id = (v ->> 'base')::uuid), v ->> 'by');
    end if;
  end loop;
end $$;
-- Called off, declined, or gone from the campaign: nothing is eaten.
create function private.answer_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.food_back(old.campaign_id, old.food);
  return null;
end $$;
create trigger answer_gone after delete on private.rest_answers for each row when (old.food is not null) execute function private.answer_gone();

-- Set some of the party's food aside: p_food is [{item, uid, n}].
create function private.food_aside(p_campaign uuid, p_user uuid, p_food jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_i private.party_items; v_e jsonb; v_at int; v_n numeric; v_have numeric; v_out jsonb := '[]';
begin
  if p_food is null or p_food = '[]' then return null; end if;
  if jsonb_typeof(p_food) is distinct from 'array' or jsonb_array_length(p_food) > 50 then raise exception 'bad_data'; end if;
  for v in select value from jsonb_array_elements(p_food) loop
    select * into v_i from private.party_items i where i.id = (v ->> 'item')::uuid and i.campaign_id = p_campaign;
    if not found then raise exception 'food_gone'; end if;
    if not coalesce(private.is_mine(v_i.carrier) or private.in_my_group(v_i.carrier), false) then perform private.need(p_campaign, p_user, 'food'); end if;
    perform private.place(p_campaign, jsonb_build_object('base', v_i.base));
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

-- ---------- time ----------

create or replace function private.add_step(p_campaign uuid, p_group uuid, p_id uuid, p_kind text, p_seconds bigint, p_clock bigint, p_rest jsonb, p_gap boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n bigint; v_was bigint; v_time uuid; v_q record;
begin
  -- while a rest is being taken, only the rest moves the clock
  if exists (select 1 from private.party_rests r where r.campaign_id = p_campaign and r.group_id is not distinct from p_group and not r.going) then raise exception 'resting'; end if;
  update private.campaigns c set step = c.step + 1 where c.id = p_campaign returning c.step, c.clock, coalesce(c.time_id, c.id) into v_n, v_was, v_time;
  insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, rest, gap, who) values (p_campaign, v_n, p_id, p_kind, p_seconds, p_clock, p_rest, p_gap,
    (select coalesce(array_agg(m.character_id), '{}') from private.campaign_members m where m.campaign_id = p_campaign and m.group_id is not distinct from p_group));
  if p_group is null then update private.campaigns c set clock = p_clock, time_at = v_n where c.id = p_campaign;
  else update private.party_groups g set clock = p_clock, time_at = v_n where g.id = p_group; end if;
  -- steps everyone has been through aren't needed, but an older copy of a character can be brought back, so some stay
  delete from private.party_steps s where s.campaign_id = p_campaign and (s.n <= v_n - 5001 or (s.n <= v_n - 201 and not exists (
    select 1 from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign and (s.who is null or m.character_id = any (s.who))
      and s.n > coalesce(private.time_step(ch.data, private.time_key(v_time, m.joined_at)), v_n))));
  if p_group is null and p_kind <> 'set' and exists (select 1 from private.campaigns c where c.id = p_campaign and c.time_id is not null) then
    for v_q in select q.id, q.data from private.party_quests q where q.campaign_id = p_campaign and q.data ->> 'status' = 'active' and jsonb_typeof(q.data -> 'deadline') = 'number'
      and (q.data ->> 'deadline')::numeric > v_was and (q.data ->> 'deadline')::numeric <= p_clock order by q.created_at
    loop perform private.log_event(p_campaign, null, 'quest', 'Deadline passed: ' || private.quest_name(v_q.data), false, jsonb_build_object('quest', v_q.id)); end loop;
  end if;
end $$;

-- Someone who goes to another group isn't part of a rest there any more, and a rest nobody is asked to is over.
create function private.group_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.rest_answers a using private.party_rests r where a.character_id = new.character_id and r.id = a.rest_id and not r.going
    and r.group_id is distinct from new.group_id and not coalesce(new.group_id = any (r.groups), false);
  delete from private.party_rests r where r.campaign_id = new.campaign_id and not r.going and not exists (select 1 from private.rest_answers a where a.rest_id = r.id);
  return null;
end $$;
create trigger group_moved after update of group_id on private.campaign_members for each row when (old.group_id is distinct from new.group_id) execute function private.group_moved();
create function private.rest_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.party_rests r where r.campaign_id = old.campaign_id and not exists (select 1 from private.rest_answers a where a.rest_id = r.id);
  return null;
end $$;
create trigger rest_left after delete on private.campaign_members for each row execute function private.rest_left();
-- Switching party time on or off calls rests off.
create function private.time_switched() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.party_rests r where r.campaign_id = new.id;
  return null;
end $$;
create trigger time_switched after update of time_id on private.campaigns for each row when (old.time_id is distinct from new.time_id) execute function private.time_switched();

-- ---------- a rest ----------

create function private.rest_name(p_kind text) returns text
language sql immutable set search_path = '' as $$ select case p_kind when 'short' then 'Short Rest' when 'long' then 'Long Rest' else 'Full Rest' end $$;

-- A rest this player has a character in, held so that nobody else changes it meanwhile. Null when it's over.
create function private.my_rest(p_rest uuid) returns private.party_rests
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests; v_me uuid;
begin
  select * into v_r from private.party_rests r where r.id = p_rest;
  if not found then return null; end if;
  v_me := private.hold_party(v_r.campaign_id);
  select * into v_r from private.party_rests r where r.id = p_rest;
  if not found then return null; end if;
  if v_r.starter <> v_me and not private.is_dm(v_r.campaign_id, v_me)
    and not exists (select 1 from private.rest_answers a join private.campaign_members m on m.character_id = a.character_id where a.rest_id = p_rest and m.user_id = v_me) then raise exception 'not_found'; end if;
  return v_r;
end $$;
create function private.runs_rest(p_r private.party_rests) returns boolean
language sql stable security definer set search_path = '' as $$ select p_r.starter = auth.uid() or private.is_dm(p_r.campaign_id, auth.uid()) $$;
-- Everyone who accepted is ready, and nobody still has time to answer.
create function private.rest_ready(p_rest uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_or(a.state = 'yes'), false) and not coalesce(bool_or(a.state = 'yes' and not a.ready or a.state = 'asked' and r.until > now()), true)
  from private.rest_answers a join private.party_rests r on r.id = a.rest_id where r.id = p_rest
$$;

-- Take a rest up to so many hours, or break it off there.
create function private.rest_on(p_rest uuid, p_to numeric, p_stopped boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests; v_c private.campaigns; v_total numeric; v_answers jsonb; v_g private.party_groups; v_was bigint; v_m record; v_n bigint; v_secs bigint; v_end boolean; v_moved boolean := false;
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

-- Ask the others to rest: everyone in a group (null = the main party), and for longer rests the split groups in
-- p_groups too, with the time it is for everyone once they're back.
create function public.start_rest(p_campaign uuid, p_id uuid, p_group uuid, p_kind text, p_hours numeric, p_hourly boolean, p_fed boolean, p_groups jsonb default '[]', p_from bigint default null, p_clock bigint default null, p_count boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_dm boolean := private.is_dm(p_campaign, v_me); v_c private.campaigns; v_groups uuid[]; v_others int;
begin
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if p_id is null or p_kind is null or p_kind not in ('short', 'long', 'full') or p_hours is null or p_hours not between 0.1 and 1000 then raise exception 'bad_data'; end if;
  if exists (select 1 from private.party_rests r where r.id = p_id) then return; end if;
  if p_group is not null then perform private.my_group(p_campaign, p_group);
  else
    if not v_dm and not exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = v_me and m.group_id is null) then raise exception 'not_with_party'; end if;
    -- with nobody else there, there's nobody to ask
    if exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id <> v_me and m.group_id is null) then perform private.need(p_campaign, v_me, 'rest_start'); end if;
  end if;
  if exists (select 1 from private.party_rests r where r.campaign_id = p_campaign and r.group_id is not distinct from p_group) then raise exception 'resting'; end if;
  if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) > 20 then raise exception 'bad_data'; end if;
  select coalesce(array_agg(g.id), '{}') into v_groups from private.party_groups g where g.campaign_id = p_campaign and p_groups ? g.id::text;
  if cardinality(v_groups) > 0 then
    if p_group is not null or p_kind = 'short' or p_clock is null or p_clock not between 0 and 100000000000 or p_clock - v_c.clock > 316224000
      or exists (select 1 from private.party_groups g where g.id = any (v_groups) and p_clock - g.clock > 316224000) then raise exception 'bad_data'; end if;
    perform private.need(p_campaign, v_me, 'rest_start');
    if p_from is null or p_from < greatest(v_c.time_at, (select max(g.time_at) from private.party_groups g where g.id = any (v_groups))) then raise exception 'time_moved'; end if;
    if exists (select 1 from private.party_rests r where r.group_id = any (v_groups)) then raise exception 'resting'; end if;
  end if;
  insert into private.party_rests (id, campaign_id, group_id, kind, hours, hourly, fed, starter, by_name, until, groups, clock, count_time) values (p_id, p_campaign, p_group, p_kind, p_hours,
    coalesce(p_hourly, false) and p_kind <> 'short', coalesce(p_fed, false), v_me, private.name_of(v_me), now() + make_interval(secs => coalesce((v_c.settings ->> 'restWait')::int, 60)),
    v_groups, case when cardinality(v_groups) > 0 then p_clock end, coalesce(p_count, true));
  insert into private.rest_answers (rest_id, campaign_id, character_id, state) select p_id, p_campaign, m.character_id, case when m.user_id = v_me then 'yes' else 'asked' end
    from private.campaign_members m where m.campaign_id = p_campaign and (m.group_id is not distinct from p_group or m.group_id = any (v_groups));
  get diagnostics v_others = row_count;
  if v_others = 0 then raise exception 'not_found'; end if;
  if exists (select 1 from private.rest_answers a where a.rest_id = p_id and a.state = 'asked') then perform private.log_event(p_campaign, null, 'time', 'Asked for a ' || private.rest_name(p_kind)); end if;
end $$;

create function public.answer_rest(p_rest uuid, p_character uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest); v_a private.rest_answers;
begin
  if v_r.id is null then return; end if;
  if not private.is_mine(p_character) then raise exception 'not_found'; end if;
  select * into v_a from private.rest_answers a where a.rest_id = p_rest and a.character_id = p_character;
  if not found then raise exception 'not_found'; end if;
  if v_r.done > 0 then raise exception 'rest_going'; end if;
  if v_a.state = (case when p_yes then 'yes' else 'no' end) then return; end if;
  update private.rest_answers a set state = case when p_yes then 'yes' else 'no' end, ready = false, plan = null, food = null where a.rest_id = p_rest and a.character_id = p_character;
  perform private.food_back(v_r.campaign_id, v_a.food);
  if not exists (select 1 from private.rest_answers a where a.rest_id = p_rest and a.state <> 'no') then
    delete from private.party_rests r where r.id = p_rest;
    perform private.log_event(v_r.campaign_id, null, 'time', 'Nobody took the ' || private.rest_name(v_r.kind));
  elsif not p_yes and not v_r.hourly and private.rest_ready(p_rest) then perform private.rest_on(p_rest, v_r.hours, false); end if;
end $$;

-- What a character gets out of it, and the party's food it eats, set aside until then. When the last one is ready, the
-- rest is taken, unless it goes hour by hour. p_ready false: they want to change something.
create function public.ready_rest(p_rest uuid, p_character uuid, p_ready boolean, p_plan jsonb default null, p_food jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest); v_a private.rest_answers;
begin
  if v_r.id is null then raise exception 'rest_over'; end if;
  if not private.is_mine(p_character) then raise exception 'not_found'; end if;
  select * into v_a from private.rest_answers a where a.rest_id = p_rest and a.character_id = p_character;
  if not found then raise exception 'not_found'; end if;
  if v_r.done > 0 then raise exception 'rest_going'; end if;
  if p_ready and (jsonb_typeof(p_plan) is distinct from 'object' or octet_length(p_plan::text) > 60000) then raise exception 'bad_data'; end if;
  perform private.food_back(v_r.campaign_id, v_a.food);
  update private.rest_answers a set state = 'yes', ready = coalesce(p_ready, false), plan = case when p_ready then p_plan else a.plan end,
    food = case when p_ready then private.food_aside(v_r.campaign_id, private.me(), p_food) end where a.rest_id = p_rest and a.character_id = p_character;
  if p_ready and not v_r.hourly and private.rest_ready(p_rest) then perform private.rest_on(p_rest, v_r.hours, false); end if;
end $$;

-- Go on with the rest by so many hours (null = to its end). For whoever started it and the DM, whoever is ready;
-- p_auto: once everyone is, for anyone in it. p_from is how far it was, so pressing twice counts once.
create function public.go_on_rest(p_rest uuid, p_from numeric, p_hours numeric default null, p_auto boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest); v_total numeric;
begin
  if v_r.id is null then return; end if;
  if p_auto then if v_r.hourly or not private.rest_ready(p_rest) then return; end if;
  elsif not private.runs_rest(v_r) then raise exception 'no_permission'; end if;
  if p_from is distinct from v_r.done then return; end if;
  if v_r.done = 0 and not exists (select 1 from private.rest_answers a where a.rest_id = p_rest and a.state = 'yes') then raise exception 'nobody_rests'; end if;
  if p_hours is not null and (p_hours <= 0 or p_hours <> trunc(p_hours)) then raise exception 'bad_data'; end if;
  v_total := v_r.hours + v_r.extra;
  perform private.rest_on(p_rest, case when v_r.hourly then least(v_total, v_r.done + coalesce(p_hours, v_total)) else v_total end, false);
end $$;

-- An interruption makes an hour-by-hour rest take an hour longer.
create function public.extend_rest(p_rest uuid, p_extra int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest);
begin
  if v_r.id is null then return; end if;
  if not private.runs_rest(v_r) then raise exception 'no_permission'; end if;
  if v_r.done = 0 or p_extra is null or p_extra not between 1 and 200 then raise exception 'bad_data'; end if;
  update private.party_rests r set extra = p_extra where r.id = p_rest and r.extra = p_extra - 1;
end $$;

-- Call it off before it starts: no time passes and nothing is spent. After that, it's broken off where it is.
create function public.stop_rest(p_rest uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r private.party_rests := private.my_rest(p_rest);
begin
  if v_r.id is null then return; end if;
  if not private.runs_rest(v_r) then raise exception 'no_permission'; end if;
  if v_r.done > 0 then perform private.rest_on(p_rest, v_r.done, true); return; end if;
  delete from private.party_rests r where r.id = p_rest;
  perform private.log_event(v_r.campaign_id, null, 'time', 'Called off the ' || private.rest_name(v_r.kind));
end $$;

-- How the campaign runs. Only the settings given are changed.
create function public.save_campaign_settings(p_campaign uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if jsonb_typeof(p_settings) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_settings) k where k <> 'restWait')
    or coalesce(p_settings ->> 'restWait', '') !~ '^[0-9]{1,4}$' or (p_settings ->> 'restWait')::int not between 5 and 3600 then raise exception 'bad_data'; end if;
  update private.campaigns c set settings = c.settings || p_settings where c.id = p_campaign;
end $$;

-- ---------- what the app fetches ----------

-- The steps this player's characters haven't been through yet, with what they chose for a rest.
create function private.steps_left(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'kind', s.kind, 'seconds', s.seconds, 'clock', s.clock, 'rest', s.rest, 'gap', s.gap, 'who', s.who)
    || case when s.answers is null then '{}' else jsonb_build_object('answers', (select coalesce(jsonb_object_agg(a.key, a.value), '{}') from jsonb_each(s.answers) a
      where exists (select 1 from private.campaign_members m where m.character_id::text = a.key and m.user_id = private.me()))) end order by s.n), '[]')
  from private.party_steps s join private.campaigns c on c.id = s.campaign_id where s.campaign_id = p_campaign and exists (
    select 1 from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id and m.user_id = private.me()
      and (s.who is null or m.character_id = any (s.who)) and s.n > coalesce(private.time_step(ch.data, private.time_key(coalesce(c.time_id, c.id), m.joined_at)), c.step))
$$;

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
        'answers', (select coalesce(jsonb_agg(jsonb_build_object('character', a.character_id, 'state', a.state, 'ready', a.ready) || case when m.user_id = private.me() then jsonb_build_object('plan', a.plan) else '{}' end order by m.joined_at), '[]')
          from private.rest_answers a join private.campaign_members m on m.character_id = a.character_id where a.rest_id = r.id)) order by r.created_at), '[]') from private.party_rests r where r.campaign_id = c.id)
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.start_rest(uuid, uuid, uuid, text, numeric, boolean, boolean, jsonb, bigint, bigint, boolean)', 'public.answer_rest(uuid, uuid, boolean)',
    'public.ready_rest(uuid, uuid, boolean, jsonb, jsonb)', 'public.go_on_rest(uuid, numeric, numeric, boolean)', 'public.extend_rest(uuid, int)', 'public.stop_rest(uuid)',
    'public.save_campaign_settings(uuid, jsonb)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
