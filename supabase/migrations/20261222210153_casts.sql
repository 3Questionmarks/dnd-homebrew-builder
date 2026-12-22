-- Casting on allies. A cast waits here until the ally's own sheet takes it, so it reaches someone who's offline and is
-- applied once whichever of their devices gets there first. It ends when the caster ends it, or, for a spell that
-- needs it, when they stop concentrating, however that happens: the database sees it in the caster's saved sheet.

create table private.casts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null,                        -- the same for everyone it was cast on at once
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  caster uuid references private.campaign_members (character_id) on delete set null, -- null = the DM, or has left
  caster_user uuid references auth.users (id) on delete set null,
  caster_name text not null,
  target uuid not null references private.campaign_members (character_id) on delete cascade,
  what jsonb not null,                           -- name, and any of effect, condition, rounds, heal, temp, die
  concentration boolean not null default false,
  -- over = it ran out or was taken off on the ally's sheet; ended = by the caster
  status text not null default 'waiting' check (status in ('waiting', 'applied', 'declined', 'undone', 'over', 'ended')),
  device text,                                   -- which of the player's browsers applied it
  created_at timestamptz not null default clock_timestamp(),
  unique (group_id, target)
);
create index casts_campaign on private.casts (campaign_id);
create index casts_caster on private.casts (caster);
create index casts_caster_user on private.casts (caster_user);
create index casts_target on private.casts (target);
alter table private.casts enable row level security;
create trigger nudge after insert or update or delete on private.casts for each row execute function private.nudge();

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
      'effectFrom', 'concentratingOn') then 'sheet'
  end
$$;

-- Whether a cast stays on someone, rather than being done at once like healing.
create function private.lasts(p_what jsonb) returns boolean
language sql immutable set search_path = '' as $$ select p_what ? 'effect' or p_what ? 'condition' $$;

-- The casts a saved sheet has on it. "self:" marks what the player had put on by hand.
create function private.cast_ids(p_data jsonb) returns setof text
language sql immutable set search_path = '' as $$
  select f.value ->> 'uid' from jsonb_array_elements(case when jsonb_typeof(p_data -> 'effectFrom') = 'array' then p_data -> 'effectFrom' else '[]' end) f
  where jsonb_typeof(f.value -> 'uid') = 'string' and f.value ->> 'uid' not like 'self:%'
$$;

-- What a sheet is concentrating on: the cast's group_id, or null.
create function private.concentrating_on(p_data jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_data -> 'activeEffects') = 'array' and p_data -> 'activeEffects' ? 'concentrating' then p_data #>> '{concentratingOn,id}' end
$$;

create function private.names_of(p_casts uuid[]) returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(left(c.data ->> 'name', 60), ', ' order by c.data ->> 'name', c.id) from private.casts x join private.characters c on c.id = x.target where x.id = any (p_casts)
$$;

-- Whenever a character is saved, whoever saved it.
create function private.casts_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_g record;
begin
  -- the caster stopped concentrating, or concentrates on something else now
  for v_g in
    with e as (update private.casts x set status = 'ended' where x.caster = new.id and x.concentration and x.status in ('waiting', 'applied')
      and x.group_id::text is distinct from private.concentrating_on(new.data) returning x.id, x.campaign_id, x.group_id, x.what)
    select e.campaign_id, min(e.what ->> 'name') as name, array_agg(e.id) as ids from e group by e.campaign_id, e.group_id
  loop
    perform private.log_event(v_g.campaign_id, new.id, 'cast', 'Stopped concentrating on ' || v_g.name || ': it ended on ' || private.names_of(v_g.ids));
  end loop;
  -- it ran out or was taken off on the ally's sheet
  if new.data -> 'effectFrom' is distinct from old.data -> 'effectFrom' then
    update private.casts x set status = 'over' where x.target = new.id and x.status = 'applied'
      and x.id::text in (select private.cast_ids(old.data) except select private.cast_ids(new.data));
  end if;
  return null;
end $$;
create trigger casts_follow after update of data on private.characters for each row when (old.data is distinct from new.data) execute function private.casts_follow();

-- Leaving the campaign ends concentration on everyone in it.
create function private.caster_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.casts x set status = 'ended' where x.caster = old.character_id and x.concentration and x.status in ('waiting', 'applied');
  return old;
end $$;
create trigger caster_left before delete on private.campaign_members for each row execute function private.caster_left();

