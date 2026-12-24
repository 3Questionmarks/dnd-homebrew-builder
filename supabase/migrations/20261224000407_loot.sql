-- Storage, loot and custom items. A base becomes one kind of storage: carts, mounts, private dimensions and chests are
-- others, each with its own reach and an optional weight limit. The DM keeps loot in lists that players' apps are never
-- sent until they're shown. Custom items hold more than a name, and can be swapped for a proper item wherever they are.

-- {kind, label: for the DM's own kind, limit: in lb, block: over the limit is refused rather than warned about,
--  reach: there (only while `reachable`) | with (goes where the party goes) | anywhere, text}
-- What things weigh depends on the campaign's rules and homebrew, so the app works the limit out, not the database.
alter table private.campaign_bases add column data jsonb not null default '{"kind": "place", "reach": "there"}';

create table private.loot_lists (
  id uuid primary key,                          -- made up by the app, so sending it again after a lost reply does nothing
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  items jsonb not null default '[]',            -- [[the thing itself, then what's inside it]]
  coins jsonb not null default '{}',
  shown boolean not null default false,         -- players see it, and may take from it
  created_at timestamptz not null default clock_timestamp()
);
create index loot_lists_campaign on private.loot_lists (campaign_id);
alter table private.loot_lists enable row level security;
create trigger stash_changed after insert or update or delete on private.loot_lists for each row execute function private.stash_changed();

-- ---------- storage ----------

create function private.check_storage(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k not in ('kind', 'label', 'limit', 'block', 'reach', 'text'))
    or coalesce(p ->> 'kind', '') not in ('place', 'vehicle', 'mount', 'magic', 'container', 'other') or coalesce(p ->> 'reach', '') not in ('there', 'with', 'anywhere')
    or (p ? 'label' and (jsonb_typeof(p -> 'label') <> 'string' or length(p ->> 'label') > 40)) or (p ? 'text' and (jsonb_typeof(p -> 'text') <> 'string' or length(p ->> 'text') > 4000))
    or (p ? 'block' and jsonb_typeof(p -> 'block') <> 'boolean') then raise exception 'bad_data'; end if;
  if p ? 'limit' then
    if jsonb_typeof(p -> 'limit') <> 'number' or (p ->> 'limit')::numeric not between 0 and 100000000 then raise exception 'bad_data'; end if;
  end if;
end $$;

drop function public.save_base(uuid, uuid, text, boolean);
create function public.save_base(p_campaign uuid, p_id uuid, p_name text, p_reachable boolean, p_data jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old private.campaign_bases; v_data jsonb; v_reach boolean;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'storage');
  if p_data is not null then perform private.check_storage(p_data); end if;
  if p_id is not null then
    select * into v_old from private.campaign_bases b where b.id = p_id and b.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
  end if;
  v_data := coalesce(p_data, v_old.data, '{"kind": "place", "reach": "there"}');
  v_reach := p_reachable or v_data ->> 'reach' <> 'there';
  if p_id is null then
    if (select count(*) from private.campaign_bases b where b.campaign_id = p_campaign) >= 20 then raise exception 'too_many'; end if;
    insert into private.campaign_bases (campaign_id, name, reachable, data) values (p_campaign, trim(p_name), v_reach, v_data);
    perform private.log_event(p_campaign, null, 'base', 'Added storage: ' || trim(p_name));
  else
    update private.campaign_bases b set name = trim(p_name), reachable = v_reach, data = v_data where b.id = p_id;
    if v_old.reachable <> v_reach then
      perform private.log_event(p_campaign, null, 'base', trim(p_name) || case when v_reach then ' is within reach again' else ' is out of reach' end);
    end if;
  end if;
end $$;

create or replace function public.delete_base(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'storage');
  delete from private.campaign_bases b where b.id = p_id and b.campaign_id = p_campaign returning b.name into v_name;
  if found then perform private.log_event(p_campaign, null, 'base', 'Removed storage: ' || v_name); end if;
end $$;

-- ---------- loot ----------

-- A list, held so that nobody else takes from it meanwhile. Players only get at one that's shown.
create function private.hold_loot(p_id uuid, p_dm boolean) returns private.loot_lists
language plpgsql security definer set search_path = '' as $$
declare v_l private.loot_lists; v_me uuid;
begin
  select * into v_l from private.loot_lists l where l.id = p_id;
  if not found then raise exception 'gone'; end if;
  v_me := private.hold_party(v_l.campaign_id);
  select * into v_l from private.loot_lists l where l.id = p_id;
  if not found or not private.is_dm(v_l.campaign_id, v_me) and (p_dm or not v_l.shown) then raise exception 'gone'; end if;
  return v_l;
end $$;

create function public.save_loot(p_campaign uuid, p_id uuid, p_name text, p_shown boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_was boolean := false; v_camp uuid;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if p_id is null or p_shown is null or length(trim(coalesce(p_name, ''))) not between 1 and 60 then raise exception 'bad_data'; end if;
  select l.campaign_id, l.shown into v_camp, v_was from private.loot_lists l where l.id = p_id;
  if found then
    if v_camp <> p_campaign then raise exception 'not_found'; end if;
    update private.loot_lists l set name = trim(p_name), shown = p_shown where l.id = p_id;
  else
    if (select count(*) from private.loot_lists l where l.campaign_id = p_campaign) >= 50 then raise exception 'loot_full'; end if;
    v_was := false;
    insert into private.loot_lists (id, campaign_id, name, shown) values (p_id, p_campaign, trim(p_name), p_shown);
  end if;
  if p_shown and not v_was then perform private.log_event(p_campaign, null, 'item', 'Found loot: ' || trim(p_name)); end if;
end $$;

create function public.delete_loot(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.loot_lists := private.hold_loot(p_id, true);
begin
  delete from private.loot_lists l where l.id = v_l.id;
end $$;

create function private.as_coins(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select coalesce(jsonb_object_agg(c.key, c.value), '{}') from jsonb_each(p) c where c.value <> '0' $$;

-- Items, coins or both.
create function public.loot_add(p_id uuid, p_items jsonb, p_coins jsonb, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.loot_lists := private.hold_loot(p_id, true); v_new jsonb; v_at int;
begin
  if p_coins is not null then
    perform private.check_coins(p_coins);
    update private.loot_lists l set coins = private.add_coins(l.coins, p_coins, 1) where l.id = p_id;
  end if;
  if p_items is null then return; end if;
  v_new := private.fresh_items(p_items);
  if p_stack and jsonb_array_length(v_new) = 1 then
    select g.ordinality - 1 into v_at from jsonb_array_elements(v_l.items) with ordinality g where jsonb_array_length(g.value) = 1 and private.same_stack(g.value -> 0, v_new -> 0) limit 1;
  end if;
  update private.loot_lists l set items = case when v_at is null then l.items || jsonb_build_array(v_new)
    else jsonb_set(l.items, array[v_at::text, '0', 'qty'], to_jsonb((l.items #>> array[v_at::text, '0', 'qty'])::numeric + (v_new #>> '{0,qty}')::numeric)) end where l.id = p_id returning * into v_l;
  if jsonb_array_length(v_l.items) > 200 or octet_length(v_l.items::text) > 300000 then raise exception 'loot_full'; end if;
end $$;

-- Take something out of a list: the group that starts with p_uid, or part of it.
create function private.out_of_loot(p_l private.loot_lists, p_uid text, p_qty numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_at int; v_g jsonb; v_have numeric;
begin
  select g.ordinality - 1, g.value into v_at, v_g from jsonb_array_elements(p_l.items) with ordinality g where g.value #>> '{0,uid}' = p_uid;
  if not found then raise exception 'gone'; end if;
  v_have := (v_g #>> '{0,qty}')::numeric;
  if p_qty is not null and p_qty <= 0 then raise exception 'bad_data'; end if;
  if p_qty > v_have then raise exception 'not_enough'; end if;
  if p_qty is null or p_qty = v_have then
    update private.loot_lists l set items = l.items - v_at where l.id = p_l.id;
    return v_g;
  end if;
  if jsonb_array_length(v_g) > 1 then raise exception 'bad_data'; end if;
  update private.loot_lists l set items = jsonb_set(l.items, array[v_at::text, '0', 'qty'], to_jsonb(v_have - p_qty)) where l.id = p_l.id;
  return jsonb_set(v_g, '{0,qty}', to_jsonb(p_qty));
end $$;

create function public.loot_remove(p_id uuid, p_uid text, p_qty numeric, p_coins jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.loot_lists := private.hold_loot(p_id, true);
begin
  if p_coins is not null then
    perform private.check_coins(p_coins);
    update private.loot_lists l set coins = private.as_coins(private.add_coins(l.coins, p_coins, -1)) where l.id = p_id;
  end if;
  if p_uid is not null then perform private.out_of_loot(v_l, p_uid, p_qty); end if;
end $$;

-- Give one thing, or some of the coins, out: p_to is {character} for their own, or a place in the party inventory.
create function public.loot_give(p_id uuid, p_uid text, p_qty numeric, p_coins jsonb, p_to jsonb, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.loot_lists := private.hold_loot(p_id, false); v_me uuid := auth.uid(); v_dm boolean := private.is_dm(v_l.campaign_id, auth.uid());
  v_items jsonb; v_c private.characters; v_to record; v_ask boolean; v_id uuid; v_p private.party_purses; v_said text; v_from text;
begin
  if (p_uid is null) = (p_coins is null) or jsonb_typeof(p_to) is distinct from 'object' then raise exception 'bad_data'; end if;
  v_from := case when v_l.shown then ' from ' || v_l.name else '' end; -- a hidden list's name stays hidden
  if p_uid is null then
    perform private.check_coins(p_coins);
    update private.loot_lists l set coins = private.as_coins(private.add_coins(l.coins, p_coins, -1)) where l.id = p_id;
    v_said := private.say_coins(p_coins);
  else
    v_items := private.fresh_items(private.out_of_loot(v_l, p_uid, p_qty));
    v_said := private.amount_of((v_items #>> '{0,qty}')::numeric, p_name);
  end if;
  if p_to ? 'character' then
    v_c := private.party_character(v_l.campaign_id, (p_to ->> 'character')::uuid, not v_dm, p_format);
    perform private.party_save(v_c.id, case when p_uid is null then v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', p_coins, 1)) else private.add_items(v_c.data, v_items, p_stack) end);
    perform private.log_event(v_l.campaign_id, v_c.id, case when p_uid is null then 'gold' else 'item' end, case when v_c.owner = v_me then 'Took ' else 'Was given ' end || v_said || v_from);
    return;
  end if;
  perform private.need(v_l.campaign_id, v_me, case when p_uid is null then 'gold_add' else 'items_add' end);
  select * into v_to from private.place(v_l.campaign_id, p_to);
  v_ask := private.asks_first(v_l.campaign_id, v_to.o_carrier);
  if p_uid is null then
    v_p := private.purse(v_l.campaign_id, case when not v_ask then v_to.o_carrier end, v_to.o_base);
    update private.party_purses p set coins = private.add_coins(p.coins, p_coins, 1) where p.id = v_p.id;
    if v_ask then perform private.ask_to_carry_coins(v_l.campaign_id, v_to.o_carrier, p_coins, null, null); end if;
    perform private.log_event(v_l.campaign_id, null, 'gold', 'Added ' || v_said || ' to the party gold' || v_from);
  else
    v_id := private.put_items(v_l.campaign_id, v_items, case when not v_ask then v_to.o_carrier end, v_to.o_base, private.name_of(v_me), p_stack);
    if v_ask then perform private.ask_to_carry(v_l.campaign_id, v_to.o_carrier, v_id, (v_items #>> '{0,qty}')::numeric, p_name, p_stack); end if;
    perform private.log_event(v_l.campaign_id, null, 'item', 'Added ' || v_said || ' to the party inventory' || v_from);
  end if;
end $$;

-- All of a list goes into the party inventory. Only the DM does this, so nobody is asked first.
create function public.loot_give_all(p_id uuid, p_to jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.loot_lists := private.hold_loot(p_id, true); v_to record; v_g jsonb; v_p private.party_purses;
begin
  select * into v_to from private.place(v_l.campaign_id, p_to);
  for v_g in select value from jsonb_array_elements(v_l.items) loop
    perform private.put_items(v_l.campaign_id, private.fresh_items(v_g), v_to.o_carrier, v_to.o_base, private.name_of(auth.uid()), true);
  end loop;
  if v_l.coins <> '{}' then
    v_p := private.purse(v_l.campaign_id, v_to.o_carrier, v_to.o_base);
    update private.party_purses p set coins = private.add_coins(p.coins, v_l.coins, 1) where p.id = v_p.id;
  end if;
  update private.loot_lists l set items = '[]', coins = '{}' where l.id = p_id;
  perform private.log_event(v_l.campaign_id, null, 'item', 'Added ' || concat_ws(' and ', case when v_l.items <> '[]' then jsonb_array_length(v_l.items) || case when jsonb_array_length(v_l.items) = 1 then ' thing' else ' things' end end,
    case when v_l.coins <> '{}' then private.say_coins(v_l.coins) end) || ' to the party inventory' || case when v_l.shown then ' from ' || v_l.name else '' end);
end $$;

-- ---------- custom items ----------

create function private.has_custom(p_items jsonb, p_custom text) returns boolean
language sql immutable set search_path = '' as $$ select case when jsonb_typeof(p_items) = 'array' then p_items @> jsonb_build_array(jsonb_build_object('custom', jsonb_build_object('id', p_custom))) else false end $$;
create function private.swap_custom(p_items jsonb, p_custom text, p_new jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_agg(case when e.value #>> '{custom,id}' = p_custom then (e.value - array['custom', 'edits', 'chargesUsed', 'chargesMax']) || p_new else e.value end order by e.ordinality) from jsonb_array_elements(p_items) with ordinality e
$$;

-- Change a custom item, or swap it for a proper one, everywhere it's kept: in the party inventory by whoever may, and
-- by the DM also in loot and in characters' own inventories. p_new is {custom: …} or {itemId, variant, baseId}.
create function public.edit_custom(p_campaign uuid, p_custom text, p_new jsonb, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_dm boolean := private.is_dm(p_campaign, auth.uid()); v_new jsonb; v_m record; v_c private.characters;
begin
  if coalesce(p_custom, '') = '' or jsonb_typeof(p_new) is distinct from 'object' or octet_length(p_new::text) > 20000 then raise exception 'bad_data'; end if;
  if p_new ? 'custom' then
    perform private.need(p_campaign, v_me, 'custom_edit');
    if jsonb_typeof(p_new -> 'custom') <> 'object' or length(trim(coalesce(p_new #>> '{custom,name}', ''))) not between 1 and 80 or jsonb_typeof(p_new #> '{custom,type}') is distinct from 'string' then raise exception 'bad_data'; end if;
    v_new := jsonb_build_object('custom', (p_new -> 'custom') || jsonb_build_object('id', p_custom));
  else
    perform private.need_dm(p_campaign);
    if jsonb_typeof(p_new -> 'itemId') is distinct from 'string' or exists (select 1 from jsonb_each(p_new) x where x.key not in ('itemId', 'variant', 'baseId') or jsonb_typeof(x.value) <> 'string') then raise exception 'bad_data'; end if;
    v_new := p_new;
  end if;
  update private.party_items i set items = private.swap_custom(i.items, p_custom, v_new) where i.campaign_id = p_campaign and private.has_custom(i.items, p_custom);
  if v_dm then
    update private.loot_lists l set items = (select jsonb_agg(private.swap_custom(g.value, p_custom, v_new) order by g.ordinality) from jsonb_array_elements(l.items) with ordinality g)
      where l.campaign_id = p_campaign and exists (select 1 from jsonb_array_elements(l.items) g where private.has_custom(g.value, p_custom));
    for v_m in select m.character_id from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign and private.has_custom(private.redact(ch.data, m.visibility, 'dm') -> 'inventory', p_custom) order by m.character_id loop
      v_c := private.party_character(p_campaign, v_m.character_id, false, p_format);
      perform private.party_save(v_c.id, v_c.data || jsonb_build_object('inventory', private.swap_custom(v_c.data -> 'inventory', p_custom, v_new)));
    end loop;
  end if;
  -- what's been offered has to stay the same as what its giver has. Only the DM changes what players have themselves
  update private.gifts g set items = private.swap_custom(g.items, p_custom, v_new) where g.campaign_id = p_campaign and g.items is not null and private.has_custom(g.items, p_custom) and (v_dm or g.party_item is not null);
end $$;

-- For the DM: every custom item in the campaign, and who has it.
create function public.list_customs(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign);
  return (with e as (
      select x.value v, 'Party inventory' place from private.party_items i cross join jsonb_array_elements(i.items) x where i.campaign_id = p_campaign
      union all select x.value, l.name from private.loot_lists l cross join jsonb_array_elements(l.items) g cross join jsonb_array_elements(g.value) x where l.campaign_id = p_campaign
      union all select x.value, left(ch.data ->> 'name', 60) from private.campaign_members m join private.characters ch on ch.id = m.character_id
        cross join jsonb_array_elements(case when jsonb_typeof(private.redact(ch.data, m.visibility, 'dm') -> 'inventory') = 'array' then private.redact(ch.data, m.visibility, 'dm') -> 'inventory' else '[]' end) x where m.campaign_id = p_campaign),
    k as (select e.v #>> '{custom,id}' id, (array_agg(e.v -> 'custom'))[1] def, jsonb_agg(distinct e.place) places from e where e.v #>> '{custom,id}' is not null group by 1)
    select coalesce(jsonb_agg(jsonb_build_object('custom', k.def, 'places', k.places) order by lower(k.def ->> 'name'), k.id), '[]') from k);
end $$;

-- ---------- what the app fetches ----------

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
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.save_base(uuid, uuid, text, boolean, jsonb)', 'public.save_loot(uuid, uuid, text, boolean)', 'public.delete_loot(uuid)', 'public.loot_add(uuid, jsonb, jsonb, boolean)',
    'public.loot_remove(uuid, text, numeric, jsonb)', 'public.loot_give(uuid, text, numeric, jsonb, jsonb, text, boolean, int)', 'public.loot_give_all(uuid, jsonb)', 'public.edit_custom(uuid, text, jsonb, int)', 'public.list_customs(uuid)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
