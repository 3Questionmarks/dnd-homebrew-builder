-- Decks of cards: what a character draws is on its sheet, and a player's own pictures for the cards have room online.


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