create function private.check_cast(p_what jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p_what) is distinct from 'object' or octet_length(p_what::text) > 2000 or jsonb_typeof(p_what -> 'name') is distinct from 'string'
    or length(trim(p_what ->> 'name')) not between 1 and 80 or not p_what ?| array['effect', 'condition', 'heal', 'temp']
    or exists (select 1 from jsonb_object_keys(p_what) o where o not in ('name', 'effect', 'condition', 'rounds', 'heal', 'temp', 'die')) then raise exception 'bad_data'; end if;
  foreach k in array array['effect', 'condition'] loop
    if p_what ? k and (jsonb_typeof(p_what -> k) <> 'string' or length(p_what ->> k) not between 1 and 60) then raise exception 'bad_data'; end if;
  end loop;
  foreach k in array array['rounds', 'heal', 'temp', 'die'] loop
    if p_what ? k then
      if jsonb_typeof(p_what -> k) <> 'number' then raise exception 'bad_data'; end if;
      if (p_what ->> k)::numeric not between 1 and 100000 or (p_what ->> k)::numeric % 1 <> 0 then raise exception 'bad_data'; end if;
    end if;
  end loop;
end $$;

-- Cast something on one or more characters in the campaign. p_group is made up by the app, so sending it again after a
-- lost reply does nothing. p_caster is the player's own character, or null for the DM.
create function public.send_casts(p_campaign uuid, p_caster uuid, p_group uuid, p_to jsonb, p_what jsonb, p_concentration boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_c private.characters; v_ids uuid[];
begin
  perform private.check_cast(p_what);
  if p_group is null or jsonb_typeof(p_to) is distinct from 'array' or jsonb_array_length(p_to) not between 1 and 20 then raise exception 'bad_data'; end if;
  if p_caster is null then
    if not private.is_dm(p_campaign, v_me) or p_concentration then raise exception 'not_found'; end if;
  else
    -- held until this is done, so concentration can't end unnoticed in between
    v_c := private.party_character(p_campaign, p_caster, true, p_format);
    if p_concentration and private.concentrating_on(v_c.data) is distinct from p_group::text then raise exception 'cant_concentrate'; end if;
  end if;
  if exists (select 1 from private.casts x where x.group_id = p_group) then return; end if;
  if (select count(distinct m.character_id) from private.campaign_members m where m.campaign_id = p_campaign and p_to ? m.character_id::text) <> jsonb_array_length(p_to) then raise exception 'not_found'; end if;
  delete from private.casts x where x.campaign_id = p_campaign and x.created_at < now() - interval '30 days' and (x.status not in ('waiting', 'applied') or (x.status = 'applied' and not private.lasts(x.what)));
  if (select count(*) from private.casts x where x.campaign_id = p_campaign and x.status = 'waiting') + jsonb_array_length(p_to) > 200 then raise exception 'casts_full'; end if;
  with i as (insert into private.casts (group_id, campaign_id, caster, caster_user, caster_name, target, what, concentration)
    select p_group, p_campaign, p_caster, v_me, coalesce(left(v_c.data ->> 'name', 60), 'The DM'), t.value::uuid, p_what, p_concentration from jsonb_array_elements_text(p_to) t returning id)
  select array_agg(i.id) into v_ids from i;
  perform private.log_event(p_campaign, p_caster, 'cast', trim(p_what ->> 'name') || ' on ' || private.names_of(v_ids)
    || coalesce(': ' || nullif(concat_ws(', ', (p_what ->> 'heal') || ' healing', (p_what ->> 'temp') || ' temporary hit points'), ''), ''));
end $$;

-- The ally's sheet takes a cast (apply), turns it down (decline) or takes it back off (undo). True = go ahead: only
-- one of the player's browsers gets that for apply, and asking again from the same one says the same.
create function public.answer_cast(p_cast uuid, p_answer text, p_device text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_x private.casts;
begin
  select x.* into v_x from private.casts x join private.campaign_members m on m.character_id = x.target where x.id = p_cast and m.user_id = v_me;
  if not found then return false; end if;
  perform 1 from private.characters c where c.id = v_x.target for key share; -- before the cast, the order a save takes them in
  select * into v_x from private.casts x where x.id = p_cast for update;
  if not found then return false; end if;
  if p_answer = 'apply' then
    if v_x.status = 'applied' then return v_x.device is not distinct from p_device; end if;
    if v_x.status <> 'waiting' then return false; end if;
    update private.casts x set status = 'applied', device = left(p_device, 60) where x.id = p_cast;
  elsif p_answer = 'decline' then
    if v_x.status <> 'waiting' then return false; end if;
    update private.casts x set status = 'declined' where x.id = p_cast;
    perform private.log_event(v_x.campaign_id, v_x.target, 'cast', 'Turned down ' || (v_x.what ->> 'name') || ' from ' || v_x.caster_name);
  elsif p_answer = 'undo' then
    if v_x.status not in ('applied', 'over', 'ended') then return false; end if;
    update private.casts x set status = 'undone' where x.id = p_cast;
    perform private.log_event(v_x.campaign_id, v_x.target, 'cast', 'Undid ' || (v_x.what ->> 'name') || ' from ' || v_x.caster_name);
  else raise exception 'bad_data'; end if;
  return true;
end $$;

-- The caster ends a cast, on everyone or on one character. The DM can end anyone's.
create function public.end_casts(p_group uuid, p_target uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_x private.casts; v_ids uuid[];
begin
  select * into v_x from private.casts x where x.group_id = p_group limit 1;
  if not found or (v_x.caster_user is distinct from v_me and not private.is_dm(v_x.campaign_id, v_me)) then raise exception 'not_found'; end if;
  if v_x.caster is not null then perform 1 from private.characters c where c.id = v_x.caster for key share; end if;
  with e as (update private.casts x set status = 'ended' where x.group_id = p_group and (p_target is null or x.target = p_target) and x.status in ('waiting', 'applied') returning x.id)
  select array_agg(e.id) into v_ids from e;
  if v_ids is not null then perform private.log_event(v_x.campaign_id, v_x.caster, 'cast', 'Ended ' || (v_x.what ->> 'name') || ' on ' || private.names_of(v_ids)); end if;
end $$;

-- ---------- what the app fetches ----------

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash,
    'invite', case when c.dm = private.me() then c.invite end,
    'waiting', case when c.dm = private.me() then (select count(*) from private.campaign_homebrew h where h.campaign_id = c.id and h.status = 'waiting') end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('character', m.character_id, 'player', private.name_of(m.user_id), 'mine', m.user_id = private.me(),
        'card', m.card, 'version', ch.version, 'visibility', case when m.user_id = private.me() then m.visibility end,
        'name', left(ch.data ->> 'name', 60), 'folder', m.user_id) order by m.joined_at), '[]')
      from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'character', e.character_id, 'who', e.actor_name, 'mine', e.actor = private.me(), 'about_me', e.subject = private.me(),
        'name', e.character_name, 'kind', e.kind, 'text', e.text, 'data', e.data, 'private', e.private, 'at', e.at) order by e.id desc), '[]')
      from (select * from private.campaign_events x where x.campaign_id = c.id and x.id > coalesce((p_since ->> c.id::text)::bigint, 0)
        and (not x.private or c.dm = private.me() or x.subject = private.me() or x.actor = private.me())
        order by x.id desc limit 200) e),
    -- what waits for this player's characters, and what they have on others
    'casts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'group', x.group_id, 'to', x.target, 'from', x.caster, 'by', x.caster_name, 'what', x.what,
        'concentration', x.concentration, 'status', x.status, 'mine', x.caster_user = private.me()) order by x.created_at, x.id), '[]')
      from private.casts x join private.campaign_members t on t.character_id = x.target
      where x.campaign_id = c.id and ((x.status = 'waiting' and t.user_id = private.me())
        or (x.caster_user = private.me() and (x.status = 'waiting' or (x.status = 'applied' and private.lasts(x.what)))))),
    -- casts a character still has on it that have ended, been undone or no longer exist
    'over', (select coalesce(jsonb_object_agg(o.id, o.ids), '{}') from (
      select ch.id, jsonb_agg(f.id) ids from private.campaign_members m join private.characters ch on ch.id = m.character_id, private.cast_ids(ch.data) f (id)
      where m.campaign_id = c.id and m.user_id = private.me() and not exists (select 1 from private.casts x where x.id::text = f.id and x.target = ch.id and x.status = 'applied')
      group by ch.id) o)
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.send_casts(uuid, uuid, uuid, jsonb, jsonb, boolean, int)', 'public.answer_cast(uuid, text, text)', 'public.end_casts(uuid, uuid)', 'public.party_state(jsonb)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
