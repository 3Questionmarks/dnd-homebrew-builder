-- Splitting the party. Some characters can go off as a group with a clock of its own, and come back later. Each step of
-- party time now says who it was for, so a character goes through its own steps in order, wherever it was at the time.

-- Every online character is backed up first. What a sheet saves about party time doesn't change.
do $$ declare c private.characters; begin
  for c in select * from private.characters loop perform private.add_version(c.id, c.data, c.pictures, c.format, 'earlier'); end loop;
end $$;

create table private.party_groups (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  clock bigint not null,                         -- as the campaign's own clock
  time_at bigint not null,                       -- the step at which its clock last moved
  asking boolean not null default false,         -- they've asked to rejoin the main party
  created_at timestamptz not null default clock_timestamp()
);
create index party_groups_campaign on private.party_groups (campaign_id);
alter table private.party_groups enable row level security;
create trigger nudge after insert or update or delete on private.party_groups for each row execute function private.nudge();

-- null = with the main party
alter table private.campaign_members add column group_id uuid references private.party_groups (id) on delete set null;
create index campaign_members_group on private.campaign_members (group_id);

-- Players asked to go along with a group.
create table private.group_asks (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  group_id uuid not null references private.party_groups (id) on delete cascade,
  target uuid not null references private.campaign_members (character_id) on delete cascade,
  by text not null,                              -- the player who asked
  created_at timestamptz not null default clock_timestamp(),
  unique (group_id, target)
);
create index group_asks_campaign on private.group_asks (campaign_id);
create index group_asks_target on private.group_asks (target);
alter table private.group_asks enable row level security;
create trigger nudge after insert or update or delete on private.group_asks for each row execute function private.nudge();

alter table private.party_steps
  add column who uuid[],                         -- the characters it was for; null = everyone, from before groups
  add column gap boolean not null default false; -- time that went by because a group's clock was behind, which can be spent resting
alter table private.campaigns add column time_at bigint not null default 0; -- the step at which the main party's clock last moved
update private.campaigns set time_at = step;

-- ---------- who may do what ----------

-- As before. And while everyone who holds a role for something has split off, all of the main party may do it, except
-- handing out roles.
create or replace function private.may(p_campaign uuid, p_user uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_dm(p_campaign, p_user) or (private.in_campaign(p_campaign, p_user) and (exists (
    select 1 from private.campaign_roles r where r.campaign_id = p_campaign and p_perm = any (r.perms) and (r.everyone or exists (
      select 1 from private.campaign_role_holders h join private.campaign_members m on m.character_id = h.character_id where h.role_id = r.id and m.user_id = p_user)))
    or (p_perm <> 'roles' and exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = p_user and m.group_id is null)
      and (select coalesce(bool_and(m.group_id is not null), false) from private.campaign_roles r join private.campaign_role_holders h on h.role_id = r.id
        join private.campaign_members m on m.character_id = h.character_id where r.campaign_id = p_campaign and p_perm = any (r.perms)))))
$$;
-- Whether a character is split off with one of this player's. Roles don't matter there: they can all use what they carry for the party.
create function private.in_my_group(p_character uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.campaign_members a join private.campaign_members b on b.group_id = a.group_id where a.character_id = p_character and b.user_id = auth.uid())
$$;
-- A group this player is in, or any for the DM.
create function private.my_group(p_campaign uuid, p_group uuid) returns private.party_groups
language plpgsql stable security definer set search_path = '' as $$
declare v_g private.party_groups;
begin
  select * into v_g from private.party_groups g where g.id = p_group and g.campaign_id = p_campaign;
  if not found then raise exception 'group_gone'; end if;
  if not private.is_dm(p_campaign, auth.uid()) and not exists (select 1 from private.campaign_members m where m.group_id = p_group and m.user_id = auth.uid()) then raise exception 'not_found'; end if;
  return v_g;
end $$;

