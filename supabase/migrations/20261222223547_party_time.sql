-- Party time and party quests. The campaign's clock moves in numbered steps. Each character saves which step it has been
-- through with the rest of its sheet, so its own app can catch it up later, in order, and never twice.

alter table private.campaigns
  add column time_id uuid,                       -- null = off: every character keeps its own clock. New each time it's switched on
  add column clock bigint not null default 28800, -- seconds since the adventure's first day began
  add column start_date jsonb not null default '{"year": 1, "month": 0, "day": 1}', -- that first day, in the campaign's calendar
  add column step bigint not null default 0,     -- the last step taken; never goes back
  add column quests bigint not null default 0;   -- goes up when a party quest changes

create table private.party_steps (
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  n bigint not null,
  id uuid not null,                              -- made up by the app, so sending it again after a lost reply does nothing
  kind text not null check (kind in ('pass', 'set', 'rest')), -- set = the clock was put right, and no time went by
  seconds bigint not null,                       -- how much time went by
  clock bigint not null,                         -- what the clock said after
  rest jsonb,                                    -- {kind, hours, stopped}: stopped = broken off after so many hours
  primary key (campaign_id, n),
  unique (campaign_id, id)
);
alter table private.party_steps enable row level security;

create table private.party_quests (
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  id text not null check (length(id) between 1 and 40),
  data jsonb not null,
  version bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  primary key (campaign_id, id)
);
alter table private.party_quests enable row level security;

create function private.quests_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.campaigns c set quests = c.quests + 1 where c.id = case when tg_op = 'DELETE' then old.campaign_id else new.campaign_id end;
  return null;
end $$;
create trigger quests_changed after insert or update or delete on private.party_quests for each row execute function private.quests_changed();

-- A cast belongs to the moment it was made: someone who has time to catch up on gets it after the time that came before it.
alter table private.casts add column step bigint not null default 0;
create function private.cast_step() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.step := (select c.step from private.campaigns c where c.id = new.campaign_id);
  return new;
end $$;
create trigger cast_step before insert on private.casts for each row execute function private.cast_step();

