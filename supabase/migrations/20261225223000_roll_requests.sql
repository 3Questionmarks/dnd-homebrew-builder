-- The DM asks characters for a check or a saving throw. Each player answers with their total, and those who fail can be
-- due damage or a condition, which they only find out about once they've rolled.

create table private.roll_asks (
  id uuid primary key,                           -- made up by the app, so sending it again after a lost reply does nothing
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  kind text not null check (kind in ('save', 'check')),
  what jsonb not null,                           -- what can be rolled for it: [{"key": "save.dex", "name": "Dexterity save"}]
  note text not null default '',
  mode text not null default 'normal' check (mode in ('normal', 'advantage', 'disadvantage')),
  dc int check (dc between 1 and 99),
  show_dc boolean not null default false,
  damage jsonb,                                  -- [{"amount": 28, "type": "fire"}], already rolled
  half boolean not null default false,           -- a success takes half, rather than none
  conditions jsonb,                              -- what a failure gives: [{"id": "poisoned", "name": "Poisoned"}]
  created_at timestamptz not null default clock_timestamp()
);
create index roll_asks_campaign on private.roll_asks (campaign_id);
alter table private.roll_asks enable row level security;
create trigger nudge after insert or update or delete on private.roll_asks for each row execute function private.nudge();

create table private.roll_answers (
  ask_id uuid not null references private.roll_asks (id) on delete cascade,
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  character_id uuid not null references private.campaign_members (character_id) on delete cascade,
  state text not null default 'asked' check (state in ('asked', 'rolled', 'skipped')),
  what text,                                     -- which of them was rolled
  total int,
  "natural" int,
  fails boolean not null default false,          -- it fails whatever the total
  took int,                                      -- the damage they took in the end; null until that's settled
  got text,                                      -- the conditions they got, in words
  primary key (ask_id, character_id)
);
create index roll_answers_character on private.roll_answers (character_id);
create index roll_answers_campaign on private.roll_answers (campaign_id);
alter table private.roll_answers enable row level security;
create trigger nudge after insert or update or delete on private.roll_answers for each row execute function private.nudge();

