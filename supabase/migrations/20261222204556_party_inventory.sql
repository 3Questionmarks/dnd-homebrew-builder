-- The party's shared things: items and gold, the bases they can be kept at, and the roles that say who may do what.
-- Everything that moves something is one step in the database, holding the campaign's row, so two people taking the
-- same thing at once can't both get it. As before, the app only calls functions in `public`.

-- ---------- tables ----------

alter table private.campaigns add column stash bigint not null default 1;       -- goes up when anything below changes
alter table private.campaigns add column dm_only text[] not null default '{}';  -- permissions no role gives

create table private.campaign_bases (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  reachable boolean not null default true,       -- false while the party is away: only the DM can use it
  created_at timestamptz not null default now()
);
create index campaign_bases_campaign on private.campaign_bases (campaign_id);

create table private.campaign_roles (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  perms text[] not null default '{}',
  created_at timestamptz not null default clock_timestamp()
);
create index campaign_roles_campaign on private.campaign_roles (campaign_id);

create table private.campaign_role_holders (
  role_id uuid not null references private.campaign_roles (id) on delete cascade,
  character_id uuid not null references private.campaign_members (character_id) on delete cascade,
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  primary key (role_id, character_id)
);
create index campaign_role_holders_character on private.campaign_role_holders (character_id);
create index campaign_role_holders_campaign on private.campaign_role_holders (campaign_id);

-- One thing (or stack) each, with what's inside it. Carried by a character, kept at a base, or with nobody, which is
-- where things go when their carrier leaves or their base is removed.
create table private.party_items (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  items jsonb not null,                          -- inventory entries: the thing itself first, then its contents
  carrier uuid references private.campaign_members (character_id) on delete set null,
  base uuid references private.campaign_bases (id) on delete set null,
  added_by text not null,
  created_at timestamptz not null default clock_timestamp(),
  check (carrier is null or base is null)
);
create index party_items_campaign on private.party_items (campaign_id);
create index party_items_carrier on private.party_items (carrier);
create index party_items_base on private.party_items (base);

create table private.party_purses (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  coins jsonb not null default '{}',
  carrier uuid references private.campaign_members (character_id) on delete set null,
  base uuid references private.campaign_bases (id) on delete set null,
  check (carrier is null or base is null)
);
create index party_purses_campaign on private.party_purses (campaign_id);
create index party_purses_carrier on private.party_purses (carrier);
create index party_purses_base on private.party_purses (base);

alter table private.campaign_bases enable row level security;
alter table private.campaign_roles enable row level security;
alter table private.campaign_role_holders enable row level security;
alter table private.party_items enable row level security;
alter table private.party_purses enable row level security;

create function private.stash_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.campaigns c set stash = c.stash + 1 where c.id = case when tg_op = 'DELETE' then old.campaign_id else new.campaign_id end;
  return null;
end $$;
create trigger stash_changed after insert or update or delete on private.campaign_bases for each row execute function private.stash_changed();
create trigger stash_changed after insert or update or delete on private.campaign_roles for each row execute function private.stash_changed();
create trigger stash_changed after insert or update or delete on private.campaign_role_holders for each row execute function private.stash_changed();
create trigger stash_changed after insert or update or delete on private.party_items for each row execute function private.stash_changed();
create trigger stash_changed after insert or update or delete on private.party_purses for each row execute function private.stash_changed();

-- ---------- roles ----------

-- Every campaign starts with these. The DM can rename, change or remove them.
create function private.standard_roles() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.campaign_roles (campaign_id, name, perms) values (new.id, 'Party leader', '{roles}'), (new.id, 'Gold keeper', '{gold}');
  return null;
end $$;
create trigger standard_roles after insert on private.campaigns for each row execute function private.standard_roles();
insert into private.campaign_roles (campaign_id, name, perms)
  select c.id, r.name, r.perms from private.campaigns c, (values (1, 'Party leader', '{roles}'::text[]), (2, 'Gold keeper', '{gold}'::text[])) r (n, name, perms) order by c.id, r.n;

