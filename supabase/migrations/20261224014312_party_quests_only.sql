-- Someone joining is told first if the campaign has party quests, because their character's own main and side quests go.
create or replace function public.find_campaign(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'mine', c.dm = private.me(), 'party_quests', coalesce(c.settings ->> 'questShare', 'party') = 'party')
  from private.campaigns c where c.invite = lower(trim(p_code)) and private.me() is not null
$$;

-- As before, and `split` = the coins each character gets of a quest's rewards. The party gets the rest.
create or replace function private.check_rewards(p_data jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare r jsonb := p_data -> 'rewards';
begin
  if p_data ? 'hidden' and jsonb_typeof(p_data -> 'hidden') <> 'boolean' or p_data ? 'for' and jsonb_typeof(p_data -> 'for') <> 'string' then raise exception 'bad_data'; end if;
  if r is null then return; end if;
  if jsonb_typeof(r) <> 'object' or exists (select 1 from jsonb_object_keys(r) k where k not in ('coins', 'items', 'shares', 'split', 'given'))
    or (r ? 'items' and jsonb_typeof(r -> 'items') <> 'array') or (r ? 'shares' and jsonb_typeof(r -> 'shares') <> 'object') or (r ? 'given' and r -> 'given' <> 'true') then raise exception 'bad_data'; end if;
  if r ? 'split' then
    if jsonb_typeof(r -> 'split') <> 'object' or (select count(*) from jsonb_object_keys(r -> 'split')) > 25 then raise exception 'bad_data'; end if;
    perform private.check_coins(s.value) from jsonb_each(r -> 'split') s;
  end if;
  if r ? 'coins' then perform private.check_coins(r -> 'coins'); end if;
  if jsonb_array_length(coalesce(r -> 'items', '[]')) > 50 or exists (select 1 from jsonb_array_elements(coalesce(r -> 'items', '[]')) i where jsonb_typeof(i.value) <> 'object' or jsonb_typeof(i.value -> 'id') is distinct from 'string') then raise exception 'bad_data'; end if;
end $$;
