-- Lets the DM look at their campaign as one of its players would. It only reads, and changes nothing that's there.

-- DM only: for each character, who may see each section ('all', 'dm' or 'me'), so the app can hide from the DM's screen
-- what the player they're viewing as couldn't see. It says nothing about what's in a section.
create function public.party_visibility(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign);
  return (select coalesce(jsonb_object_agg(m.character_id, (
      select jsonb_object_agg(s, coalesce(m.visibility ->> s, private.section_default(s)))
      from unnest(array['about', 'personality', 'ideals', 'bonds', 'flaws', 'organizations', 'allies', 'enemies',
        'backstory', 'other', 'possessions', 'coins', 'notes', 'journal', 'quests']) s)), '{}')
    from private.campaign_members m where m.campaign_id = p_campaign);
end $$;

revoke all on function public.party_visibility(uuid) from public, anon;
grant execute on function public.party_visibility(uuid) to authenticated;