-- p_ask: {kind, what, note, mode, dc, show_dc, damage, half, conditions}. p_to: the characters asked.
create function public.ask_roll(p_campaign uuid, p_id uuid, p_ask jsonb, p_to jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_dc int := (p_ask ->> 'dc')::int; v_damage jsonb := nullif(p_ask -> 'damage', 'null'); v_conds jsonb := nullif(p_ask -> 'conditions', 'null'); v_n int;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if exists (select 1 from private.roll_asks a where a.id = p_id) then return; end if;
  if jsonb_typeof(p_ask -> 'what') is distinct from 'array' or jsonb_array_length(p_ask -> 'what') not between 1 and 6 or jsonb_typeof(p_to) is distinct from 'array' then raise exception 'bad_data'; end if;
  for v in select value from jsonb_array_elements(p_ask -> 'what') loop
    if coalesce(v ->> 'key', '') !~ '^(save|check|skill|tool)[.].' or length(v ->> 'key') > 100 or coalesce(v ->> 'name', '') = '' or length(v ->> 'name') > 100 then raise exception 'bad_data'; end if;
  end loop;
  if v_damage is not null then
    -- without a DC nobody can be said to have failed
    if v_dc is null or jsonb_typeof(v_damage) <> 'array' or jsonb_array_length(v_damage) not between 1 and 10 then raise exception 'bad_data'; end if;
    for v in select value from jsonb_array_elements(v_damage) loop
      if jsonb_typeof(v -> 'amount') is distinct from 'number' or (v ->> 'amount')::numeric not between 0 and 99999 or length(v ->> 'type') > 60 then raise exception 'bad_data'; end if;
    end loop;
  end if;
  if v_conds is not null then
    if v_dc is null or jsonb_typeof(v_conds) <> 'array' or jsonb_array_length(v_conds) not between 1 and 5 then raise exception 'bad_data'; end if;
    for v in select value from jsonb_array_elements(v_conds) loop
      if coalesce(v ->> 'id', '') = '' or length(v ->> 'id') > 80 or coalesce(v ->> 'name', '') = '' or length(v ->> 'name') > 80 then raise exception 'bad_data'; end if;
    end loop;
  end if;
  insert into private.roll_asks (id, campaign_id, kind, what, note, mode, dc, show_dc, damage, half, conditions) values (p_id, p_campaign, p_ask ->> 'kind',
    (select jsonb_agg(jsonb_build_object('key', x ->> 'key', 'name', x ->> 'name')) from jsonb_array_elements(p_ask -> 'what') x), left(coalesce(p_ask ->> 'note', ''), 100), coalesce(p_ask ->> 'mode', 'normal'),
    v_dc, coalesce((p_ask ->> 'show_dc')::boolean, false), v_damage, coalesce((p_ask ->> 'half')::boolean, false),
    (select jsonb_agg(jsonb_build_object('id', x ->> 'id', 'name', x ->> 'name')) from jsonb_array_elements(v_conds) x));
  insert into private.roll_answers (ask_id, campaign_id, character_id)
    select p_id, p_campaign, m.character_id from private.campaign_members m where m.campaign_id = p_campaign and p_to ? m.character_id::text;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_found'; end if;
  -- the oldest make room
  delete from private.roll_asks a where a.campaign_id = p_campaign and a.id not in (select k.id from private.roll_asks k where k.campaign_id = p_campaign order by k.created_at desc limit 20);
end $$;

-- A character's answer: {state: rolled, what, total, natural, fails}, or {state: skipped}. Its player can change it
-- until the damage is settled, such as by rerolling. The DM can put in a total too.
create function public.answer_roll(p_ask uuid, p_character uuid, p_answer jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_a private.roll_answers; v_rolled boolean := p_answer ->> 'state' = 'rolled';
begin
  select a.* into v_a from private.roll_answers a join private.campaign_members m on m.character_id = a.character_id
    where a.ask_id = p_ask and a.character_id = p_character and (m.user_id = v_me or private.is_dm(a.campaign_id, v_me)) for update of a;
  if not found then raise exception 'not_found'; end if;
  if v_a.took is not null then raise exception 'roll_settled'; end if;
  if p_answer ->> 'state' is null or p_answer ->> 'state' not in ('rolled', 'skipped') or (v_rolled and (jsonb_typeof(p_answer -> 'total') is distinct from 'number'
    or not exists (select 1 from private.roll_asks k where k.id = p_ask and k.what @> jsonb_build_array(jsonb_build_object('key', p_answer ->> 'what'))))) then raise exception 'bad_data'; end if;
  update private.roll_answers a set state = p_answer ->> 'state', what = case when v_rolled then p_answer ->> 'what' end, total = case when v_rolled then (p_answer ->> 'total')::int end,
    "natural" = case when v_rolled then (p_answer ->> 'natural')::int end, fails = v_rolled and coalesce((p_answer ->> 'fails')::boolean, false) where a.ask_id = p_ask and a.character_id = p_character;
end $$;

-- Their player has dealt with what it brings: the damage they took, and the conditions they got. Only the first one counts, so it isn't taken twice: false for any after that.
create function public.settle_roll(p_ask uuid, p_character uuid, p_took int, p_got text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if p_took is null or p_took not between 0 and 999999 then raise exception 'bad_data'; end if;
  update private.roll_answers a set took = p_took, got = left(nullif(p_got, ''), 300) where a.ask_id = p_ask and a.character_id = p_character and a.state = 'rolled' and a.took is null
    and exists (select 1 from private.campaign_members m where m.character_id = p_character and m.user_id = v_me);
  return found;
end $$;

create function public.clear_roll(p_ask uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_campaign uuid := (select a.campaign_id from private.roll_asks a where a.id = p_ask);
begin
  if v_campaign is null then return; end if;
  perform private.need_dm(v_campaign);
  delete from private.roll_asks a where a.id = p_ask;
end $$;

-- What a campaign's DM or player gets: the DM everything, a player only their own characters' part, with a hidden DC and
-- what a failure brings left out until there's something to say about them.
create function private.checks_for(p_campaign uuid, p_dm boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'what', k.what, 'note', k.note, 'mode', k.mode, 'show_dc', k.show_dc, 'answers', w.answers)
    || case when p_dm or k.show_dc then jsonb_build_object('dc', k.dc) else '{}' end
    || case when p_dm then jsonb_build_object('damage', k.damage, 'half', k.half, 'conditions', k.conditions) else '{}' end order by k.created_at, k.id), '[]')
  from private.roll_asks k cross join lateral (
    select jsonb_agg(jsonb_build_object('character', a.character_id, 'state', a.state, 'what', a.what, 'total', a.total, 'natural', a."natural", 'took', a.took, 'got', a.got)
      || case when a.state = 'rolled' and k.dc is not null and (p_dm or k.show_dc or k.damage is not null or k.conditions is not null) then jsonb_build_object('passed', not a.fails and a.total >= k.dc) else '{}' end
      || case when a.state = 'rolled' and k.damage is not null and (k.half or a.fails or a.total < k.dc) then jsonb_build_object('due', k.damage, 'half', k.half) else '{}' end
      || case when a.state = 'rolled' and k.conditions is not null and (a.fails or a.total < k.dc) then jsonb_build_object('conditions', k.conditions) else '{}' end order by m.joined_at) answers
    from private.roll_answers a join private.campaign_members m on m.character_id = a.character_id where a.ask_id = k.id and (p_dm or m.user_id = private.me())) w
  where k.campaign_id = p_campaign and (p_dm or w.answers is not null)
$$;

-- ---------- what the app fetches ----------

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests, 'settings', c.settings, 'roll_to', true, 'notes', case when c.dm = private.me() then c.notes end,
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
        'name', e.character_name, 'kind', e.kind, 'text', e.text, 'data', e.data, 'private', e.private, 'shown_to', e.shown_to, 'at', e.at) order by e.id desc), '[]')
      from (select * from private.campaign_events x where x.campaign_id = c.id and x.id > coalesce((p_since ->> c.id::text)::bigint, 0)
        and (not x.private or c.dm = private.me() or x.subject = private.me() or x.actor = private.me() or private.me() = any (x.shown_to))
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
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'from', g.giver, 'to', g.target, 'items', g.items, 'coins', g.coins, 'name', g.name, 'carry', g.carry, 'party', g.party, 'quest', g.quest) order by g.created_at, g.id), '[]')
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
          from private.rest_answers a join private.campaign_members m on m.character_id = a.character_id where a.rest_id = r.id)) order by r.created_at), '[]') from private.party_rests r where r.campaign_id = c.id),
    'fights', private.fights_for(c.id),
    'checks', private.checks_for(c.id, c.dm = private.me())
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.ask_roll(uuid, uuid, jsonb, jsonb)', 'public.answer_roll(uuid, uuid, jsonb)', 'public.settle_roll(uuid, uuid, int, text)', 'public.clear_roll(uuid)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
