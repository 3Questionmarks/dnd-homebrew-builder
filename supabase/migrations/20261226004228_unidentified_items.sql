-- Unidentified magic items. The thing itself only says what it looks like, wherever it's kept. What the DM says it
-- really is stays here, and players' apps are never sent it, nor told whether it's been decided, until it's identified.

create table private.unidentified_items (
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  id text not null check (length(id) between 8 and 60),  -- the item's `unid.id`
  item jsonb not null,                                   -- {custom} or {itemId, variant, baseId}
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default clock_timestamp(),
  primary key (campaign_id, id)
);
alter table private.unidentified_items enable row level security;
create trigger stash_changed after insert or update or delete on private.unidentified_items for each row execute function private.stash_changed();

create function private.has_unidentified(p_items jsonb, p_id text) returns boolean
language sql immutable set search_path = '' as $$ select case when jsonb_typeof(p_items) = 'array' then p_items @> jsonb_build_array(jsonb_build_object('unid', jsonb_build_object('id', p_id))) else false end $$;

-- For the DM: what an unidentified item really is. Null takes it back.
create function public.set_unidentified(p_campaign uuid, p_id text, p_item jsonb, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if p_item is null then delete from private.unidentified_items u where u.campaign_id = p_campaign and u.id = p_id; return; end if;
  if length(coalesce(p_id, '')) not between 8 and 60 or length(trim(coalesce(p_name, ''))) = 0 or jsonb_typeof(p_item) <> 'object' or octet_length(p_item::text) > 20000 then raise exception 'bad_data'; end if;
  if p_item ? 'custom' then
    if p_item - 'custom' <> '{}' or jsonb_typeof(p_item -> 'custom') <> 'object' or length(trim(coalesce(p_item #>> '{custom,name}', ''))) not between 1 and 80 or jsonb_typeof(p_item #> '{custom,type}') is distinct from 'string' or coalesce(p_item #>> '{custom,id}', '') = '' then raise exception 'bad_data'; end if;
  elsif jsonb_typeof(p_item -> 'itemId') is distinct from 'string' or exists (select 1 from jsonb_each(p_item) x where x.key not in ('itemId', 'variant', 'baseId') or jsonb_typeof(x.value) <> 'string') then raise exception 'bad_data'; end if;
  insert into private.unidentified_items (campaign_id, id, item, name) values (p_campaign, p_id, p_item, left(trim(p_name), 80))
    on conflict (campaign_id, id) do update set item = excluded.item, name = excluded.name;
  if (select count(*) from private.unidentified_items u where u.campaign_id = p_campaign) > 300 then
    -- those whose item is gone make room. A day's grace: what it belongs to is saved after this
    delete from private.unidentified_items u where u.campaign_id = p_campaign and u.id <> p_id and u.created_at < now() - interval '1 day'
      and not exists (select 1 from private.party_items i where i.campaign_id = p_campaign and private.has_unidentified(i.items, u.id))
      and not exists (select 1 from private.loot_lists l where l.campaign_id = p_campaign and strpos(l.items::text, to_jsonb(u.id)::text) > 0)
      and not exists (select 1 from private.gifts g where g.campaign_id = p_campaign and private.has_unidentified(g.items, u.id))
      and not exists (select 1 from private.party_quests q where q.campaign_id = p_campaign and strpos(q.data::text, to_jsonb(u.id)::text) > 0)
      and not exists (select 1 from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign and private.has_unidentified(ch.data -> 'inventory', u.id));
    if (select count(*) from private.unidentified_items u where u.campaign_id = p_campaign) > 300 then raise exception 'unidentified_full'; end if;
  end if;
end $$;

-- These entries, with the one that has this uid turned into what it is. The app does the same in identified().
create function private.identified(p_items jsonb, p_uid text, p_item jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_agg(case when e.value ->> 'uid' = p_uid and e.value ? 'unid' then (e.value - array['unid', 'itemId', 'edits', 'chargesUsed', 'chargesMax']) || p_item else e.value end order by e.ordinality) from jsonb_array_elements(p_items) with ordinality e
$$;

-- Turn an unidentified item into what the DM said it is, and say what that was. Null when the DM hasn't said. Players
-- identify what their own characters have, once their sheet says it's been studied or attuned to; the DM anything,
-- wherever it is (p_character null: in the party inventory or loot).
create function public.identify_item(p_campaign uuid, p_character uuid, p_uid text, p_name text, p_format int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_dm boolean := private.is_dm(p_campaign, auth.uid()); v_c private.characters; v_e jsonb; v_u private.unidentified_items;
begin
  if coalesce(p_uid, '') = '' then raise exception 'bad_data'; end if;
  if p_character is not null then
    v_c := private.party_character(p_campaign, p_character, not v_dm, p_format);
    select e.value into v_e from jsonb_array_elements(case when jsonb_typeof(v_c.data -> 'inventory') = 'array' then v_c.data -> 'inventory' else '[]' end) e where e.value ->> 'uid' = p_uid limit 1;
  else
    perform private.need_dm(p_campaign);
    select x.value into v_e from (
      select i.items from private.party_items i where i.campaign_id = p_campaign
      union all select g.value from private.loot_lists l cross join jsonb_array_elements(l.items) g where l.campaign_id = p_campaign) s
      cross join jsonb_array_elements(s.items) x where x.value ->> 'uid' = p_uid limit 1;
  end if;
  if v_e is null or not v_e ? 'unid' then raise exception 'gone'; end if;
  if not v_dm and v_e #> '{unid,done}' is distinct from 'true' then raise exception 'no_permission'; end if;
  select * into v_u from private.unidentified_items u where u.campaign_id = p_campaign and u.id = v_e #>> '{unid,id}';
  if not found then return null; end if;
  if p_character is not null then
    perform private.party_save(v_c.id, v_c.data || jsonb_build_object('inventory', private.identified(v_c.data -> 'inventory', p_uid, v_u.item)));
    perform private.log_event(p_campaign, v_c.id, 'item', 'Identified ' || coalesce(nullif(left(trim(p_name), 120), ''), 'something') || ': ' || v_u.name);
  else
    update private.party_items i set items = private.identified(i.items, p_uid, v_u.item) where i.campaign_id = p_campaign and i.items @> jsonb_build_array(jsonb_build_object('uid', p_uid));
    if found then perform private.log_event(p_campaign, null, 'item', 'Identified ' || coalesce(nullif(left(trim(p_name), 120), ''), 'something') || ': ' || v_u.name); end if;
    update private.loot_lists l set items = (select jsonb_agg(private.identified(g.value, p_uid, v_u.item) order by g.ordinality) from jsonb_array_elements(l.items) with ordinality g)
      where l.campaign_id = p_campaign and exists (select 1 from jsonb_array_elements(l.items) g where g.value @> jsonb_build_array(jsonb_build_object('uid', p_uid)));
  end if;
  -- what's been offered has to stay the same as what its giver has
  update private.gifts g set items = private.identified(g.items, p_uid, v_u.item) where g.campaign_id = p_campaign and g.items @> jsonb_build_array(jsonb_build_object('uid', p_uid));
  return v_u.name;
end $$;

-- ---------- what the app fetches ----------

-- As before, with what unidentified items are, for the DM only.
create or replace function public.get_party_stash(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.stash, 'dm_only', '[]'::jsonb,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'items', i.items, 'carrier', i.carrier, 'base', i.base, 'by', i.added_by) order by i.created_at), '[]') from private.party_items i where i.campaign_id = c.id),
    'purses', (select coalesce(jsonb_agg(jsonb_build_object('coins', p.coins, 'carrier', p.carrier, 'base', p.base) order by p.id), '[]') from private.party_purses p where p.campaign_id = c.id),
    'bases', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'reachable', b.reachable, 'data', b.data) order by b.created_at), '[]') from private.campaign_bases b where b.campaign_id = c.id),
    'loot', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'items', l.items, 'coins', l.coins, 'shown', l.shown) order by l.created_at), '[]') from private.loot_lists l
      where l.campaign_id = c.id and (l.shown or c.dm = private.me())),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'perms', r.perms, 'everyone', r.everyone,
        'holders', (select coalesce(jsonb_agg(h.character_id), '[]') from private.campaign_role_holders h where h.role_id = r.id)) order by r.everyone desc, r.created_at), '[]') from private.campaign_roles r where r.campaign_id = c.id))
    || case when c.dm = private.me() then jsonb_build_object('unidentified', (select coalesce(jsonb_object_agg(u.id, jsonb_build_object('item', u.item, 'name', u.name)), '{}') from private.unidentified_items u where u.campaign_id = c.id)) else '{}' end
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.set_unidentified(uuid, text, jsonb, text)', 'public.identify_item(uuid, uuid, text, text, int)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