-- What a role can allow: roles = hand out roles, gold = take, move and share out party gold, items = take, move and
-- remove party items. Adding things is open to everyone.
create function private.check_perms(p_perms text[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_perms is null or not p_perms <@ array['roles', 'gold', 'items'] or cardinality(p_perms) > 3 then raise exception 'bad_data'; end if;
end $$;

-- The DM always may. Otherwise the holders of a role that allows it; if nobody holds one, everyone may, except for
-- handing out roles, or anyone could give themselves any of them.
create function private.may(p_campaign uuid, p_user uuid, p_perm text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_holders uuid[];
begin
  if private.is_dm(p_campaign, p_user) then return true; end if;
  if not private.in_campaign(p_campaign, p_user) then return false; end if;
  if exists (select 1 from private.campaigns c where c.id = p_campaign and p_perm = any (c.dm_only)) then return false; end if;
  select array_agg(m.user_id) into v_holders
    from private.campaign_role_holders h join private.campaign_roles r on r.id = h.role_id join private.campaign_members m on m.character_id = h.character_id
    where h.campaign_id = p_campaign and p_perm = any (r.perms);
  if v_holders is null then return p_perm <> 'roles'; end if;
  return p_user = any (v_holders);
end $$;

-- Holds the campaign until this step is done, so steps on the party's things happen one after another.
create function private.hold_party(p_campaign uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if not private.in_campaign(p_campaign, v_me) then raise exception 'not_found'; end if;
  perform 1 from private.campaigns c where c.id = p_campaign for no key update;
  return v_me;
end $$;

create function public.save_role(p_campaign uuid, p_id uuid, p_name text, p_perms text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign); perform private.check_perms(p_perms);
  if p_id is null then
    if (select count(*) from private.campaign_roles r where r.campaign_id = p_campaign) >= 20 then raise exception 'too_many'; end if;
    insert into private.campaign_roles (campaign_id, name, perms) values (p_campaign, trim(p_name), p_perms);
  else
    update private.campaign_roles r set name = trim(p_name), perms = p_perms where r.id = p_id and r.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
  end if;
end $$;

create function public.delete_role(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  delete from private.campaign_roles r where r.id = p_id and r.campaign_id = p_campaign;
end $$;

create function public.set_dm_only(p_campaign uuid, p_perms text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.check_perms(p_perms);
  update private.campaigns c set dm_only = p_perms, stash = c.stash + 1 where c.id = p_campaign;
end $$;

-- Someone who hands out roles can't hand out that power itself: only the DM can.
create function public.assign_role(p_role uuid, p_character uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_r private.campaign_roles;
begin
  select * into v_r from private.campaign_roles r where r.id = p_role;
  if not found then raise exception 'not_found'; end if;
  perform private.hold_party(v_r.campaign_id);
  select * into v_r from private.campaign_roles r where r.id = p_role; -- as it is now that nobody else can change it
  if not found or not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.campaign_id = v_r.campaign_id) then raise exception 'not_found'; end if;
  if not private.may(v_r.campaign_id, v_me, 'roles') or ('roles' = any (v_r.perms) and not private.is_dm(v_r.campaign_id, v_me)) then raise exception 'no_permission'; end if;
  if p_on then
    insert into private.campaign_role_holders (role_id, character_id, campaign_id) values (p_role, p_character, v_r.campaign_id) on conflict do nothing;
  else
    delete from private.campaign_role_holders h where h.role_id = p_role and h.character_id = p_character;
  end if;
  if found then perform private.log_event(v_r.campaign_id, p_character, 'role', case when p_on then 'Is now ' else 'Is no longer ' end || v_r.name); end if;
end $$;

-- ---------- bases ----------

create function public.save_base(p_campaign uuid, p_id uuid, p_name text, p_reachable boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old private.campaign_bases;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if p_id is null then
    if (select count(*) from private.campaign_bases b where b.campaign_id = p_campaign) >= 20 then raise exception 'too_many'; end if;
    insert into private.campaign_bases (campaign_id, name, reachable) values (p_campaign, trim(p_name), p_reachable);
    perform private.log_event(p_campaign, null, 'base', 'Added a base: ' || trim(p_name));
  else
    select * into v_old from private.campaign_bases b where b.id = p_id and b.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
    update private.campaign_bases b set name = trim(p_name), reachable = p_reachable where b.id = p_id;
    if v_old.reachable <> p_reachable then
      perform private.log_event(p_campaign, null, 'base', trim(p_name) || case when p_reachable then ' is within reach again' else ' is out of reach' end);
    end if;
  end if;
end $$;

create function public.delete_base(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  delete from private.campaign_bases b where b.id = p_id and b.campaign_id = p_campaign returning b.name into v_name;
  if found then perform private.log_event(p_campaign, null, 'base', 'Removed a base: ' || v_name); end if;
end $$;

-- ---------- where things are ----------

-- A place is {"carrier": character}, {"base": base} or {} for with nobody. Raises if it isn't this campaign's, or is
-- out of reach.
create function private.place(p_campaign uuid, p_place jsonb, out o_carrier uuid, out o_base uuid, out o_name text)
language plpgsql stable security definer set search_path = '' as $$
declare v_reachable boolean;
begin
  if jsonb_typeof(p_place) is distinct from 'object' then raise exception 'bad_data'; end if;
  o_carrier := (p_place ->> 'carrier')::uuid; o_base := (p_place ->> 'base')::uuid;
  if o_carrier is not null and o_base is not null then raise exception 'bad_data'; end if;
  if o_carrier is not null then
    select left(c.data ->> 'name', 60) into o_name from private.campaign_members m join private.characters c on c.id = m.character_id where m.character_id = o_carrier and m.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
  elsif o_base is not null then
    select b.name, b.reachable into o_name, v_reachable from private.campaign_bases b where b.id = o_base and b.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
    if not v_reachable and not private.is_dm(p_campaign, auth.uid()) then raise exception 'out_of_reach'; end if;
  else o_name := 'nobody'; end if;
end $$;

-- ---------- items ----------

-- Entries ready to go somewhere new: their own new ids, nothing worn or attuned. The first is the thing itself and
-- the rest must be inside it.
create function private.fresh_items(p_items jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare v_ids jsonb := '{}'; v_e jsonb; v_out jsonb := '[]'; v_first boolean := true; v_new jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 200 or octet_length(p_items::text) > 200000 then raise exception 'bad_data'; end if;
  for v_e in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_e) <> 'object' or jsonb_typeof(v_e -> 'uid') is distinct from 'string' or jsonb_typeof(v_e -> 'qty') is distinct from 'number'
      or v_ids ? (v_e ->> 'uid') then raise exception 'bad_data'; end if;
    if (v_e ->> 'qty')::numeric <= 0 or (v_e ->> 'qty')::numeric > 1000000 then raise exception 'bad_data'; end if;
    v_new := (v_e - array['equipped', 'attuned', 'in']) || jsonb_build_object('uid', 'p' || replace(gen_random_uuid()::text, '-', ''));
    if not v_first then
      -- its container comes before it, so nothing can be inside itself
      if not v_ids ? coalesce(v_e ->> 'in', '') then raise exception 'bad_data'; end if;
      v_new := v_new || jsonb_build_object('in', v_ids ->> (v_e ->> 'in'));
    end if;
    v_ids := v_ids || jsonb_build_object(v_e ->> 'uid', v_new ->> 'uid');
    v_out := v_out || jsonb_build_array(v_new); v_first := false;
  end loop;
  return v_out;
end $$;

-- Whether two single things are the same but for how many there are.
create function private.same_stack(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select (a - array['uid', 'qty', 'equipped', 'attuned']) = (b - array['uid', 'qty', 'equipped', 'attuned'])
$$;

create function private.put_items(p_campaign uuid, p_items jsonb, p_carrier uuid, p_base uuid, p_by text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_stack and jsonb_array_length(p_items) = 1 then
    select i.id into v_id from private.party_items i where i.campaign_id = p_campaign and i.carrier is not distinct from p_carrier and i.base is not distinct from p_base
      and jsonb_array_length(i.items) = 1 and private.same_stack(i.items -> 0, p_items -> 0) limit 1;
    if v_id is not null then
      update private.party_items i set items = jsonb_set(i.items, '{0,qty}', to_jsonb((i.items #>> '{0,qty}')::numeric + (p_items #>> '{0,qty}')::numeric)) where i.id = v_id;
      return;
    end if;
  end if;
  insert into private.party_items (campaign_id, items, carrier, base, added_by) values (p_campaign, p_items, p_carrier, p_base, p_by);
  if (select count(*) > 500 or sum(octet_length(i.items::text)) > 600000 from private.party_items i where i.campaign_id = p_campaign) then raise exception 'party_full'; end if;
end $$;

-- Take some or all of a stack out of the party's things. A container only goes whole.
create function private.take_items(p_item private.party_items, p_qty numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_have numeric := (p_item.items #>> '{0,qty}')::numeric;
begin
  if p_qty is not null and p_qty <= 0 then raise exception 'bad_data'; end if;
  if p_qty > v_have then raise exception 'not_enough'; end if;
  if p_qty is null or p_qty = v_have then
    delete from private.party_items i where i.id = p_item.id;
    return p_item.items;
  end if;
  if jsonb_array_length(p_item.items) > 1 then raise exception 'bad_data'; end if;
  update private.party_items i set items = jsonb_set(i.items, '{0,qty}', to_jsonb(v_have - p_qty)) where i.id = p_item.id;
  return jsonb_set(p_item.items, '{0,qty}', to_jsonb(p_qty));
end $$;

-- The item, if this player may take or move it from where it is.
create function private.item_for(p_item uuid) returns private.party_items
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items; v_me uuid;
begin
  select * into v_i from private.party_items i where i.id = p_item;
  if not found then raise exception 'gone'; end if;
  v_me := private.hold_party(v_i.campaign_id);
  select * into v_i from private.party_items i where i.id = p_item; -- someone may have taken it while we waited
  if not found then raise exception 'gone'; end if;
  if not private.may(v_i.campaign_id, v_me, 'items') then raise exception 'no_permission'; end if;
  perform private.place(v_i.campaign_id, jsonb_build_object('base', v_i.base));
  return v_i;
end $$;

-- "3 × Torch", from the name the app gives it.
create function private.amount_of(p_qty numeric, p_name text) returns text
language sql immutable set search_path = '' as $$
  select case when p_qty = 1 then '' else trim_scale(p_qty)::text || ' × ' end || coalesce(nullif(left(trim(p_name), 80), ''), 'something')
$$;

-- Save a character that a party step changed. Counting it as someone else's change (dm_version) means coins the
-- player spent meanwhile are added up with it, rather than asked about.
create function private.party_save(p_character uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_size(p_data, null, null);
  update private.characters c set data = p_data, version = c.version + 1, dm_version = c.version + 1, updated_at = now() where c.id = p_character;
end $$;

-- A character in the campaign, held until this step is done. `p_mine`: it has to be the player's own.
create function private.party_character(p_campaign uuid, p_character uuid, p_mine boolean, p_format int) returns private.characters
language plpgsql security definer set search_path = '' as $$
declare v_c private.characters;
begin
  if not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.campaign_id = p_campaign and (not p_mine or m.user_id = auth.uid())) then raise exception 'not_found'; end if;
  select * into v_c from private.characters c where c.id = p_character for update;
  if v_c.format > p_format then raise exception 'newer_format'; end if;
  return v_c;
end $$;

-- Add something new, such as loot.
create function public.party_add(p_campaign uuid, p_items jsonb, p_to jsonb, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_to record;
begin
  select * into v_to from private.place(p_campaign, p_to);
  perform private.put_items(p_campaign, private.fresh_items(p_items), v_to.o_carrier, v_to.o_base, private.name_of(v_me), p_stack);
  perform private.log_event(p_campaign, null, 'item', 'Added ' || private.amount_of((p_items #>> '{0,qty}')::numeric, p_name) || ' to the party inventory');
end $$;

-- Move something from your own character's inventory to the party's, with what's inside it.
create function public.party_give(p_character uuid, p_uid text, p_qty numeric, p_to jsonb, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid; v_camp uuid; v_c private.characters; v_to record; v_all jsonb; v_group jsonb; v_e jsonb; v_have numeric; v_left jsonb;
begin
  select m.campaign_id into v_camp from private.campaign_members m where m.character_id = p_character and m.user_id = private.me();
  if not found then raise exception 'not_found'; end if;
  v_me := private.hold_party(v_camp);
  v_c := private.party_character(v_camp, p_character, true, p_format);
  select * into v_to from private.place(v_camp, p_to);
  v_all := case when jsonb_typeof(v_c.data -> 'inventory') = 'array' then v_c.data -> 'inventory' else '[]' end;
  select e.value into v_e from jsonb_array_elements(v_all) e where e.value ->> 'uid' = p_uid limit 1;
  if v_e is null then raise exception 'gone'; end if;
  -- it, then what's in it, then what's in that
  with recursive g (e, depth, n) as (
    select v_e, 0, 0::bigint
    union all
    select x.value, g.depth + 1, x.ordinality from g join jsonb_array_elements(v_all) with ordinality x on x.value ->> 'in' = g.e ->> 'uid' and x.value ->> 'uid' <> p_uid
    where g.depth < 20)
  select jsonb_agg(g.e order by g.depth, g.n) into v_group from g;
  v_have := (v_e ->> 'qty')::numeric;
  if p_qty is not null and p_qty < v_have then
    if p_qty <= 0 or jsonb_array_length(v_group) > 1 then raise exception 'bad_data'; end if;
    v_group := jsonb_build_array(v_e || jsonb_build_object('qty', p_qty));
    select jsonb_agg(case when e.value ->> 'uid' = p_uid then e.value || jsonb_build_object('qty', v_have - p_qty) else e.value end order by e.ordinality) into v_left
      from jsonb_array_elements(v_all) with ordinality e;
  elsif p_qty > v_have then raise exception 'not_enough';
  else
    select coalesce(jsonb_agg(e.value order by e.ordinality), '[]') into v_left from jsonb_array_elements(v_all) with ordinality e
      where not exists (select 1 from jsonb_array_elements(v_group) g where g.value ->> 'uid' = e.value ->> 'uid');
  end if;
  perform private.put_items(v_camp, private.fresh_items(v_group), v_to.o_carrier, v_to.o_base, private.name_of(v_me), p_stack);
  perform private.party_save(p_character, v_c.data || jsonb_build_object('inventory', v_left));
  perform private.log_event(v_camp, p_character, 'item', 'Gave ' || private.amount_of((v_group #>> '{0,qty}')::numeric, p_name) || ' to the party');
end $$;

-- Move something from the party's things to a character's own inventory: your own, or anyone's for the DM.
create function public.party_take(p_item uuid, p_character uuid, p_qty numeric, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items; v_c private.characters; v_items jsonb; v_inv jsonb; v_uid text; v_qty numeric;
begin
  v_i := private.item_for(p_item);
  v_c := private.party_character(v_i.campaign_id, p_character, not private.is_dm(v_i.campaign_id, auth.uid()), p_format);
  v_items := private.fresh_items(private.take_items(v_i, p_qty)); v_qty := (v_items #>> '{0,qty}')::numeric;
  v_inv := case when jsonb_typeof(v_c.data -> 'inventory') = 'array' then v_c.data -> 'inventory' else '[]' end;
  if p_stack and jsonb_array_length(v_items) = 1 then
    select e.value ->> 'uid' into v_uid from jsonb_array_elements(v_inv) e where private.same_stack(e.value, v_items -> 0) and jsonb_typeof(e.value -> 'qty') = 'number' limit 1;
  end if;
  if v_uid is null then v_inv := v_inv || v_items;
  else
    select jsonb_agg(case when e.value ->> 'uid' = v_uid then e.value || jsonb_build_object('qty', (e.value ->> 'qty')::numeric + v_qty) else e.value end order by e.ordinality) into v_inv
      from jsonb_array_elements(v_inv) with ordinality e;
  end if;
  perform private.party_save(p_character, v_c.data || jsonb_build_object('inventory', v_inv));
  perform private.log_event(v_i.campaign_id, p_character, 'item', case when v_c.owner = auth.uid() then 'Took ' else 'Was given ' end || private.amount_of(v_qty, p_name) || ' from the party inventory');
end $$;

create function public.party_move(p_item uuid, p_qty numeric, p_to jsonb, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items := private.item_for(p_item); v_to record; v_items jsonb;
begin
  select * into v_to from private.place(v_i.campaign_id, p_to);
  if v_to.o_carrier is not distinct from v_i.carrier and v_to.o_base is not distinct from v_i.base then return; end if;
  v_items := private.take_items(v_i, p_qty);
  perform private.put_items(v_i.campaign_id, private.fresh_items(v_items), v_to.o_carrier, v_to.o_base, v_i.added_by, p_stack);
  perform private.log_event(v_i.campaign_id, v_to.o_carrier, 'item', private.amount_of((v_items #>> '{0,qty}')::numeric, p_name)
    || case when v_to.o_carrier is not null then ': now carrying it for the party' when v_to.o_base is not null then ' moved to ' || v_to.o_name else ' put down, with nobody carrying it' end);
end $$;

-- Used up, sold, lost or thrown away.
create function public.party_remove(p_item uuid, p_qty numeric, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items := private.item_for(p_item); v_items jsonb;
begin
  v_items := private.take_items(v_i, p_qty);
  perform private.log_event(v_i.campaign_id, null, 'item', 'Removed ' || private.amount_of((v_items #>> '{0,qty}')::numeric, p_name) || ' from the party inventory');
end $$;

-- ---------- gold ----------

create function private.check_coins(p_coins jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_coins) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_coins)) not between 1 and 20 then raise exception 'bad_data'; end if;
  if exists (select 1 from jsonb_each(p_coins) c where length(c.key) not between 1 and 20 or jsonb_typeof(c.value) <> 'number') then raise exception 'bad_data'; end if;
  if exists (select 1 from jsonb_each_text(p_coins) c where c.value::numeric <= 0 or c.value::numeric > 1000000000 or c.value::numeric % 1 <> 0) then raise exception 'bad_data'; end if;
end $$;

create function private.add_coins(p_have jsonb, p_coins jsonb, p_sign int) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_out jsonb := case when jsonb_typeof(p_have) = 'object' then p_have else '{}' end; v_k text; v_n numeric; v_now numeric;
begin
  for v_k, v_n in select c.key, c.value::numeric from jsonb_each_text(p_coins) c loop
    v_now := coalesce((v_out ->> v_k)::numeric, 0) + p_sign * v_n;
    if v_now < 0 then raise exception 'not_enough'; end if;
    v_out := v_out || jsonb_build_object(v_k, v_now);
  end loop;
  return v_out;
end $$;

create function private.say_coins(p_coins jsonb) returns text
language sql immutable set search_path = '' as $$
  select string_agg(c.value || ' ' || upper(c.key), ', ' order by array_position(array['pp', 'gp', 'ep', 'sp', 'cp'], c.key), c.key) from jsonb_each_text(p_coins) c
$$;

-- The gold at one place, as one purse: several can end up with nobody when carriers leave.
create function private.purse(p_campaign uuid, p_carrier uuid, p_base uuid) returns private.party_purses
language plpgsql security definer set search_path = '' as $$
declare v_p private.party_purses; v_x private.party_purses;
begin
  for v_x in select * from private.party_purses p where p.campaign_id = p_campaign and p.carrier is not distinct from p_carrier and p.base is not distinct from p_base loop
    if v_p.id is null then v_p := v_x;
    else
      update private.party_purses p set coins = private.add_coins(v_p.coins, (select coalesce(jsonb_object_agg(c.key, c.value), '{}') from jsonb_each(v_x.coins) c), 1) where p.id = v_p.id returning * into v_p;
      delete from private.party_purses p where p.id = v_x.id;
    end if;
  end loop;
  if v_p.id is null then insert into private.party_purses (campaign_id, carrier, base) values (p_campaign, p_carrier, p_base) returning * into v_p; end if;
  return v_p;
end $$;

-- Move coins in one step. p_from: {"new": true} for found gold, {"character": id} for your own coins, or a place.
-- p_to: a list of {"coins": …} with a place, "character", or "spent": true. Putting gold in is open to everyone;
-- taking it from the party needs the gold permission.
create function public.party_gold(p_campaign uuid, p_from jsonb, p_to jsonb, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.hold_party(p_campaign); v_party boolean; v_from record; v_to record; v_t jsonb; v_coins jsonb; v_total jsonb := '{}';
  v_c private.characters; v_p private.party_purses;
begin
  if jsonb_typeof(p_from) is distinct from 'object' or jsonb_typeof(p_to) is distinct from 'array' or jsonb_array_length(p_to) not between 1 and 25 then raise exception 'bad_data'; end if;
  v_party := not (p_from ? 'new' or p_from ? 'character');
  if v_party and not private.may(p_campaign, v_me, 'gold') then raise exception 'no_permission'; end if;
  for v_t in select value from jsonb_array_elements(p_to) loop
    perform private.check_coins(v_t -> 'coins');
    if not v_party and (v_t ? 'character' or v_t ? 'spent') then raise exception 'bad_data'; end if;
    v_total := private.add_coins(v_total, v_t -> 'coins', 1);
  end loop;

  if v_party then
    select * into v_from from private.place(p_campaign, p_from);
    v_p := private.purse(p_campaign, v_from.o_carrier, v_from.o_base);
    update private.party_purses p set coins = private.add_coins(p.coins, v_total, -1) where p.id = v_p.id;
  elsif p_from ? 'character' then
    v_c := private.party_character(p_campaign, (p_from ->> 'character')::uuid, true, p_format);
    perform private.party_save(v_c.id, v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', v_total, -1)));
  end if;

  for v_t in select value from jsonb_array_elements(p_to) order by value ->> 'character' loop -- always held in the same order
    v_coins := v_t -> 'coins';
    if v_t ? 'spent' then
      perform private.log_event(p_campaign, null, 'gold', 'Spent ' || private.say_coins(v_coins) || ' of the party gold');
    elsif v_t ? 'character' then
      v_c := private.party_character(p_campaign, (v_t ->> 'character')::uuid, false, p_format);
      perform private.party_save(v_c.id, v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', v_coins, 1)));
      perform private.log_event(p_campaign, v_c.id, 'gold', case when v_c.owner = v_me then 'Took ' else 'Was given ' end || private.say_coins(v_coins) || ' from the party gold');
    else
      select * into v_to from private.place(p_campaign, v_t);
      v_p := private.purse(p_campaign, v_to.o_carrier, v_to.o_base);
      update private.party_purses p set coins = private.add_coins(p.coins, v_coins, 1) where p.id = v_p.id;
      if p_from ? 'character' then perform private.log_event(p_campaign, (p_from ->> 'character')::uuid, 'gold', 'Put ' || private.say_coins(v_coins) || ' in the party gold');
      elsif p_from ? 'new' then perform private.log_event(p_campaign, null, 'gold', 'Added ' || private.say_coins(v_coins) || ' to the party gold');
      else perform private.log_event(p_campaign, null, 'gold', 'Moved ' || private.say_coins(v_coins) || ' of the party gold to ' || v_to.o_name); end if;
    end if;
  end loop;
  -- empty purses go
  delete from private.party_purses p where p.campaign_id = p_campaign and not exists (select 1 from jsonb_each_text(p.coins) c where c.value::numeric > 0);
end $$;

-- ---------- what the app fetches ----------

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash,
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

-- The party's things and roles, fetched when `stash` says they changed.
create function public.get_party_stash(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.stash, 'dm_only', c.dm_only,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'items', i.items, 'carrier', i.carrier, 'base', i.base, 'by', i.added_by) order by i.created_at), '[]') from private.party_items i where i.campaign_id = c.id),
    'purses', (select coalesce(jsonb_agg(jsonb_build_object('coins', p.coins, 'carrier', p.carrier, 'base', p.base) order by p.id), '[]') from private.party_purses p where p.campaign_id = c.id),
    'bases', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'reachable', b.reachable) order by b.created_at), '[]') from private.campaign_bases b where b.campaign_id = c.id),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'perms', r.perms,
        'holders', (select coalesce(jsonb_agg(h.character_id), '[]') from private.campaign_role_holders h where h.role_id = r.id)) order by r.created_at), '[]') from private.campaign_roles r where r.campaign_id = c.id))
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.save_role(uuid, uuid, text, text[])', 'public.delete_role(uuid, uuid)', 'public.set_dm_only(uuid, text[])', 'public.assign_role(uuid, uuid, boolean)',
    'public.save_base(uuid, uuid, text, boolean)', 'public.delete_base(uuid, uuid)', 'public.party_add(uuid, jsonb, jsonb, text, boolean)',
    'public.party_give(uuid, text, numeric, jsonb, text, boolean, int)', 'public.party_take(uuid, uuid, numeric, text, boolean, int)',
    'public.party_move(uuid, numeric, jsonb, text, boolean)', 'public.party_remove(uuid, numeric, text)', 'public.party_gold(uuid, jsonb, jsonb, int)',
    'public.party_state(jsonb)', 'public.get_party_stash(uuid)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
