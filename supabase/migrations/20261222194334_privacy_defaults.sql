-- Notes, journal, quests, personality traits, organizations and allies start as DM only.

-- Characters already in a campaign joined when notes, journal and quests started as "only me". They stay that way
-- unless their player says otherwise, so nothing written in private is suddenly shown to a DM.
update private.campaign_members set visibility = '{"notes": "me", "journal": "me", "quests": "me"}'::jsonb || visibility;

create or replace function private.section_default(p_section text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_section in ('sheet', 'about', 'possessions', 'coins') then 'all'
    when p_section in ('personality', 'ideals', 'bonds', 'flaws', 'organizations', 'allies', 'enemies', 'backstory', 'other',
      'notes', 'journal', 'quests') then 'dm'
    else 'me' end
$$;