create or replace function private.item_for(p_item uuid, p_perm text, p_carrier_may boolean) returns private.party_items
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items; v_me uuid;
begin
  select * into v_i from private.party_items i where i.id = p_item;
  if not found then raise exception 'gone'; end if;
  v_me := private.hold_party(v_i.campaign_id);
  select * into v_i from private.party_items i where i.id = p_item; -- someone may have taken it while we waited
  if not found then raise exception 'gone'; end if;
  if not (p_carrier_may and private.is_mine(v_i.carrier) or private.in_my_group(v_i.carrier)) then perform private.need(v_i.campaign_id, v_me, p_perm); end if;
  perform private.place(v_i.campaign_id, jsonb_build_object('base', v_i.base));
  return v_i;
end $$;

create or replace function public.party_gold(p_campaign uuid, p_from jsonb, p_to jsonb, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.hold_party(p_campaign); v_party boolean; v_from record; v_to record; v_t jsonb; v_coins jsonb; v_total jsonb := '{}';
  v_c private.characters; v_p private.party_purses; v_ask boolean; v_own boolean;
begin
  if jsonb_typeof(p_from) is distinct from 'object' or jsonb_typeof(p_to) is distinct from 'array' or jsonb_array_length(p_to) not between 1 and 25 then raise exception 'bad_data'; end if;
  v_party := not (p_from ? 'new' or p_from ? 'character');
  select null::uuid o_carrier, null::uuid o_base, null::text o_name into v_from;
  if not v_party then perform private.need(p_campaign, v_me, 'gold_add'); end if;
  for v_t in select value from jsonb_array_elements(p_to) loop
    perform private.check_coins(v_t -> 'coins');
    if not v_party and (v_t ? 'character' or v_t ? 'spent') then raise exception 'bad_data'; end if;
    if v_party then
      v_own := private.in_my_group((p_from ->> 'carrier')::uuid) or private.is_mine((p_from ->> 'carrier')::uuid) and not v_t ? 'spent' and (not v_t ? 'character' or private.is_mine((v_t ->> 'character')::uuid));
      if not v_own then perform private.need(p_campaign, v_me, case when v_t ? 'character' and jsonb_array_length(p_to) = 1 then 'gold_take' else 'gold_manage' end); end if;
    end if;
    v_total := private.add_coins(v_total, v_t -> 'coins', 1);
  end loop;

  if v_party then
    select * into v_from from private.place(p_campaign, p_from);
    v_p := private.purse(p_campaign, v_from.o_carrier, v_from.o_base);
    update private.party_purses p set coins = private.add_coins(p.coins, v_total, -1) where p.id = v_p.id;
  elsif p_from ? 'character' then
    v_c := private.party_character(p_campaign, (p_from ->> 'character')::uuid, true, p_format);
    perform private.party_save(v_c.id, v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', v_total, -1)));
  end if;

  for v_t in select value from jsonb_array_elements(p_to) order by value ->> 'character' loop -- always held in the same order
    v_coins := v_t -> 'coins';
    if v_t ? 'spent' then
      perform private.log_event(p_campaign, null, 'gold', 'Spent ' || private.say_coins(v_coins) || ' of the party gold');
    elsif v_t ? 'character' and private.asks_first(p_campaign, (v_t ->> 'character')::uuid) then
      if not exists (select 1 from private.campaign_members m where m.character_id = (v_t ->> 'character')::uuid and m.campaign_id = p_campaign) then raise exception 'not_found'; end if;
      insert into private.gifts (id, campaign_id, giver, target, coins, name, party, from_carrier, from_base)
        values (gen_random_uuid(), p_campaign, private.asker(p_campaign), (v_t ->> 'character')::uuid, v_coins, 'Coins', true, v_from.o_carrier, v_from.o_base);
      v_p := private.purse(p_campaign, v_from.o_carrier, v_from.o_base); -- it stays there until they accept
      update private.party_purses p set coins = private.add_coins(p.coins, v_coins, 1) where p.id = v_p.id;
    elsif v_t ? 'character' then
      v_c := private.party_character(p_campaign, (v_t ->> 'character')::uuid, false, p_format);
      perform private.party_save(v_c.id, v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', v_coins, 1)));
      perform private.log_event(p_campaign, v_c.id, 'gold', case when v_c.owner = v_me then 'Took ' else 'Was given ' end || private.say_coins(v_coins) || ' from the party gold');
    else
      select * into v_to from private.place(p_campaign, v_t);
      -- until they agree to carry it, it stays with whoever has it, or with nobody when it's new
      v_ask := private.asks_first(p_campaign, v_to.o_carrier) and not (v_party and v_from.o_carrier is not distinct from v_to.o_carrier);
      if v_ask then
        perform private.ask_to_carry_coins(p_campaign, v_to.o_carrier, v_coins,
          case when v_party then v_from.o_carrier when p_from ? 'character' then (p_from ->> 'character')::uuid end, case when v_party then v_from.o_base end);
        select * into v_to from private.place(p_campaign, case when v_party then jsonb_build_object('carrier', v_from.o_carrier, 'base', v_from.o_base)
          when p_from ? 'character' then jsonb_build_object('carrier', p_from -> 'character') else '{}' end);
      end if;
      v_p := private.purse(p_campaign, v_to.o_carrier, v_to.o_base);
      update private.party_purses p set coins = private.add_coins(p.coins, v_coins, 1) where p.id = v_p.id;
      if p_from ? 'character' then perform private.log_event(p_campaign, (p_from ->> 'character')::uuid, 'gold', 'Put ' || private.say_coins(v_coins) || ' in the party gold');
      elsif p_from ? 'new' then perform private.log_event(p_campaign, null, 'gold', 'Added ' || private.say_coins(v_coins) || ' to the party gold');
      elsif not v_ask then perform private.log_event(p_campaign, null, 'gold', 'Moved ' || private.say_coins(v_coins) || ' of the party gold to ' || v_to.o_name); end if;
    end if;
  end loop;
  -- empty purses go
  delete from private.party_purses p where p.campaign_id = p_campaign and not exists (select 1 from jsonb_each_text(p.coins) c where c.value::numeric > 0);
end $$;

-- ---------- the clocks ----------

-- Move a group's clock, or the main party's (null), for everyone in it.
create function private.add_step(p_campaign uuid, p_group uuid, p_id uuid, p_kind text, p_seconds bigint, p_clock bigint, p_rest jsonb, p_gap boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n bigint; v_was bigint; v_time uuid; v_q record;
begin
  update private.campaigns c set step = c.step + 1 where c.id = p_campaign returning c.step, c.clock, c.time_id into v_n, v_was, v_time;
  insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, rest, gap, who) values (p_campaign, v_n, p_id, p_kind, p_seconds, p_clock, p_rest, p_gap,
    (select coalesce(array_agg(m.character_id), '{}') from private.campaign_members m where m.campaign_id = p_campaign and m.group_id is not distinct from p_group));
  if p_group is null then update private.campaigns c set clock = p_clock, time_at = v_n where c.id = p_campaign;
  else update private.party_groups g set clock = p_clock, time_at = v_n where g.id = p_group; end if;
  -- steps everyone has been through aren't needed, but an older copy of a character can be brought back, so some stay
  delete from private.party_steps s where s.campaign_id = p_campaign and (s.n <= v_n - 5001 or (s.n <= v_n - 201 and not exists (
    select 1 from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign and (s.who is null or m.character_id = any (s.who))
      and s.n > coalesce(private.time_step(ch.data, private.time_key(v_time, m.joined_at)), v_n))));
  if p_group is null and p_kind <> 'set' then
    for v_q in select q.id, q.data from private.party_quests q where q.campaign_id = p_campaign and q.data ->> 'status' = 'active' and jsonb_typeof(q.data -> 'deadline') = 'number'
      and (q.data ->> 'deadline')::numeric > v_was and (q.data ->> 'deadline')::numeric <= p_clock order by q.created_at
    loop perform private.log_event(p_campaign, null, 'quest', 'Deadline passed: ' || private.quest_name(v_q.data), false, jsonb_build_object('quest', v_q.id)); end loop;
  end if;
end $$;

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
  perform private.log_event(p_campaign, null, 'time', 'Started party time at ' || private.clock_text(p_clock));
end $$;

drop function public.move_party_time(uuid, uuid, bigint, text, bigint, jsonb);
create function public.move_party_time(p_campaign uuid, p_id uuid, p_from bigint, p_kind text, p_seconds bigint, p_rest jsonb default null, p_group uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_c private.campaigns; v_g private.party_groups; v_went bigint := 0; v_clock bigint; v_hours numeric; v_stopped numeric; v_name text;
begin
  select * into v_c from private.campaigns c where c.id = p_campaign;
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
    perform private.log_event(p_campaign, null, 'time', coalesce(v_g.name || ': ', 'Party ') || v_name || case when v_stopped is null then ': ' || private.span_text(v_went) else ' broken off after ' || private.span_text(v_went) end || '. It''s now ' || private.clock_text(v_clock));
  elsif p_kind = 'set' then perform private.log_event(p_campaign, null, 'time', 'Set ' || coalesce('the clock of ' || v_g.name, 'party time') || ' to ' || private.clock_text(v_clock));
  elsif v_went >= 60 then perform private.log_event(p_campaign, null, 'time', coalesce(v_g.name || ': ', '') || private.span_text(v_went) || ' passed. It''s now ' || private.clock_text(v_clock));
  end if;
end $$;

-- ---------- splitting off and coming back ----------

-- Groups with nobody left in them go. If nobody is left in the main party, the group that's been away longest becomes it.
create function private.tidy_groups(p_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_g private.party_groups;
begin
  delete from private.party_groups g where g.campaign_id = p_campaign and not exists (select 1 from private.campaign_members m where m.group_id = g.id);
  if exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.group_id is null) then return; end if;
  select * into v_g from private.party_groups g where g.campaign_id = p_campaign order by g.created_at, g.id limit 1;
  if not found then return; end if;
  update private.campaigns c set clock = v_g.clock, time_at = v_g.time_at where c.id = p_campaign;
  delete from private.party_groups g where g.id = v_g.id;
end $$;
create function private.member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tidy_groups(old.campaign_id);
  return null;
end $$;
create trigger member_left after delete on private.campaign_members for each row execute function private.member_left();

-- The characters named in a list, who must all be in the campaign.
create function private.these_members(p_campaign uuid, p_list jsonb) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  if jsonb_typeof(p_list) is distinct from 'array' or jsonb_array_length(p_list) > 20 then raise exception 'bad_data'; end if;
  select coalesce(array_agg(m.character_id), '{}') into v_ids from private.campaign_members m where m.campaign_id = p_campaign and p_list ? m.character_id::text;
  if cardinality(v_ids) <> jsonb_array_length(p_list) then raise exception 'not_found'; end if;
  return v_ids;
end $$;
create function private.member_names(p_ids uuid[]) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(left(c.data ->> 'name', 60), ', ' order by m.joined_at) from private.characters c join private.campaign_members m on m.character_id = c.id where c.id = any (p_ids)
$$;

-- Move one character to a group, or back to the main party (null), from a clock that isn't later than theirs. If
-- they're further on, that much time goes by for it.
create function private.bring(p_campaign uuid, p_character uuid, p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from uuid; v_was bigint; v_now bigint; v_n bigint;
begin
  select m.group_id into v_from from private.campaign_members m where m.character_id = p_character;
  if v_from is not distinct from p_group then return; end if;
  if v_from is null and not exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.group_id is null and m.character_id <> p_character) then raise exception 'main_empty'; end if;
  select coalesce((select g.clock from private.party_groups g where g.id = v_from), c.clock), coalesce((select g.clock from private.party_groups g where g.id = p_group), c.clock)
    into v_was, v_now from private.campaigns c where c.id = p_campaign;
  if v_was > v_now then raise exception 'later_clock'; end if;
  update private.campaign_members m set group_id = p_group where m.character_id = p_character;
  if v_now > v_was then
    update private.campaigns c set step = c.step + 1 where c.id = p_campaign returning c.step into v_n;
    insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, gap, who) values (p_campaign, v_n, gen_random_uuid(), 'pass', v_now - v_was, v_now, true, array[p_character]);
  end if;
  delete from private.group_asks a where a.target = p_character;
  perform private.tidy_groups(p_campaign);
end $$;

-- Start a group with some of the characters that are together now. Players bring their own and ask the others; the DM
-- picks anyone. Leaving the main party takes a permission.
create function public.split_off(p_campaign uuid, p_characters jsonb, p_name text, p_ask jsonb default '[]') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_dm boolean := private.is_dm(p_campaign, v_me); v_who uuid[]; v_ask uuid[]; v_from uuid; v_clock bigint; v_g uuid; v_c private.campaigns;
begin
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if v_c.time_id is null then raise exception 'time_off'; end if;
  v_who := private.these_members(p_campaign, p_characters); v_ask := private.these_members(p_campaign, p_ask);
  if cardinality(v_who) = 0 or v_who && v_ask or (select count(distinct coalesce(m.group_id::text, '')) from private.campaign_members m where m.character_id = any (v_who || v_ask)) > 1 then raise exception 'bad_data'; end if;
  if not v_dm and exists (select 1 from private.campaign_members m where m.character_id = any (v_who) and m.user_id <> v_me) then raise exception 'not_found'; end if;
  select m.group_id into v_from from private.campaign_members m where m.character_id = v_who[1];
  v_clock := v_c.clock;
  if v_from is null then
    perform private.need(p_campaign, v_me, 'split');
    if not exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.group_id is null and m.character_id <> all (v_who)) then raise exception 'main_empty'; end if;
  else select g.clock into v_clock from private.party_groups g where g.id = v_from; end if;
  insert into private.party_groups (campaign_id, name, clock, time_at) values (p_campaign, trim(p_name), v_clock, v_c.step) returning id into v_g;
  update private.campaign_members m set group_id = v_g where m.character_id = any (v_who);
  delete from private.group_asks a where a.target = any (v_who);
  insert into private.group_asks (campaign_id, group_id, target, by) select p_campaign, v_g, x, private.name_of(v_me) from unnest(v_ask) x;
  perform private.tidy_groups(p_campaign);
  perform private.log_event(p_campaign, null, 'group', private.member_names(v_who) || ' split off: ' || trim(p_name));
  return v_g;
end $$;

-- Ask others to come along with a group. The DM puts them there straight away, or back in the main party (null).
create function public.ask_along(p_campaign uuid, p_group uuid, p_characters jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_who uuid[] := private.these_members(p_campaign, p_characters); v_id uuid;
begin
  if p_group is not null then perform private.my_group(p_campaign, p_group);
  elsif not private.is_dm(p_campaign, v_me) then raise exception 'not_found'; end if;
  if private.is_dm(p_campaign, v_me) then
    foreach v_id in array v_who loop perform private.bring(p_campaign, v_id, p_group); end loop;
    perform private.log_event(p_campaign, null, 'group', private.member_names(v_who) || ' went to ' || coalesce((select g.name from private.party_groups g where g.id = p_group), 'the main party'));
  else
    insert into private.group_asks (campaign_id, group_id, target, by) select p_campaign, p_group, m.character_id, private.name_of(v_me) from private.campaign_members m
      where m.character_id = any (v_who) and m.group_id is distinct from p_group on conflict do nothing;
  end if;
end $$;

create function public.answer_along(p_ask uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_a private.group_asks; v_me uuid;
begin
  select * into v_a from private.group_asks a where a.id = p_ask;
  if not found then return; end if;
  v_me := private.hold_party(v_a.campaign_id);
  select * into v_a from private.group_asks a where a.id = p_ask; -- it may have been answered while we waited
  if not found then return; end if;
  if not exists (select 1 from private.campaign_members m where m.character_id = v_a.target and m.user_id = v_me) then raise exception 'not_found'; end if;
  if p_yes then
    if exists (select 1 from private.campaign_members m where m.character_id = v_a.target and m.group_id is null) then perform private.need(v_a.campaign_id, v_me, 'split'); end if;
    perform private.bring(v_a.campaign_id, v_a.target, v_a.group_id);
    perform private.log_event(v_a.campaign_id, v_a.target, 'group', 'Went with ' || (select g.name from private.party_groups g where g.id = v_a.group_id));
  end if;
  delete from private.group_asks a where a.id = p_ask;
end $$;

-- A group joins the main party again, and the clock is set for both. For whoever that puts forward, the time between
-- goes by if p_count. Nothing is undone for anyone it puts back.
create function private.join_up(p_campaign uuid, p_group private.party_groups, p_clock bigint, p_count boolean) returns void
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
  perform private.log_event(p_campaign, null, 'group', p_group.name || ' rejoined the main party. It''s now ' || private.clock_text(p_clock));
end $$;

-- Ask to rejoin, or stop asking. With both clocks the same there's nothing to set, so they're back at once. Whoever may
-- set the time can also turn it down for now.
create function public.ask_rejoin(p_campaign uuid, p_group uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_g private.party_groups;
begin
  select * into v_g from private.party_groups g where g.id = p_group and g.campaign_id = p_campaign;
  if not found then return; end if;
  if p_on or not private.may(p_campaign, v_me, 'time_set') then v_g := private.my_group(p_campaign, p_group); end if;
  if p_on and v_g.clock = (select c.clock from private.campaigns c where c.id = p_campaign) then perform private.join_up(p_campaign, v_g, v_g.clock, true); return; end if;
  update private.party_groups g set asking = p_on where g.id = p_group and g.asking <> p_on;
  if found and p_on then perform private.log_event(p_campaign, null, 'group', v_g.name || ' asked to rejoin the main party'); end if;
end $$;

-- The answer: what time it is for everyone now. p_from is the step whoever set it was looking at.
create function public.rejoin_party(p_campaign uuid, p_group uuid, p_from bigint, p_clock bigint, p_count boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_g private.party_groups;
begin
  perform private.need(p_campaign, v_me, 'time_set');
  select * into v_g from private.party_groups g where g.id = p_group and g.campaign_id = p_campaign;
  if not found then return; end if; -- they're back already
  if not v_g.asking and not private.is_dm(p_campaign, v_me) then perform private.my_group(p_campaign, p_group); end if;
  if p_from is null or p_from < greatest(v_g.time_at, (select c.time_at from private.campaigns c where c.id = p_campaign)) then raise exception 'time_moved'; end if;
  perform private.join_up(p_campaign, v_g, p_clock, p_count);
end $$;

-- ---------- what the app fetches ----------

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests,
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
        'time', case when m.user_id = private.me() then private.time_key(c.time_id, m.joined_at) end, 'step', private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)),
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
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'kind', s.kind, 'seconds', s.seconds, 'clock', s.clock, 'rest', s.rest, 'gap', s.gap, 'who', s.who) order by s.n), '[]')
        from private.party_steps s where s.campaign_id = c.id and exists (
          select 1 from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id and m.user_id = private.me()
            and (s.who is null or m.character_id = any (s.who)) and s.n > coalesce(private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)), c.step)))) end
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.move_party_time(uuid, uuid, bigint, text, bigint, jsonb, uuid)', 'public.split_off(uuid, jsonb, text, jsonb)', 'public.ask_along(uuid, uuid, jsonb)',
    'public.answer_along(uuid, boolean)', 'public.ask_rejoin(uuid, uuid, boolean)', 'public.rejoin_party(uuid, uuid, bigint, bigint, boolean)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
