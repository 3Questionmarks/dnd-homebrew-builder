-- Decks of cards: what a character draws is on its sheet, and a player's pictures for the cards are seen by those they play with.

-- As before, with the cards being drawn and the uses a card gave.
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
      'effectFrom', 'concentratingOn', 'partyTime', 'fight', 'projects', 'restWork',
      'draw', 'usesGiven') then 'sheet'
  end
$$;

-- A player keeps their cards' pictures with their account's settings: data -> cardPictures is {"pics": {card: picture id}, "credit", "link"}.
create function private.card_pictures_of(p_account private.accounts) returns table (card text, img text, file text)
language sql immutable set search_path = '' as $$
  select x.key, x.value, p_account.user_id || '/account/' || (p_account.pictures ->> x.value)
  from jsonb_each_text(case when jsonb_typeof(p_account.data #> '{cardPictures,pics}') = 'object' then p_account.data #> '{cardPictures,pics}' else '{}' end) x
  where p_account.pictures ->> x.value is not null
$$;
create function private.play_together(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.campaigns c where private.in_campaign(c.id, p_a) and private.in_campaign(c.id, p_b)
    and (c.dm = p_b or exists (select 1 from private.campaign_members m where m.campaign_id = c.id and m.user_id = p_b)))
$$;

-- The pictures a campaign's cards have: the DM's, or else those of whoever else in it has some.
create function public.get_card_pictures(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('credit', left(coalesce(a.data #>> '{cardPictures,credit}', ''), 120), 'link', left(coalesce(a.data #>> '{cardPictures,link}', ''), 300),
    'pics', (select jsonb_object_agg(p.card, jsonb_build_object('img', p.img, 'file', p.file)) from private.card_pictures_of(a) p))
  from private.campaigns c join private.accounts a on private.in_campaign(c.id, a.user_id)
  where c.id = p_campaign and private.in_campaign(c.id, private.me()) and exists (select 1 from private.card_pictures_of(a))
  order by a.user_id = c.dm desc, a.user_id limit 1
$$;

-- As before, and those a campaign's cards have are seen by everyone in it.
create or replace function private.may_see_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_file text; v_c private.characters; v_m private.campaign_members; v_seen text;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 then return false; end if;
  if v_dir[2] = 'account' then
    return exists (select 1 from private.accounts a, private.card_pictures_of(a) p where a.user_id::text = v_dir[1] and p.file = p_name and private.play_together(a.user_id, v_me));
  end if;
  if exists (select 1 from private.campaigns c where c.id::text = v_dir[2]) then
    return private.in_campaign(v_dir[2]::uuid, v_me) and (exists (select 1 from private.campaign_bases b where b.campaign_id::text = v_dir[2] and position(p_name in b.data::text) > 0)
      or exists (select 1 from private.campaign_roles r where r.campaign_id::text = v_dir[2] and r.icon ->> 'file' = p_name));
  end if;
  select c.* into v_c from private.characters c where c.id::text = v_dir[2] and c.owner::text = v_dir[1];
  if not found then return false; end if;
  select m.* into v_m from private.campaign_members m where m.character_id = v_c.id;
  if not found or not private.in_campaign(v_m.campaign_id, v_me) then return false; end if;
  v_file := substr(p_name, length(v_dir[1]) + length(v_dir[2]) + 3);
  v_seen := private.redact(v_c.data, v_m.visibility, case when private.is_dm(v_m.campaign_id, v_me) then 'dm' else 'all' end)::text;
  return exists (select 1 from jsonb_each_text(v_c.pictures) p where p.value = v_file and length(p.key) >= 4 and position(p.key in v_seen) > 0);
end $$;

-- As before, with room for the cards' pictures among those that belong to no character.
create or replace function private.may_add_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_used bigint; v_count int; v_max bigint; v_max_count int;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 or v_dir[1] <> v_me::text then return false; end if;
  if v_dir[2] = 'account' then
    v_max := 20971520; v_max_count := 150;
  elsif exists (select 1 from private.characters c where c.id::text = v_dir[2] and c.owner = v_me) then
    v_max := 20971520; v_max_count := 500;
  elsif exists (select 1 from private.campaigns c where c.id::text = v_dir[2] and private.may(c.id, v_me, 'storage')) then
    v_max := 20971520; v_max_count := 200;
  else
    return false;
  end if;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0), count(*) into v_used, v_count
  from storage.objects o
  where o.bucket_id = 'pictures' and o.name like v_dir[1] || '/' || v_dir[2] || '/%';
  return v_used < v_max and v_count < v_max_count;
end $$;

-- The pictures everyone on this site sees, signed in or not, where their campaign and they themselves have none: those of one account.
create table private.site_cards (one boolean primary key default true check (one), owner uuid not null references auth.users (id) on delete cascade);
alter table private.site_cards enable row level security;
revoke all on private.site_cards from public, anon, authenticated;

-- For the project owner, in the SQL editor: select private.share_card_pictures('username');  → everyone sees that player's. null: nobody's
create function private.share_card_pictures(p_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  delete from private.site_cards where true;
  if p_username is null then return; end if;
  select p.user_id into v_id from private.profiles p where lower(p.username) = lower(p_username);
  if v_id is null then raise exception 'not_found'; end if;
  insert into private.site_cards (owner) values (v_id);
end $$;

create function public.get_site_cards() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('credit', left(coalesce(a.data #>> '{cardPictures,credit}', ''), 120), 'link', left(coalesce(a.data #>> '{cardPictures,link}', ''), 300),
    'pics', coalesce((select jsonb_object_agg(p.card, jsonb_build_object('img', p.img, 'file', p.file)) from private.card_pictures_of(a) p), '{}'))
  from private.site_cards s join private.accounts a on a.user_id = s.owner
$$;
-- In public, as visitors who aren't signed in can't use the private schema.
create function public.is_site_card(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.site_cards s join private.accounts a on a.user_id = s.owner, private.card_pictures_of(a) p where p.file = p_name)
$$;
create policy "site cards: see" on storage.objects for select to anon, authenticated using (bucket_id = 'pictures' and public.is_site_card(name));

revoke all on function private.share_card_pictures(text) from public, anon, authenticated;
revoke all on function public.get_site_cards(), public.is_site_card(text) from public;
grant execute on function public.get_site_cards(), public.is_site_card(text) to anon, authenticated;
revoke all on function private.card_pictures_of(private.accounts), private.play_together(uuid, uuid) from public, anon, authenticated;
revoke all on function public.get_card_pictures(uuid) from public, anon;
grant execute on function public.get_card_pictures(uuid) to authenticated;
