-- Someone joining is told first if the campaign has party quests, because their character's own main and side quests go.
create or replace function public.find_campaign(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'mine', c.dm = private.me(), 'party_quests', coalesce(c.settings ->> 'questShare', 'party') = 'party')
  from private.campaigns c where c.invite = lower(trim(p_code)) and private.me() is not null
$$;
