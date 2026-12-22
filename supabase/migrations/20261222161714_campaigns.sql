-- Campaigns: a DM, their rules and homebrew, the characters in the party, and what each player lets the others see.
-- As before, the app only calls functions in `public`. A character's hidden sections are taken out here, in the
-- database, so they're never sent to someone who shouldn't have them.

-- ---------- tables ----------

create table private.campaigns (
  id uuid primary key default gen_random_uuid(),
  dm uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  invite text not null unique,
  rules jsonb not null default '{"values": {}, "required": []}',
  version bigint not null default 1,             -- goes up when the name, rules or approved homebrew change
  created_at timestamptz not null default now()
);
create index campaigns_dm on private.campaigns (dm);

create table private.campaign_members (
  character_id uuid primary key references private.characters (id) on delete cascade, -- so one campaign at a time
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  visibility jsonb not null default '{}',        -- section -> all | dm | me; missing = private.section_default
  card jsonb,                                    -- HP, AC and so on, worked out by the player's sheet
  rules jsonb,                                   -- the player's standard rules, which their sheet falls back on
  card_version bigint not null default 0,
  joined_at timestamptz not null default now()
);
create index campaign_members_campaign on private.campaign_members (campaign_id);
create index campaign_members_user on private.campaign_members (user_id);

create table private.campaign_homebrew (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  author uuid references auth.users (id) on delete set null,
  author_name text not null,
  key text not null,                             -- kind:id, which is what clashes
  kind text not null,
  name text not null,
  text text not null,                            -- as last sent in
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
  approved_text text,                            -- what the campaign uses; stays while a change waits
  note text not null default '',
  updated_at timestamptz not null default now(),
  unique (campaign_id, author, key)
);

create table private.campaign_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  character_id uuid references private.characters (id) on delete set null,
  subject uuid references auth.users (id) on delete cascade,  -- whose character it's about
  actor uuid references auth.users (id) on delete set null,
  actor_name text not null,
  character_name text,
  kind text not null,
  text text not null,
  data jsonb,
  private boolean not null default false,        -- only the player it's about and the DM
  at timestamptz not null default now()
);
create index campaign_events_campaign on private.campaign_events (campaign_id, id desc);

alter table private.campaigns enable row level security;
alter table private.campaign_members enable row level security;
alter table private.campaign_homebrew enable row level security;
alter table private.campaign_events enable row level security;

-- the version of the last save the DM made, so the player's sheet knows whose change it's getting
alter table private.characters add column dm_version bigint not null default 0;

create or replace function private.character_json(c private.characters) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'data', c.data, 'history', c.history, 'pictures', c.pictures,
    'format', c.format, 'version', c.version, 'updated_at', c.updated_at, 'dm_version', c.dm_version)
$$;

-- ---------- who's who ----------

create function private.name_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.username from private.profiles p where p.user_id = p_user), 'Someone')
$$;

create function private.is_dm(p_campaign uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.campaigns c where c.id = p_campaign and c.dm = p_user)
$$;

create function private.in_campaign(p_campaign uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_dm(p_campaign, p_user)
    or exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = p_user)
$$;

create function private.need_dm(p_campaign uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if not private.is_dm(p_campaign, v_me) then raise exception 'not_found'; end if;
  return v_me;
end $$;

-- ---------- what others may see ----------

-- The section each saved field belongs to. A field that isn't listed belongs to none and is shown to nobody else,
-- so anything new in the app stays hidden until it's added here. tests/campaignDb.test.ts checks the list.
create function private.section_of(p_path text) returns text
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
      'inspirationDie', 'attackOverrides', 'resourceMax', 'twoHanded') then 'sheet'
  end
$$;