create or replace function private.section_of(p_path text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_path like 'details.%' then case
      when substr(p_path, 9) in ('age', 'height', 'weight', 'hair', 'eyes', 'skin', 'gender', 'alignment', 'faith', 'lifestyle') then 'about'
      when substr(p_path, 9) in ('personality', 'ideals', 'bonds', 'flaws', 'organizations', 'allies', 'enemies', 'backstory', 'other') then substr(p_path, 9)
    end
    when p_path in ('notes', 'journal', 'quests', 'possessions') then p_path
    when p_path = 'questTags' then 'quests'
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

-- ---------- roles ----------

-- time = move party time and start party rests, quests = add and change party quests. As before, everyone can while nobody holds a role for it.
create or replace function private.check_perms(p_perms text[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_perms is null or not p_perms <@ array['roles', 'gold', 'items', 'time', 'quests'] or cardinality(p_perms) > 5 then raise exception 'bad_data'; end if;
end $$;

create or replace function private.standard_roles() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.campaign_roles (campaign_id, name, perms) values
    (new.id, 'Party leader', '{roles}'), (new.id, 'Gold keeper', '{gold}'), (new.id, 'Timekeeper', '{time}'), (new.id, 'Quest keeper', '{quests}');
  return null;
end $$;
insert into private.campaign_roles (campaign_id, name, perms)
  select c.id, r.name, r.perms from private.campaigns c, (values (1, 'Timekeeper', '{time}'::text[]), (2, 'Quest keeper', '{quests}'::text[])) r (n, name, perms)
  where not exists (select 1 from private.campaign_roles x where x.campaign_id = c.id and lower(x.name) = lower(r.name)) order by c.id, r.n;

-- ---------- party time ----------

-- What a character's sheet must say for its place in party time to count: this clock, since it last joined.
create function private.time_key(p_time uuid, p_joined timestamptz) returns text
language sql immutable set search_path = '' as $$ select p_time || ':' || floor(extract(epoch from p_joined) * 1000)::bigint $$;
-- The step a saved sheet has been through, or null when it hasn't joined in yet.
create function private.time_step(p_data jsonb, p_key text) returns bigint
language sql immutable set search_path = '' as $$
  select case when p_data #>> '{partyTime,in}' = p_key and p_data #>> '{partyTime,step}' ~ '^[0-9]{1,15}$' then (p_data #>> '{partyTime,step}')::bigint end
$$;

create function private.span_text(p_seconds bigint) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(x.n || ' ' || x.unit || case when x.n = 1 then '' else 's' end, ' ' order by x.o), 'no time') from (values
    (1, p_seconds / 86400, 'day'), (2, p_seconds % 86400 / 3600, 'hour'), (3, p_seconds % 3600 / 60, 'minute'), (4, p_seconds % 60, 'second')) x (o, n, unit) where x.n > 0
$$;
create function private.clock_text(p_clock bigint) returns text
language sql immutable set search_path = '' as $$
  select 'day ' || (p_clock / 86400 + 1) || ', ' || lpad((p_clock % 86400 / 3600)::text, 2, '0') || ':' || lpad((p_clock % 3600 / 60)::text, 2, '0')
$$;

-- The DM switches party time on or off, or changes the date the adventure began.
create function public.save_party_time(p_campaign uuid, p_on boolean, p_clock bigint, p_start jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c private.campaigns; k text;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if not coalesce(p_on, false) then
    if v_c.time_id is null then return; end if;
    delete from private.party_steps s where s.campaign_id = p_campaign;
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
  update private.campaigns c set time_id = gen_random_uuid(), clock = p_clock, start_date = p_start where c.id = p_campaign;
  perform private.log_event(p_campaign, null, 'time', 'Started party time at ' || private.clock_text(p_clock));
end $$;

-- Let time pass, put the clock right (p_seconds = what it should say), or start a rest. p_from is the step the player
-- was looking at, so two people pressing at once don't move time twice.
create function public.move_party_time(p_campaign uuid, p_id uuid, p_from bigint, p_kind text, p_seconds bigint, p_rest jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_c private.campaigns; v_went bigint := 0; v_clock bigint; v_q record; v_hours numeric; v_stopped numeric; v_name text;
begin
  if not private.may(p_campaign, v_me, 'time') then raise exception 'no_permission'; end if;
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if v_c.time_id is null then raise exception 'time_off'; end if;
  if p_id is null then raise exception 'bad_data'; end if;
  if exists (select 1 from private.party_steps s where s.campaign_id = p_campaign and s.id = p_id) then return; end if;
  if p_from is distinct from v_c.step then raise exception 'time_moved'; end if;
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
  insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, rest) values (p_campaign, v_c.step + 1, p_id, p_kind, v_went, v_clock, p_rest);
  update private.campaigns c set step = v_c.step + 1, clock = v_clock where c.id = p_campaign;
  -- steps everyone has been through aren't needed, but an older copy of a character can be brought back, so some stay
  delete from private.party_steps s where s.campaign_id = p_campaign and (s.n <= v_c.step - 5000 or (s.n <= v_c.step - 200 and s.n <= coalesce(
    (select min(private.time_step(ch.data, private.time_key(v_c.time_id, m.joined_at))) from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign), v_c.step)));

  v_name := case p_rest ->> 'kind' when 'short' then 'Short Rest' when 'long' then 'Long Rest' when 'full' then 'Full Rest' end;
  if p_kind = 'rest' then
    perform private.log_event(p_campaign, null, 'time', case when v_stopped is null then 'Party ' || v_name || ': ' || private.span_text(v_went) else 'Party ' || v_name || ' broken off after ' || private.span_text(v_went) end || '. It''s now ' || private.clock_text(v_clock));
  elsif p_kind = 'set' then perform private.log_event(p_campaign, null, 'time', 'Set party time to ' || private.clock_text(v_clock));
  elsif v_went >= 60 then perform private.log_event(p_campaign, null, 'time', private.span_text(v_went) || ' passed. It''s now ' || private.clock_text(v_clock));
  end if;
  if p_kind <> 'set' then
    for v_q in select q.id, q.data from private.party_quests q where q.campaign_id = p_campaign and q.data ->> 'status' = 'active' and jsonb_typeof(q.data -> 'deadline') = 'number'
      and (q.data ->> 'deadline')::numeric > v_c.clock and (q.data ->> 'deadline')::numeric <= v_clock order by q.created_at
    loop perform private.log_event(p_campaign, null, 'quest', 'Deadline passed: ' || private.quest_name(v_q.data), false, jsonb_build_object('quest', v_q.id)); end loop;
  end if;
end $$;

-- ---------- party quests ----------

create function private.quest_name(p_data jsonb) returns text
language sql immutable set search_path = '' as $$ select coalesce(nullif(trim(left(p_data ->> 'name', 100)), ''), 'Untitled quest') $$;

create function private.check_quest(p_id text, p_data jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 60000 or p_data ->> 'id' is distinct from p_id or jsonb_typeof(p_data -> 'name') is distinct from 'string'
    or jsonb_typeof(p_data -> 'objectives') is distinct from 'array' or coalesce(p_data ->> 'status', '') not in ('active', 'done', 'failed', 'abandoned')
    or exists (select 1 from jsonb_object_keys(p_data) o where o not in ('id', 'name', 'giver', 'giverLocation', 'destination', 'reward', 'deadline', 'description', 'objectives', 'status',
      'endReason', 'endedAt', 'links', 'tags', 'tagColors')) then raise exception 'bad_data'; end if;
  foreach k in array array['name', 'giver', 'giverLocation', 'destination', 'reward', 'description', 'endReason'] loop
    if p_data ? k and jsonb_typeof(p_data -> k) <> 'string' then raise exception 'bad_data'; end if;
  end loop;
  foreach k in array array['deadline', 'endedAt'] loop
    if p_data ? k and jsonb_typeof(p_data -> k) <> 'number' then raise exception 'bad_data'; end if;
  end loop;
  foreach k in array array['links', 'tags'] loop
    if p_data ? k and jsonb_typeof(p_data -> k) <> 'array' then raise exception 'bad_data'; end if;
  end loop;
  if p_data ? 'tagColors' and jsonb_typeof(p_data -> 'tagColors') <> 'object' then raise exception 'bad_data'; end if;
  if exists (select 1 from jsonb_array_elements(p_data -> 'objectives') o where jsonb_typeof(o.value) <> 'object' or jsonb_typeof(o.value -> 'id') is distinct from 'string' or jsonb_typeof(o.value -> 'text') is distinct from 'string')
    or exists (select 1 from jsonb_array_elements(case when p_data ? 'links' then p_data -> 'links' else '[]' end) l where jsonb_typeof(l.value) <> 'object' or jsonb_typeof(l.value -> 'id') is distinct from 'string')
    or exists (select 1 from jsonb_array_elements(case when p_data ? 'tags' then p_data -> 'tags' else '[]' end) t where jsonb_typeof(t.value) <> 'string') then raise exception 'bad_data'; end if;
end $$;

-- What a change to a quest was, for the history. Null = not worth a line, such as a link to another quest.
create function private.quest_news(p_old jsonb, p_new jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when trim(p_new ->> 'name') = '' then null
    when p_old is null or trim(p_old ->> 'name') = '' then 'New quest: ' || private.quest_name(p_new)
    when p_old ->> 'status' <> p_new ->> 'status' then case p_new ->> 'status' when 'done' then 'Quest completed: ' when 'failed' then 'Quest failed: ' when 'abandoned' then 'Quest abandoned: ' else 'Quest active again: ' end || private.quest_name(p_new)
    else (select private.quest_name(p_new) || ': done ' || string_agg(left(n.value ->> 'text', 80), ', ') from jsonb_array_elements(p_new -> 'objectives') n
      where n.value -> 'done' = 'true' and exists (select 1 from jsonb_array_elements(p_old -> 'objectives') o where o.value ->> 'id' = n.value ->> 'id' and o.value -> 'done' is distinct from 'true') having count(*) > 0)
  end
$$;

-- Add or change a quest. p_base is the version the change was made to (0 = a new quest); if someone changed it since, nothing
-- is saved, and the app puts the two together and tries again.
create function public.save_quest(p_campaign uuid, p_id text, p_base bigint, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_q private.party_quests; v_text text;
begin
  if not private.may(p_campaign, v_me, 'quests') then raise exception 'no_permission'; end if;
  perform private.check_quest(p_id, p_data);
  select * into v_q from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id;
  if v_q.id is null then
    if p_base <> 0 then return jsonb_build_object('gone', true); end if;
    if (select count(*) from private.party_quests q where q.campaign_id = p_campaign) >= 200 then raise exception 'quests_full'; end if;
    insert into private.party_quests (campaign_id, id, data) values (p_campaign, p_id, p_data);
  else
    if v_q.data = p_data then return jsonb_build_object('version', v_q.version); end if;
    if p_base is distinct from v_q.version then return jsonb_build_object('conflict', true); end if;
    update private.party_quests q set data = p_data, version = q.version + 1 where q.campaign_id = p_campaign and q.id = p_id;
  end if;
  v_text := private.quest_news(v_q.data, p_data);
  -- writing a quest up saves many times: one line does for each spell of it
  if v_text is null and trim(p_data ->> 'name') <> '' and v_q.data - array['links', 'objectives'] is distinct from p_data - array['links', 'objectives']
    and not exists (select 1 from private.campaign_events e where e.campaign_id = p_campaign and e.actor = v_me and e.kind = 'quest' and e.data ->> 'quest' = p_id and e.at > now() - interval '10 minutes')
  then v_text := 'Quest updated: ' || private.quest_name(p_data); end if;
  if v_text is not null then perform private.log_event(p_campaign, null, 'quest', v_text, false, jsonb_build_object('quest', p_id)); end if;
  return jsonb_build_object('version', coalesce(v_q.version, 0) + 1);
end $$;

create function public.delete_quest(p_campaign uuid, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_data jsonb;
begin
  if not private.may(p_campaign, v_me, 'quests') then raise exception 'no_permission'; end if;
  delete from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id returning q.data into v_data;
  if v_data is not null and trim(v_data ->> 'name') <> '' then perform private.log_event(p_campaign, null, 'quest', 'Quest removed: ' || private.quest_name(v_data)); end if;
end $$;

create function public.get_party_quests(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.quests, 'quests', (select coalesce(jsonb_agg(jsonb_build_object('version', q.version, 'data', q.data) order by q.created_at desc), '[]') from private.party_quests q where q.campaign_id = c.id))
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

-- ---------- what the app fetches ----------

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests,
    'invite', case when c.dm = private.me() then c.invite end,
    'waiting', case when c.dm = private.me() then (select count(*) from private.campaign_homebrew h where h.campaign_id = c.id and h.status = 'waiting') end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('character', m.character_id, 'player', private.name_of(m.user_id), 'mine', m.user_id = private.me(),
        'card', m.card, 'version', ch.version, 'visibility', case when m.user_id = private.me() then m.visibility end,
        'name', left(ch.data ->> 'name', 60), 'folder', m.user_id,
        'time', case when m.user_id = private.me() then private.time_key(c.time_id, m.joined_at) end, 'step', private.time_step(ch.data, private.time_key(c.time_id, m.joined_at))) order by m.joined_at), '[]')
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
    -- party time, and what this player's characters haven't been through yet
    'time', case when c.time_id is not null then jsonb_build_object('id', c.time_id, 'step', c.step, 'clock', c.clock, 'start', c.start_date,
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'kind', s.kind, 'seconds', s.seconds, 'clock', s.clock, 'rest', s.rest) order by s.n), '[]')
        from private.party_steps s where s.campaign_id = c.id and s.n > (select min(coalesce(private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)), c.step))
          from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id and m.user_id = private.me()))) end
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.save_party_time(uuid, boolean, bigint, jsonb)', 'public.move_party_time(uuid, uuid, bigint, text, bigint, jsonb)', 'public.save_quest(uuid, text, bigint, jsonb)',
    'public.delete_quest(uuid, text)', 'public.get_party_quests(uuid)', 'public.party_state(jsonb)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