create function private.section_default(p_section text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_section in ('sheet', 'about', 'personality', 'organizations', 'allies', 'possessions', 'coins') then 'all'
    when p_section in ('ideals', 'bonds', 'flaws', 'enemies', 'backstory', 'other') then 'dm'
    else 'me' end
$$;

-- p_who: dm | all
create function private.shows(p_visibility jsonb, p_path text, p_who text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when private.section_of(p_path) is null then false
    when private.section_of(p_path) = 'sheet' then true
    else case coalesce(p_visibility ->> private.section_of(p_path), private.section_default(private.section_of(p_path)))
      when 'all' then true when 'dm' then p_who = 'dm' else false end end
$$;

create function private.redact(p_data jsonb, p_visibility jsonb, p_who text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, case
      when e.key = 'details' then (select coalesce(jsonb_object_agg(d.key, d.value), '{}')
        from jsonb_each(case when jsonb_typeof(e.value) = 'object' then e.value else '{}' end) d
        where private.shows(p_visibility, 'details.' || d.key, p_who))
      -- how someone likes their own screen to look is nobody else's business
      when e.key = 'settings' and jsonb_typeof(e.value) = 'object' then e.value - array['sheetBackground', 'themeColors', 'abilityColors', 'speedColors', 'armorColors', 'historyColors', 'damageColors']
      else e.value end), '{}')
  from jsonb_each(p_data) e where e.key = 'details' or private.shows(p_visibility, e.key, p_who)
$$;

-- A picture may be seen by whoever can see the section it's in.
create function private.may_see_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_file text; v_c private.characters; v_m private.campaign_members; v_seen text;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 or v_dir[2] = 'account' then return false; end if;
  select c.* into v_c from private.characters c where c.id::text = v_dir[2] and c.owner::text = v_dir[1];
  if not found then return false; end if;
  select m.* into v_m from private.campaign_members m where m.character_id = v_c.id;
  if not found or not private.in_campaign(v_m.campaign_id, v_me) then return false; end if;
  v_file := substr(p_name, length(v_dir[1]) + length(v_dir[2]) + 3);
  v_seen := private.redact(v_c.data, v_m.visibility, case when private.is_dm(v_m.campaign_id, v_me) then 'dm' else 'all' end)::text;
  return exists (select 1 from jsonb_each_text(v_c.pictures) p where p.value = v_file and length(p.key) >= 4 and position(p.key in v_seen) > 0);
end $$;
create policy "party pictures: see" on storage.objects for select to authenticated
  using (bucket_id = 'pictures' and private.may_see_picture(name));

-- ---------- history ----------

create function private.log_event(p_campaign uuid, p_character uuid, p_kind text, p_text text, p_private boolean default false, p_data jsonb default null, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := auth.uid();
begin
  insert into private.campaign_events (campaign_id, character_id, subject, actor, actor_name, character_name, kind, text, private, data, at)
  values (p_campaign, p_character, (select c.owner from private.characters c where c.id = p_character), v_me, private.name_of(v_me),
    (select left(c.data ->> 'name', 60) from private.characters c where c.id = p_character), p_kind, left(p_text, 300), p_private, p_data, p_at);
  delete from private.campaign_events e where e.campaign_id = p_campaign and e.id < (
    select min(k.id) from (select x.id from private.campaign_events x where x.campaign_id = p_campaign order by x.id desc limit 500) k);
end $$;

-- ---------- live updates ----------

-- Tells everyone in the campaign that something changed (not what), so their page fetches what they may see.
-- Without Supabase's live service, pages find out on their next check.
create function private.nudge() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if tg_table_name = 'campaigns' then v_id := new.id;
  elsif tg_op = 'DELETE' then v_id := old.campaign_id;
  else v_id := new.campaign_id; end if;
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1, $2, $3, true)' using '{}'::jsonb, 'changed', 'campaign:' || v_id;
    exception when others then null; -- a save must never fail because of this
    end;
  end if;
  return null;
end $$;
create trigger nudge after update on private.campaigns for each row execute function private.nudge();
create trigger nudge after insert or update or delete on private.campaign_members for each row execute function private.nudge();
create trigger nudge after insert or update or delete on private.campaign_homebrew for each row execute function private.nudge();
create trigger nudge after insert on private.campaign_events for each row execute function private.nudge();

create function private.may_listen(p_topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_topic !~ '^campaign:[0-9a-f-]{36}$' then return false; end if;
  return private.in_campaign(substr(p_topic, 10)::uuid, auth.uid());
end $$;
do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'create policy "campaign: listen" on realtime.messages for select to authenticated using (private.may_listen((select realtime.topic())))';
  end if;
end $$;

-- ---------- campaigns ----------

create function private.invite_code() returns text
language plpgsql volatile set search_path = '' as $$
declare v text := ''; v_letters text := 'abcdefghjkmnpqrstuvwxyz23456789'; v_bytes bytea := extensions.gen_random_bytes(48); i int := 0;
begin
  while length(v) < 10 loop
    if get_byte(v_bytes, i) < 248 then v := v || substr(v_letters, get_byte(v_bytes, i) % 31 + 1, 1); end if;
    i := i + 1;
  end loop;
  return v;
end $$;

create function public.create_campaign(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_id uuid;
begin
  if (select count(*) from private.campaigns c where c.dm = v_me) >= 10 then raise exception 'too_many_campaigns'; end if;
  insert into private.campaigns (dm, name, invite) values (v_me, trim(p_name), private.invite_code()) returning id into v_id;
  return v_id;
end $$;

create function public.update_campaign(p_id uuid, p_name text, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old private.campaigns;
begin
  perform private.need_dm(p_id);
  if octet_length(p_rules::text) > 200000 or jsonb_typeof(p_rules -> 'values') is distinct from 'object' or jsonb_typeof(p_rules -> 'required') is distinct from 'array' then raise exception 'bad_data'; end if;
  select * into v_old from private.campaigns c where c.id = p_id for update;
  update private.campaigns c set name = trim(p_name), rules = p_rules, version = c.version + 1 where c.id = p_id;
  if v_old.rules <> p_rules then perform private.log_event(p_id, null, 'rules', 'Changed the campaign rules'); end if;
end $$;

create function public.new_invite(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := private.invite_code();
begin
  perform private.need_dm(p_id);
  update private.campaigns c set invite = v where c.id = p_id;
  return v;
end $$;

create function public.delete_campaign(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_id);
  delete from private.campaigns c where c.id = p_id;
end $$;

-- What the join page shows before someone joins.
create function public.find_campaign(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'mine', c.dm = private.me())
  from private.campaigns c where c.invite = lower(trim(p_code)) and private.me() is not null
$$;

create function public.join_campaign(p_code text, p_character uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_c private.campaigns;
begin
  select * into v_c from private.campaigns c where c.invite = lower(trim(p_code)) for update;
  if not found then raise exception 'bad_invite'; end if;
  if not exists (select 1 from private.characters c where c.id = p_character and c.owner = v_me) then raise exception 'not_found'; end if;
  if exists (select 1 from private.campaign_members m where m.character_id = p_character) then raise exception 'already_in_campaign'; end if;
  if (select count(*) from private.campaign_members m where m.campaign_id = v_c.id) >= 20 then raise exception 'campaign_full'; end if;
  insert into private.campaign_members (character_id, campaign_id, user_id) values (p_character, v_c.id, v_me);
  perform private.log_event(v_c.id, p_character, 'join', 'Joined the campaign');
  return v_c.id;
end $$;

-- The player takes their character out, or the DM removes it. The character itself isn't touched.
create function public.leave_campaign(p_character uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_m private.campaign_members;
begin
  select * into v_m from private.campaign_members m where m.character_id = p_character;
  if not found then return; end if;
  if v_m.user_id <> v_me and not private.is_dm(v_m.campaign_id, v_me) then raise exception 'not_found'; end if;
  perform private.log_event(v_m.campaign_id, p_character, 'leave', case when v_m.user_id = v_me then 'Left the campaign' else 'Was removed from the campaign' end);
  delete from private.campaign_members m where m.character_id = p_character;
end $$;

create function public.set_visibility(p_character uuid, p_visibility jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_visibility) <> 'object' or exists (select 1 from jsonb_each_text(p_visibility) v where v.value not in ('all', 'dm', 'me') or length(v.key) > 30)
    or (select count(*) from jsonb_object_keys(p_visibility)) > 50 then raise exception 'bad_data'; end if;
  update private.campaign_members m set visibility = p_visibility where m.character_id = p_character and m.user_id = private.me();
  if not found then raise exception 'not_found'; end if;
end $$;

-- The party card. An older sheet's card never replaces a newer one's.
create function public.publish_card(p_character uuid, p_version bigint, p_card jsonb, p_rules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_m private.campaign_members;
begin
  if octet_length(p_card::text) > 20000 or octet_length(coalesce(p_rules, '{}')::text) > 200000 then raise exception 'too_big'; end if;
  select * into v_m from private.campaign_members m where m.character_id = p_character for update;
  if not found or (v_m.user_id <> v_me and not private.is_dm(v_m.campaign_id, v_me)) then raise exception 'not_found'; end if;
  update private.campaign_members m set card = p_card, card_version = p_version,
    -- the standard rules are the player's: only their own app knows them
    rules = case when v_m.user_id = v_me then p_rules else m.rules end
  where m.character_id = p_character and m.card_version <= p_version;
end $$;

-- Everything that changes often, for each of the player's campaigns. p_since: campaign id -> last history entry seen.
create function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version,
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
        order by x.id desc limit 200) e)
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- The rules and homebrew, fetched when `version` says they changed. Homebrew still waiting goes only to its author and the DM.
create function public.get_campaign(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'rules', c.rules, 'version', c.version,
    'homebrew', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'key', h.key, 'kind', h.kind, 'name', h.name, 'author', h.author_name, 'mine', h.author = private.me(),
        'status', h.status, 'note', h.note, 'approved', h.approved_text,
        'text', case when h.author = private.me() or c.dm = private.me() then h.text end) order by h.updated_at), '[]')
      from private.campaign_homebrew h where h.campaign_id = c.id
        and (h.approved_text is not null or h.author = private.me() or c.dm = private.me())))
  from private.campaigns c where c.id = p_id and private.in_campaign(c.id, private.me())
$$;

-- ---------- sheets ----------

create function public.get_party_sheet(p_character uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_c private.characters; v_m private.campaign_members; v_dm boolean; v_data jsonb;
begin
  select * into v_m from private.campaign_members m where m.character_id = p_character;
  if not found or not private.in_campaign(v_m.campaign_id, v_me) then return null; end if;
  select * into v_c from private.characters c where c.id = p_character;
  v_dm := private.is_dm(v_m.campaign_id, v_me);
  v_data := private.redact(v_c.data, v_m.visibility, case when v_dm then 'dm' else 'all' end);
  return jsonb_build_object('data', v_data, 'version', v_c.version, 'format', v_c.format, 'rules', v_m.rules, 'campaign', v_m.campaign_id,
    'hidden', (select coalesce(jsonb_agg(s), '[]') from unnest(array['about', 'personality', 'ideals', 'bonds', 'flaws', 'organizations', 'allies', 'enemies',
        'backstory', 'other', 'possessions', 'coins', 'notes', 'journal', 'quests']) s
      where not (case coalesce(v_m.visibility ->> s, private.section_default(s)) when 'all' then true when 'dm' then v_dm else false end)),
    'player', private.name_of(v_m.user_id), 'owner', v_m.user_id, 'can_edit', v_dm,
    'pictures', (select coalesce(jsonb_object_agg(p.key, p.value), '{}') from jsonb_each_text(v_c.pictures) p where length(p.key) >= 4 and position(p.key in v_data::text) > 0));
end $$;

-- The DM's edit: only the fields that changed, and only if nobody saved since p_base. `details` and `settings` are
-- changed field by field. Sections set to "only me" can't be changed, just as they can't be seen.
create function public.edit_party_sheet(p_character uuid, p_base bigint, p_set jsonb, p_unset text[], p_summary text, p_format int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.me(); v_c private.characters; v_m private.campaign_members; v_data jsonb; v_all boolean := true;
  v_path text; v_value jsonb; v_parts text[];
begin
  select * into v_m from private.campaign_members m where m.character_id = p_character;
  if not found or not private.is_dm(v_m.campaign_id, v_me) then raise exception 'not_found'; end if;
  select * into v_c from private.characters c where c.id = p_character for update;
  if v_c.format > p_format then return jsonb_build_object('newer_format', true); end if;
  if v_c.version <> p_base then return jsonb_build_object('conflict', true); end if;
  v_data := v_c.data;
  for v_path, v_value in
    select s.key, s.value from jsonb_each(p_set) s
    union all select u, null from unnest(coalesce(p_unset, '{}')) u
  loop
    v_parts := string_to_array(v_path, '.');
    if v_parts[1] in ('details', 'settings') then
      if array_length(v_parts, 1) <> 2 then raise exception 'bad_data'; end if;
    else
      v_parts := array[v_path];
    end if;
    if v_path in ('ownRules', 'ownDisplay') or not private.shows(v_m.visibility, case when v_parts[1] = 'settings' then 'settings' else v_path end, 'dm') then
      raise exception 'not_allowed';
    end if;
    v_all := v_all and private.shows(v_m.visibility, case when v_parts[1] = 'settings' then 'settings' else v_path end, 'all');
    if v_value is null then
      v_data := v_data #- v_parts;
    else
      if array_length(v_parts, 1) = 2 and jsonb_typeof(v_data -> v_parts[1]) is distinct from 'object' then
        v_data := jsonb_set(v_data, v_parts[1:1], '{}');
      end if;
      v_data := jsonb_set(v_data, v_parts, v_value);
    end if;
  end loop;
  perform private.check_size(v_data, v_c.history, v_c.pictures);
  if v_data = v_c.data then return jsonb_build_object('version', v_c.version); end if;
  -- the version from before the DM's changes, once per run of them
  if not exists (select 1 from private.character_versions v where v.character_id = p_character and v.reason = 'dm' and v.saved_at > now() - interval '10 minutes') then
    perform private.add_version(p_character, v_c.data, v_c.pictures, v_c.format, 'dm');
  end if;
  update private.characters c set data = v_data, version = c.version + 1, dm_version = c.version + 1, updated_at = now()
  where c.id = p_character returning c.* into v_c;
  perform private.log_event(v_m.campaign_id, p_character, 'dm', coalesce(nullif(trim(p_summary), ''), 'Changed the sheet'), not v_all);
  return jsonb_build_object('version', v_c.version);
end $$;

-- A player's own history entries, for the party's history. Kinds the database writes itself can't be sent.
-- The DM can share rolls of their own (p_character null).
create function public.add_events(p_campaign uuid, p_character uuid, p_events jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_e jsonb; v_at timestamptz;
begin
  if p_character is null then perform private.need_dm(p_campaign);
  elsif not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.campaign_id = p_campaign and m.user_id = v_me) then raise exception 'not_found'; end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 100 or octet_length(p_events::text) > 200000 then raise exception 'too_big'; end if;
  for v_e in select value from jsonb_array_elements(p_events) loop
    if (v_e ->> 'kind') not in ('damage', 'heal', 'temp', 'death', 'add', 'remove', 'roll') or v_e ->> 'kind' is null then raise exception 'bad_data'; end if;
    v_at := to_timestamp((v_e ->> 'time')::double precision / 1000);
    if v_at > now() or v_at < now() - interval '30 days' then v_at := now(); end if;
    perform private.log_event(p_campaign, p_character, v_e ->> 'kind', coalesce(v_e ->> 'text', ''), false, jsonb_strip_nulls(jsonb_build_object('result', v_e -> 'result', 'detail', left(v_e ->> 'detail', 1000))), v_at);
  end loop;
end $$;

-- ---------- homebrew ----------

-- Send one entry in for the DM to approve. The DM's own goes straight in.
create function public.submit_homebrew(p_campaign uuid, p_key text, p_kind text, p_name text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_dm boolean := private.is_dm(p_campaign, v_me); v_id uuid;
begin
  if not private.in_campaign(p_campaign, v_me) then raise exception 'not_found'; end if;
  if octet_length(p_text) > 100000 or length(p_key) > 200 or length(p_name) not between 1 and 120
    or p_kind not in ('class', 'subclass', 'species', 'background', 'feat', 'item', 'rules', 'glossary') then raise exception 'bad_data'; end if;
  if (select count(*) from private.campaign_homebrew h where h.campaign_id = p_campaign) >= 300 then raise exception 'too_much_homebrew'; end if;
  insert into private.campaign_homebrew as h (campaign_id, author, author_name, key, kind, name, text)
  values (p_campaign, v_me, private.name_of(v_me), p_key, p_kind, p_name, p_text)
  on conflict (campaign_id, author, key) do update set text = excluded.text, name = excluded.name, status = 'waiting', note = '', updated_at = now()
  returning h.id into v_id;
  if v_dm then perform public.decide_homebrew(v_id, true, '');
  else perform private.log_event(p_campaign, null, 'homebrew', 'Sent in homebrew: ' || p_name, true); end if;
end $$;

-- Approving one that has the same key as another in use replaces that one: the DM is shown the clash first.
create function public.decide_homebrew(p_id uuid, p_ok boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_h private.campaign_homebrew;
begin
  select * into v_h from private.campaign_homebrew h where h.id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform private.need_dm(v_h.campaign_id);
  if p_ok then
    update private.campaign_homebrew h set status = 'declined', approved_text = null, note = 'Replaced by ' || v_h.author_name || '''s version'
    where h.campaign_id = v_h.campaign_id and h.key = v_h.key and h.id <> p_id and h.approved_text is not null;
  end if;
  update private.campaign_homebrew h set status = case when p_ok then 'approved' else 'declined' end,
    approved_text = case when p_ok then h.text else h.approved_text end, note = left(coalesce(p_note, ''), 500), updated_at = now() where h.id = p_id;
  update private.campaigns c set version = c.version + 1 where c.id = v_h.campaign_id;
  insert into private.campaign_events (campaign_id, subject, actor, actor_name, kind, text, private)
  values (v_h.campaign_id, v_h.author, auth.uid(), private.name_of(auth.uid()), 'homebrew', (case when p_ok then 'Added homebrew: ' else 'Declined homebrew: ' end) || v_h.name, not p_ok);
end $$;

-- The author withdraws one that isn't in use, or the DM takes any out.
create function public.remove_homebrew(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_h private.campaign_homebrew;
begin
  select * into v_h from private.campaign_homebrew h where h.id = p_id;
  if not found then return; end if;
  if private.is_dm(v_h.campaign_id, v_me) then
    delete from private.campaign_homebrew h where h.id = p_id;
    if v_h.approved_text is not null then
      update private.campaigns c set version = c.version + 1 where c.id = v_h.campaign_id;
      perform private.log_event(v_h.campaign_id, null, 'homebrew', 'Took out homebrew: ' || v_h.name);
    end if;
  elsif v_h.author = v_me then
    if v_h.approved_text is null then delete from private.campaign_homebrew h where h.id = p_id;
    else update private.campaign_homebrew h set text = h.approved_text, status = 'approved', note = '' where h.id = p_id; end if;
  else raise exception 'not_found'; end if;
end $$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
-- the policies on pictures and live updates run as the player
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;

do $$ declare f regprocedure; begin
  foreach f in array array[
    'public.create_campaign(text)', 'public.update_campaign(uuid, text, jsonb)', 'public.new_invite(uuid)', 'public.delete_campaign(uuid)',
    'public.find_campaign(text)', 'public.join_campaign(text, uuid)', 'public.leave_campaign(uuid)', 'public.set_visibility(uuid, jsonb)',
    'public.publish_card(uuid, bigint, jsonb, jsonb)', 'public.party_state(jsonb)', 'public.get_campaign(uuid)', 'public.get_party_sheet(uuid)',
    'public.edit_party_sheet(uuid, bigint, jsonb, text[], text, int)', 'public.add_events(uuid, uuid, jsonb)',
    'public.submit_homebrew(uuid, text, text, text, text)', 'public.decide_homebrew(uuid, boolean, text)', 'public.remove_homebrew(uuid)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
