-- Permissions, one for each kind of thing, and a role called Everyone that every character always has. A role nobody
-- holds no longer opens its job to all: what everybody may do is what Everyone allows.

-- ---------- the permissions ----------

create or replace function private.check_perms(p_perms text[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_perms is null or cardinality(p_perms) > 25 or not p_perms <@ array['gold_add', 'gold_take', 'gold_manage', 'items_add', 'items_take', 'items_move', 'items_remove', 'custom_add', 'custom_edit',
    'food', 'storage', 'time_pass', 'time_set', 'rest_start', 'downtime_start', 'split', 'turns_start', 'fights_run', 'quests_add', 'quests_complete', 'quests_edit', 'rewards', 'casts', 'homebrew', 'roles']
  then raise exception 'bad_data'; end if;
end $$;

alter table private.campaign_roles add column everyone boolean not null default false;
create unique index campaign_roles_everyone on private.campaign_roles (campaign_id) where everyone;

-- What a campaign starts with. The DM can change all of it, and remove any but Everyone.
create function private.starting_roles() returns table (n int, everyone boolean, name text, perms text[])
language sql immutable set search_path = '' as $$
  values (1, true, 'Everyone', array['gold_add', 'items_add', 'items_take', 'items_move', 'custom_add', 'food', 'split', 'turns_start', 'casts', 'homebrew']),
    (2, false, 'Party leader', array['roles']),
    (3, false, 'Gold keeper', array['gold_take', 'gold_manage']),
    (4, false, 'Quartermaster', array['items_remove', 'custom_edit', 'storage']),
    (5, false, 'Timekeeper', array['time_pass', 'time_set', 'rest_start', 'downtime_start']),
    (6, false, 'Quest keeper', array['quests_add', 'quests_complete', 'quests_edit', 'rewards'])
$$;
create or replace function private.standard_roles() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.campaign_roles (campaign_id, everyone, name, perms, created_at) select new.id, s.everyone, s.name, s.perms, clock_timestamp() + s.n * interval '1 millisecond' from private.starting_roles() s;
  return null;
end $$;

-- ---------- campaigns that already exist ----------

-- Each old permission as the new ones it covered.
create function private.as_new(p_perms text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(x.now order by x.now), '{}') from (values ('roles', 'roles'), ('gold', 'gold_take'), ('gold', 'gold_manage'),
    ('items', 'items_take'), ('items', 'items_move'), ('items', 'items_remove'), ('items', 'custom_edit'), ('items', 'food'),
    ('time', 'time_pass'), ('time', 'time_set'), ('time', 'rest_start'), ('time', 'downtime_start'),
    ('quests', 'quests_add'), ('quests', 'quests_complete'), ('quests', 'quests_edit'), ('quests', 'rewards')) x (was, now) where x.was = any (p_perms)
$$;
-- Everyone allows what every player could do until now, so nobody gains or loses anything: what was open to all, and
-- the jobs nobody held a role for, unless the DM kept them.
insert into private.campaign_roles (campaign_id, everyone, name, perms)
  select c.id, true, 'Everyone', array['gold_add', 'items_add', 'custom_add', 'split', 'turns_start', 'casts', 'homebrew'] || private.as_new((
    select coalesce(array_agg(p.p), '{}') from unnest(array['gold', 'items', 'time', 'quests']) p (p) where p.p <> all (c.dm_only)
      and not exists (select 1 from private.campaign_role_holders h join private.campaign_roles r on r.id = h.role_id where h.campaign_id = c.id and p.p = any (r.perms))))
  from private.campaigns c;
-- a job the DM kept wasn't given by any role
update private.campaign_roles r set perms = private.as_new((select coalesce(array_agg(p.p), '{}') from unnest(r.perms) p (p) where p.p <> all (c.dm_only)))
  from private.campaigns c where c.id = r.campaign_id and not r.everyone;
-- they were made at the same moment, so this keeps their order from changing
update private.campaign_roles r set created_at = r.created_at + s.n * interval '1 millisecond' from private.starting_roles() s where lower(s.name) = lower(r.name) and not r.everyone;
drop function private.as_new(text[]);
drop function public.set_dm_only(uuid, text[]);
alter table private.campaigns drop column dm_only;

-- ---------- who may do what ----------

-- The DM always may. Otherwise it's what Everyone allows, and the roles any of the player's characters hold.
create or replace function private.may(p_campaign uuid, p_user uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_dm(p_campaign, p_user) or (private.in_campaign(p_campaign, p_user) and exists (
    select 1 from private.campaign_roles r where r.campaign_id = p_campaign and p_perm = any (r.perms) and (r.everyone or exists (
      select 1 from private.campaign_role_holders h join private.campaign_members m on m.character_id = h.character_id where h.role_id = r.id and m.user_id = p_user))))
$$;
create function private.need(p_campaign uuid, p_user uuid, p_perm text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.may(p_campaign, p_user, p_perm) then raise exception 'no_permission'; end if;
end $$;
create function private.is_mine(p_character uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.campaign_members m where m.character_id = p_character and m.user_id = auth.uid())
$$;

-- Everyone keeps its name, and can't hand out roles, or anyone could give themselves any of them.
create or replace function public.save_role(p_campaign uuid, p_id uuid, p_name text, p_perms text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign); perform private.check_perms(p_perms);
  if p_id is null then
    if (select count(*) from private.campaign_roles r where r.campaign_id = p_campaign) >= 20 then raise exception 'too_many'; end if;
    insert into private.campaign_roles (campaign_id, name, perms) values (p_campaign, trim(p_name), p_perms);
  else
    if 'roles' = any (p_perms) and exists (select 1 from private.campaign_roles r where r.id = p_id and r.everyone) then raise exception 'bad_data'; end if;
    update private.campaign_roles r set name = case when r.everyone then r.name else trim(p_name) end, perms = p_perms where r.id = p_id and r.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
  end if;
end $$;

create or replace function public.delete_role(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  delete from private.campaign_roles r where r.id = p_id and r.campaign_id = p_campaign and not r.everyone;
end $$;

-- Everyone and the starting roles allow what they do in a new campaign, and any that are missing come back. Who holds
-- them, and roles the DM made, stay as they are.
create function public.reset_roles(p_campaign uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  update private.campaign_roles r set perms = s.perms from private.starting_roles() s where r.campaign_id = p_campaign and r.everyone = s.everyone and lower(r.name) = lower(s.name);
  insert into private.campaign_roles (campaign_id, name, perms, created_at) select p_campaign, s.name, s.perms, clock_timestamp() + s.n * interval '1 millisecond' from private.starting_roles() s
    where not exists (select 1 from private.campaign_roles r where r.campaign_id = p_campaign and r.everyone = s.everyone and lower(r.name) = lower(s.name));
end $$;

create or replace function public.assign_role(p_role uuid, p_character uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_r private.campaign_roles;
begin
  select * into v_r from private.campaign_roles r where r.id = p_role;
  if not found then raise exception 'not_found'; end if;
  perform private.hold_party(v_r.campaign_id);
  select * into v_r from private.campaign_roles r where r.id = p_role; -- as it is now that nobody else can change it
  if not found or v_r.everyone or not exists (select 1 from private.campaign_members m where m.character_id = p_character and m.campaign_id = v_r.campaign_id) then raise exception 'not_found'; end if;
  if not private.may(v_r.campaign_id, v_me, 'roles') or ('roles' = any (v_r.perms) and not private.is_dm(v_r.campaign_id, v_me)) then raise exception 'no_permission'; end if;
  if p_on then
    insert into private.campaign_role_holders (role_id, character_id, campaign_id) values (p_role, p_character, v_r.campaign_id) on conflict do nothing;
  else
    delete from private.campaign_role_holders h where h.role_id = p_role and h.character_id = p_character;
  end if;
  if found then perform private.log_event(v_r.campaign_id, p_character, 'role', case when p_on then 'Is now ' else 'Is no longer ' end || v_r.name); end if;
end $$;

-- ---------- storage ----------

create or replace function public.save_base(p_campaign uuid, p_id uuid, p_name text, p_reachable boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old private.campaign_bases;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'storage');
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
create or replace function public.delete_base(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'storage');
  delete from private.campaign_bases b where b.id = p_id and b.campaign_id = p_campaign returning b.name into v_name;
  if found then perform private.log_event(p_campaign, null, 'base', 'Removed a base: ' || v_name); end if;
end $$;

-- ---------- items ----------

-- Putting something in: made-up items have a permission of their own.
create function private.need_add(p_campaign uuid, p_user uuid, p_items jsonb) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(p_items) e where e.value ? 'custom') then perform private.need(p_campaign, p_user, 'custom_add'); end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where not e.value ? 'custom') then perform private.need(p_campaign, p_user, 'items_add'); end if;
end $$;

-- The item, if this player may do this with it where it is. Whoever carries it can always take it back or put it down.
drop function private.item_for(uuid);
create function private.item_for(p_item uuid, p_perm text, p_carrier_may boolean) returns private.party_items
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items; v_me uuid;
begin
  select * into v_i from private.party_items i where i.id = p_item;
  if not found then raise exception 'gone'; end if;
  v_me := private.hold_party(v_i.campaign_id);
  select * into v_i from private.party_items i where i.id = p_item; -- someone may have taken it while we waited
  if not found then raise exception 'gone'; end if;
  if not (p_carrier_may and private.is_mine(v_i.carrier)) then perform private.need(v_i.campaign_id, v_me, p_perm); end if;
  perform private.place(v_i.campaign_id, jsonb_build_object('base', v_i.base));
  return v_i;
end $$;

create or replace function public.party_add(p_campaign uuid, p_items jsonb, p_to jsonb, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_to record; v_ask boolean; v_id uuid;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'bad_data'; end if;
  perform private.need_add(p_campaign, v_me, p_items);
  select * into v_to from private.place(p_campaign, p_to);
  v_ask := private.asks_first(p_campaign, v_to.o_carrier);
  v_id := private.put_items(p_campaign, private.fresh_items(p_items), case when not v_ask then v_to.o_carrier end, v_to.o_base, private.name_of(v_me), p_stack);
  if v_ask then perform private.ask_to_carry(p_campaign, v_to.o_carrier, v_id, (p_items #>> '{0,qty}')::numeric, p_name, p_stack); end if;
  perform private.log_event(p_campaign, null, 'item', 'Added ' || private.amount_of((p_items #>> '{0,qty}')::numeric, p_name) || ' to the party inventory');
end $$;
create or replace function public.party_give(p_character uuid, p_uid text, p_qty numeric, p_to jsonb, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid; v_camp uuid; v_c private.characters; v_to record; v_s record; v_ask boolean; v_id uuid;
begin
  select m.campaign_id into v_camp from private.campaign_members m where m.character_id = p_character and m.user_id = private.me();
  if not found then raise exception 'not_found'; end if;
  v_me := private.hold_party(v_camp);
  v_c := private.party_character(v_camp, p_character, true, p_format);
  select * into v_to from private.place(v_camp, p_to);
  select * into v_s from private.split_out(v_c.data, p_uid, p_qty);
  perform private.need_add(v_camp, v_me, v_s.o_group);
  v_ask := private.asks_first(v_camp, v_to.o_carrier);
  v_id := private.put_items(v_camp, private.fresh_items(v_s.o_group), case when v_ask then p_character else v_to.o_carrier end, v_to.o_base, private.name_of(v_me), p_stack);
  if v_ask then perform private.ask_to_carry(v_camp, v_to.o_carrier, v_id, (v_s.o_group #>> '{0,qty}')::numeric, p_name, p_stack); end if;
  perform private.party_save(p_character, v_c.data || jsonb_build_object('inventory', v_s.o_left));
  perform private.log_event(v_camp, p_character, 'item', 'Gave ' || private.amount_of((v_s.o_group #>> '{0,qty}')::numeric, p_name) || ' to the party');
end $$;
create or replace function public.party_take(p_item uuid, p_character uuid, p_qty numeric, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items; v_c private.characters; v_items jsonb; v_qty numeric;
begin
  v_i := private.item_for(p_item, 'items_take', true);
  v_c := private.party_character(v_i.campaign_id, p_character, not private.is_dm(v_i.campaign_id, auth.uid()), p_format);
  v_items := private.fresh_items(private.take_items(v_i, p_qty)); v_qty := (v_items #>> '{0,qty}')::numeric;
  perform private.party_save(p_character, private.add_items(v_c.data, v_items, p_stack));
  perform private.log_event(v_i.campaign_id, p_character, 'item', case when v_c.owner = auth.uid() then 'Took ' else 'Was given ' end || private.amount_of(v_qty, p_name) || ' from the party inventory');
end $$;
create or replace function public.party_move(p_item uuid, p_qty numeric, p_to jsonb, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items := private.item_for(p_item, 'items_move', true); v_to record; v_items jsonb;
begin
  select * into v_to from private.place(v_i.campaign_id, p_to);
  if v_to.o_carrier is not distinct from v_i.carrier and v_to.o_base is not distinct from v_i.base then return; end if;
  if private.asks_first(v_i.campaign_id, v_to.o_carrier) then
    perform private.ask_to_carry(v_i.campaign_id, v_to.o_carrier, v_i.id, p_qty, p_name, p_stack);
    return;
  end if;
  v_items := private.take_items(v_i, p_qty);
  perform private.put_items(v_i.campaign_id, private.fresh_items(v_items), v_to.o_carrier, v_to.o_base, v_i.added_by, p_stack);
  perform private.log_event(v_i.campaign_id, v_to.o_carrier, 'item', private.amount_of((v_items #>> '{0,qty}')::numeric, p_name)
    || case when v_to.o_carrier is not null then ': now carrying it for the party' when v_to.o_base is not null then ' moved to ' || v_to.o_name else ' put down, with nobody carrying it' end);
end $$;
create or replace function public.party_remove(p_item uuid, p_qty numeric, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items := private.item_for(p_item, 'items_remove', false); v_items jsonb;
begin
  v_items := private.take_items(v_i, p_qty);
  perform private.log_event(v_i.campaign_id, null, 'item', 'Removed ' || private.amount_of((v_items #>> '{0,qty}')::numeric, p_name) || ' from the party inventory');
end $$;

-- ---------- gold ----------

-- A gift of the party's own coins, which the player it's for has to accept like any other.
alter table private.gifts add column party boolean not null default false;

-- As before, with a permission for each thing: adding, taking for a character, and the rest (sharing out, spending,
-- moving). Whoever carries gold can always take it back or put it down. Another player's character is asked first.
create or replace function public.party_gold(p_campaign uuid, p_from jsonb, p_to jsonb, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.hold_party(p_campaign); v_party boolean; v_from record; v_to record; v_t jsonb; v_coins jsonb; v_total jsonb := '{}';
  v_c private.characters; v_p private.party_purses; v_ask boolean; v_own boolean;
begin
  if jsonb_typeof(p_from) is distinct from 'object' or jsonb_typeof(p_to) is distinct from 'array' or jsonb_array_length(p_to) not between 1 and 25 then raise exception 'bad_data'; end if;
  v_party := not (p_from ? 'new' or p_from ? 'character');
  select null::uuid o_carrier, null::uuid o_base, null::text o_name into v_from;
  if not v_party then perform private.need(p_campaign, v_me, 'gold_add'); end if;
  for v_t in select value from jsonb_array_elements(p_to) loop
    perform private.check_coins(v_t -> 'coins');
    if not v_party and (v_t ? 'character' or v_t ? 'spent') then raise exception 'bad_data'; end if;
    if v_party then
      v_own := private.is_mine((p_from ->> 'carrier')::uuid) and not v_t ? 'spent' and (not v_t ? 'character' or private.is_mine((v_t ->> 'character')::uuid));
      if not v_own then perform private.need(p_campaign, v_me, case when v_t ? 'character' and jsonb_array_length(p_to) = 1 then 'gold_take' else 'gold_manage' end); end if;
    end if;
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
    elsif v_t ? 'character' and private.asks_first(p_campaign, (v_t ->> 'character')::uuid) then
      if not exists (select 1 from private.campaign_members m where m.character_id = (v_t ->> 'character')::uuid and m.campaign_id = p_campaign) then raise exception 'not_found'; end if;
      insert into private.gifts (id, campaign_id, giver, target, coins, name, party, from_carrier, from_base)
        values (gen_random_uuid(), p_campaign, private.asker(p_campaign), (v_t ->> 'character')::uuid, v_coins, 'Coins', true, v_from.o_carrier, v_from.o_base);
      v_p := private.purse(p_campaign, v_from.o_carrier, v_from.o_base); -- it stays there until they accept
      update private.party_purses p set coins = private.add_coins(p.coins, v_coins, 1) where p.id = v_p.id;
    elsif v_t ? 'character' then
      v_c := private.party_character(p_campaign, (v_t ->> 'character')::uuid, false, p_format);
      perform private.party_save(v_c.id, v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', v_coins, 1)));
      perform private.log_event(p_campaign, v_c.id, 'gold', case when v_c.owner = v_me then 'Took ' else 'Was given ' end || private.say_coins(v_coins) || ' from the party gold');
    else
      select * into v_to from private.place(p_campaign, v_t);
      -- until they agree to carry it, it stays with whoever has it, or with nobody when it's new
      v_ask := private.asks_first(p_campaign, v_to.o_carrier) and not (v_party and v_from.o_carrier is not distinct from v_to.o_carrier);
      if v_ask then
        perform private.ask_to_carry_coins(p_campaign, v_to.o_carrier, v_coins,
          case when v_party then v_from.o_carrier when p_from ? 'character' then (p_from ->> 'character')::uuid end, case when v_party then v_from.o_base end);
        select * into v_to from private.place(p_campaign, case when v_party then jsonb_build_object('carrier', v_from.o_carrier, 'base', v_from.o_base)
          when p_from ? 'character' then jsonb_build_object('carrier', p_from -> 'character') else '{}' end);
      end if;
      v_p := private.purse(p_campaign, v_to.o_carrier, v_to.o_base);
      update private.party_purses p set coins = private.add_coins(p.coins, v_coins, 1) where p.id = v_p.id;
      if p_from ? 'character' then perform private.log_event(p_campaign, (p_from ->> 'character')::uuid, 'gold', 'Put ' || private.say_coins(v_coins) || ' in the party gold');
      elsif p_from ? 'new' then perform private.log_event(p_campaign, null, 'gold', 'Added ' || private.say_coins(v_coins) || ' to the party gold');
      elsif not v_ask then perform private.log_event(p_campaign, null, 'gold', 'Moved ' || private.say_coins(v_coins) || ' of the party gold to ' || v_to.o_name); end if;
    end if;
  end loop;
  -- empty purses go
  delete from private.party_purses p where p.campaign_id = p_campaign and not exists (select 1 from jsonb_each_text(p.coins) c where c.value::numeric > 0);
end $$;
create or replace function public.answer_gift(p_gift uuid, p_answer text, p_format int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_g private.gifts; v_from private.characters; v_to private.characters; v_s record; v_said text; v_i private.party_items; v_p private.party_purses;
begin
  select * into v_g from private.gifts g where g.id = p_gift;
  if not found then return 'gone'; end if;
  perform private.hold_party(v_g.campaign_id);
  select * into v_g from private.gifts g where g.id = p_gift; -- it may have been answered while we waited
  if not found then return 'gone'; end if;
  if p_answer is null or p_answer not in ('accept', 'decline', 'withdraw') then raise exception 'bad_data'; end if;
  if not exists (select 1 from private.campaign_members m where m.user_id = auth.uid() and m.character_id = case when p_answer = 'withdraw' then v_g.giver else v_g.target end) then raise exception 'not_found'; end if;
  if p_answer = 'withdraw' then delete from private.gifts g where g.id = p_gift; return 'done'; end if;
  v_said := coalesce(private.say_coins(v_g.coins), private.amount_of((v_g.items #>> '{0,qty}')::numeric, v_g.name));
  if p_answer = 'decline' then
    delete from private.gifts g where g.id = p_gift;
    perform private.log_event(v_g.campaign_id, v_g.target, 'item', 'Turned down ' || case when v_g.carry then 'carrying ' else '' end || v_said || case when v_g.carry then ' for the party, asked by ' when v_g.party then ' of the party gold from ' else ' from ' end || (select left(c.data ->> 'name', 60) from private.characters c where c.id = v_g.giver));
    return 'done';
  end if;

  -- something of the party's: it only changes who carries it
  if v_g.carry then
    delete from private.gifts g where g.id = p_gift;
    begin
      if v_g.coins is not null then
        v_p := private.purse(v_g.campaign_id, v_g.from_carrier, v_g.from_base);
        update private.party_purses p set coins = private.add_coins(p.coins, v_g.coins, -1) where p.id = v_p.id;
        v_p := private.purse(v_g.campaign_id, v_g.target, null);
        update private.party_purses p set coins = private.add_coins(p.coins, v_g.coins, 1) where p.id = v_p.id;
        delete from private.party_purses p where p.campaign_id = v_g.campaign_id and not exists (select 1 from jsonb_each_text(p.coins) c where c.value::numeric > 0);
      else
        select * into v_i from private.party_items i where i.id = v_g.party_item;
        perform private.put_items(v_g.campaign_id, private.fresh_items(private.take_items(v_i, case when jsonb_array_length(v_g.items) = 1 then (v_g.items #>> '{0,qty}')::numeric end)),
          v_g.target, null, v_i.added_by, v_g.stack);
      end if;
    exception when raise_exception then return 'gone';
    end;
    perform private.log_event(v_g.campaign_id, v_g.target, case when v_g.coins is null then 'item' else 'gold' end, v_said || ': now carrying it for the party');
    return 'done';
  end if;

  if v_g.party then
    v_to := private.party_character(v_g.campaign_id, v_g.target, true, p_format);
    delete from private.gifts g where g.id = p_gift;
    begin
      v_p := private.purse(v_g.campaign_id, v_g.from_carrier, v_g.from_base);
      update private.party_purses p set coins = private.add_coins(p.coins, v_g.coins, -1) where p.id = v_p.id;
      delete from private.party_purses p where p.campaign_id = v_g.campaign_id and not exists (select 1 from jsonb_each_text(p.coins) c where c.value::numeric > 0);
    exception when raise_exception then return 'gone';
    end;
    perform private.party_save(v_to.id, v_to.data || jsonb_build_object('currency', private.add_coins(v_to.data -> 'currency', v_g.coins, 1)));
    perform private.log_event(v_g.campaign_id, v_g.target, 'gold', 'Accepted ' || v_said || ' from the party gold');
    return 'done';
  end if;

  -- always held in the same order
  if v_g.giver < v_g.target then v_from := private.party_character(v_g.campaign_id, v_g.giver, false, p_format); end if;
  v_to := private.party_character(v_g.campaign_id, v_g.target, true, p_format);
  if v_g.giver > v_g.target then v_from := private.party_character(v_g.campaign_id, v_g.giver, false, p_format); end if;
  delete from private.gifts g where g.id = p_gift;
  begin
    if v_g.coins is not null then
      v_from.data := v_from.data || jsonb_build_object('currency', private.add_coins(v_from.data -> 'currency', v_g.coins, -1));
    else
      select * into v_s from private.split_out(v_from.data, v_g.items #>> '{0,uid}', case when jsonb_array_length(v_g.items) = 1 then (v_g.items #>> '{0,qty}')::numeric end);
      if private.as_offered(v_s.o_group) <> v_g.items then raise exception 'gone'; end if;
      v_from.data := v_from.data || jsonb_build_object('inventory', v_s.o_left);
    end if;
  exception when raise_exception then return 'gone';
  end;
  if v_g.coins is not null then v_to.data := v_to.data || jsonb_build_object('currency', private.add_coins(v_to.data -> 'currency', v_g.coins, 1));
  else v_to.data := private.add_items(v_to.data, private.fresh_items(v_g.items), v_g.stack); end if;
  perform private.party_save(v_from.id, v_from.data);
  perform private.party_save(v_to.id, v_to.data);
  perform private.log_event(v_g.campaign_id, v_g.giver, case when v_g.coins is null then 'item' else 'gold' end, 'Gave ' || v_said || ' to ' || left(v_to.data ->> 'name', 60));
  return 'done';
end $$;

-- ---------- time ----------

create or replace function public.move_party_time(p_campaign uuid, p_id uuid, p_from bigint, p_kind text, p_seconds bigint, p_rest jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_c private.campaigns; v_went bigint := 0; v_clock bigint; v_q record; v_hours numeric; v_stopped numeric; v_name text;
begin
  perform private.need(p_campaign, v_me, case p_kind when 'rest' then 'rest_start' when 'set' then 'time_set' else 'time_pass' end);
  select * into v_c from private.campaigns c where c.id = p_campaign;
  if v_c.time_id is null then raise exception 'time_off'; end if;
  if p_id is null then raise exception 'bad_data'; end if;
  if exists (select 1 from private.party_steps s where s.campaign_id = p_campaign and s.id = p_id) then return; end if;
  if p_from is distinct from v_c.step then raise exception 'time_moved'; end if;
  if p_kind = 'rest' then
    if jsonb_typeof(p_rest) is distinct from 'object' or coalesce(p_rest ->> 'kind', '') not in ('short', 'long', 'full') or jsonb_typeof(p_rest -> 'hours') is distinct from 'number'
      or (p_rest ? 'stopped' and jsonb_typeof(p_rest -> 'stopped') is distinct from 'number') then raise exception 'bad_data'; end if;
    v_hours := (p_rest ->> 'hours')::numeric; v_stopped := (p_rest ->> 'stopped')::numeric;
    if v_hours not between 0.1 and 1000 or (v_stopped is not null and (v_stopped < 0.1 or v_stopped >= v_hours)) then raise exception 'bad_data'; end if;
    p_rest := jsonb_strip_nulls(jsonb_build_object('kind', p_rest ->> 'kind', 'hours', v_hours, 'stopped', v_stopped));
    v_went := round(coalesce(v_stopped, v_hours) * 3600);
  elsif p_kind = 'pass' then
    if p_seconds is null or p_seconds not between 1 and 316224000 then raise exception 'bad_data'; end if;
    v_went := p_seconds; p_rest := null;
  elsif p_kind = 'set' then
    if p_seconds is null or p_seconds not between 0 and 100000000000 then raise exception 'bad_data'; end if;
    p_rest := null;
  else raise exception 'bad_data'; end if;
  v_clock := case when p_kind = 'set' then p_seconds else v_c.clock + v_went end;
  if v_clock > 100000000000 then raise exception 'bad_data'; end if;
  insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, rest) values (p_campaign, v_c.step + 1, p_id, p_kind, v_went, v_clock, p_rest);
  update private.campaigns c set step = v_c.step + 1, clock = v_clock where c.id = p_campaign;
  -- steps everyone has been through aren't needed, but an older copy of a character can be brought back, so some stay
  delete from private.party_steps s where s.campaign_id = p_campaign and (s.n <= v_c.step - 5000 or (s.n <= v_c.step - 200 and s.n <= coalesce(
    (select min(private.time_step(ch.data, private.time_key(v_c.time_id, m.joined_at))) from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign), v_c.step)));

  v_name := case p_rest ->> 'kind' when 'short' then 'Short Rest' when 'long' then 'Long Rest' when 'full' then 'Full Rest' end;
  if p_kind = 'rest' then
    perform private.log_event(p_campaign, null, 'time', case when v_stopped is null then 'Party ' || v_name || ': ' || private.span_text(v_went) else 'Party ' || v_name || ' broken off after ' || private.span_text(v_went) end || '. It''s now ' || private.clock_text(v_clock));
  elsif p_kind = 'set' then perform private.log_event(p_campaign, null, 'time', 'Set party time to ' || private.clock_text(v_clock));
  elsif v_went >= 60 then perform private.log_event(p_campaign, null, 'time', private.span_text(v_went) || ' passed. It''s now ' || private.clock_text(v_clock));
  end if;
  if p_kind <> 'set' then
    for v_q in select q.id, q.data from private.party_quests q where q.campaign_id = p_campaign and q.data ->> 'status' = 'active' and jsonb_typeof(q.data -> 'deadline') = 'number'
      and (q.data ->> 'deadline')::numeric > v_c.clock and (q.data ->> 'deadline')::numeric <= v_clock order by q.created_at
    loop perform private.log_event(p_campaign, null, 'quest', 'Deadline passed: ' || private.quest_name(v_q.data), false, jsonb_build_object('quest', v_q.id)); end loop;
  end if;
end $$;

-- ---------- quests ----------

-- Whoever adds a quest can go on writing it, without being able to change everyone else's.
alter table private.party_quests add column author uuid references auth.users (id) on delete set null;
create index party_quests_author on private.party_quests (author);

-- A quest without what completing it changes, or its links, which other quests can add to.
create function private.quest_text(p_data jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select p_data - array['status', 'endReason', 'endedAt', 'links'] || jsonb_build_object('objectives', (select coalesce(jsonb_agg(o.value - 'done' order by o.ordinality), '[]') from jsonb_array_elements(p_data -> 'objectives') with ordinality o))
$$;
-- Whether it ends or reopens a quest, or ticks one of its objectives.
create function private.quest_moves(p_old jsonb, p_new jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select (p_old -> 'status', p_old -> 'endReason') is distinct from (p_new -> 'status', p_new -> 'endReason') or exists (
    select 1 from jsonb_array_elements(p_old -> 'objectives') o join jsonb_array_elements(p_new -> 'objectives') n on n.value ->> 'id' = o.value ->> 'id'
    where coalesce(o.value -> 'done', 'false') <> coalesce(n.value -> 'done', 'false'))
$$;

create or replace function public.save_quest(p_campaign uuid, p_id text, p_base bigint, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_q private.party_quests; v_text text;
begin
  perform private.check_quest(p_id, p_data);
  select * into v_q from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id;
  if v_q.id is null then
    if p_base <> 0 then return jsonb_build_object('gone', true); end if;
    perform private.need(p_campaign, v_me, 'quests_add');
    if (select count(*) from private.party_quests q where q.campaign_id = p_campaign) >= 200 then raise exception 'quests_full'; end if;
    insert into private.party_quests (campaign_id, id, data, author) values (p_campaign, p_id, p_data, v_me);
  else
    if v_q.data = p_data then return jsonb_build_object('version', v_q.version); end if;
    if p_base is distinct from v_q.version then return jsonb_build_object('conflict', true); end if;
    if private.quest_text(v_q.data) is distinct from private.quest_text(p_data) then
      perform private.need(p_campaign, v_me, case when v_q.author = v_me then 'quests_add' else 'quests_edit' end);
    end if;
    if private.quest_moves(v_q.data, p_data) then perform private.need(p_campaign, v_me, 'quests_complete');
    elsif not (private.may(p_campaign, v_me, 'quests_add') or private.may(p_campaign, v_me, 'quests_edit') or private.may(p_campaign, v_me, 'quests_complete')) then raise exception 'no_permission'; end if;
    update private.party_quests q set data = p_data, version = q.version + 1 where q.campaign_id = p_campaign and q.id = p_id;
  end if;
  v_text := private.quest_news(v_q.data, p_data);
  -- writing a quest up saves many times: one line does for each spell of it
  if v_text is null and trim(p_data ->> 'name') <> '' and v_q.data - array['links', 'objectives'] is distinct from p_data - array['links', 'objectives']
    and not exists (select 1 from private.campaign_events e where e.campaign_id = p_campaign and e.actor = v_me and e.kind = 'quest' and e.data ->> 'quest' = p_id and e.at > now() - interval '10 minutes')
  then v_text := 'Quest updated: ' || private.quest_name(p_data); end if;
  if v_text is not null then perform private.log_event(p_campaign, null, 'quest', v_text, false, jsonb_build_object('quest', p_id)); end if;
  return jsonb_build_object('version', coalesce(v_q.version, 0) + 1);
end $$;
create or replace function public.delete_quest(p_campaign uuid, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_data jsonb;
begin
  perform private.need(p_campaign, v_me, case when exists (select 1 from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id and q.author = v_me) then 'quests_add' else 'quests_edit' end);
  delete from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id returning q.data into v_data;
  if v_data is not null and trim(v_data ->> 'name') <> '' then perform private.log_event(p_campaign, null, 'quest', 'Quest removed: ' || private.quest_name(v_data)); end if;
end $$;
create or replace function public.get_party_quests(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.quests, 'quests', (select coalesce(jsonb_agg(jsonb_build_object('version', q.version, 'data', q.data, 'mine', q.author is not distinct from private.me()) order by q.created_at desc), '[]') from private.party_quests q where q.campaign_id = c.id))
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

-- ---------- buffs and homebrew ----------

create or replace function public.send_casts(p_campaign uuid, p_caster uuid, p_group uuid, p_to jsonb, p_what jsonb, p_concentration boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_c private.characters; v_ids uuid[];
begin
  perform private.check_cast(p_what);
  if p_group is null or jsonb_typeof(p_to) is distinct from 'array' or jsonb_array_length(p_to) not between 1 and 20 then raise exception 'bad_data'; end if;
  if p_caster is null then
    if not private.is_dm(p_campaign, v_me) or p_concentration then raise exception 'not_found'; end if;
  else
    perform private.need(p_campaign, v_me, 'casts');
    -- held until this is done, so concentration can't end unnoticed in between
    v_c := private.party_character(p_campaign, p_caster, true, p_format);
    if p_concentration and private.concentrating_on(v_c.data) is distinct from p_group::text then raise exception 'cant_concentrate'; end if;
  end if;
  if exists (select 1 from private.casts x where x.group_id = p_group) then return; end if;
  if (select count(distinct m.character_id) from private.campaign_members m where m.campaign_id = p_campaign and p_to ? m.character_id::text) <> jsonb_array_length(p_to) then raise exception 'not_found'; end if;
  delete from private.casts x where x.campaign_id = p_campaign and x.created_at < now() - interval '30 days' and (x.status not in ('waiting', 'applied') or (x.status = 'applied' and not private.lasts(x.what)));
  if (select count(*) from private.casts x where x.campaign_id = p_campaign and x.status = 'waiting') + jsonb_array_length(p_to) > 200 then raise exception 'casts_full'; end if;
  with i as (insert into private.casts (group_id, campaign_id, caster, caster_user, caster_name, target, what, concentration)
    select p_group, p_campaign, p_caster, v_me, coalesce(left(v_c.data ->> 'name', 60), 'The DM'), t.value::uuid, p_what, p_concentration from jsonb_array_elements_text(p_to) t returning id)
  select array_agg(i.id) into v_ids from i;
  perform private.log_event(p_campaign, p_caster, 'cast', trim(p_what ->> 'name') || ' on ' || private.names_of(v_ids)
    || coalesce(': ' || nullif(concat_ws(', ', (p_what ->> 'heal') || ' healing', (p_what ->> 'temp') || ' temporary hit points'), ''), ''));
end $$;
create or replace function public.submit_homebrew(p_campaign uuid, p_key text, p_kind text, p_name text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_dm boolean := private.is_dm(p_campaign, v_me); v_id uuid;
begin
  if not private.in_campaign(p_campaign, v_me) then raise exception 'not_found'; end if;
  perform private.need(p_campaign, v_me, 'homebrew');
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

-- ---------- what the app fetches ----------

-- dm_only is for copies of the app from before Everyone, which look for it.
create or replace function public.get_party_stash(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.stash, 'dm_only', '[]'::jsonb,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'items', i.items, 'carrier', i.carrier, 'base', i.base, 'by', i.added_by) order by i.created_at), '[]') from private.party_items i where i.campaign_id = c.id),
    'purses', (select coalesce(jsonb_agg(jsonb_build_object('coins', p.coins, 'carrier', p.carrier, 'base', p.base) order by p.id), '[]') from private.party_purses p where p.campaign_id = c.id),
    'bases', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'reachable', b.reachable) order by b.created_at), '[]') from private.campaign_bases b where b.campaign_id = c.id),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'perms', r.perms, 'everyone', r.everyone,
        'holders', (select coalesce(jsonb_agg(h.character_id), '[]') from private.campaign_role_holders h where h.role_id = r.id)) order by r.everyone desc, r.created_at), '[]') from private.campaign_roles r where r.campaign_id = c.id))
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;
-- As before, and says which gifts are of the party's own coins.
create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests,
    'invite', case when c.dm = private.me() then c.invite end,
    'waiting', case when c.dm = private.me() then (select count(*) from private.campaign_homebrew h where h.campaign_id = c.id and h.status = 'waiting') end,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('character', m.character_id, 'player', private.name_of(m.user_id), 'mine', m.user_id = private.me(),
        'card', m.card, 'version', ch.version, 'visibility', case when m.user_id = private.me() then m.visibility end,
        'gift_from', case when m.user_id = private.me() then m.gift_from end,
        'name', left(ch.data ->> 'name', 60), 'folder', m.user_id,
        -- null = hidden from this player
        'coins', case when m.user_id = private.me() or private.shows(m.visibility, 'currency', case when c.dm = private.me() then 'dm' else 'all' end)
          then case when jsonb_typeof(ch.data -> 'currency') = 'object' then ch.data -> 'currency' else '{}' end end,
        'portrait', (select jsonb_build_object('img', p.key, 'file', p.value) from jsonb_each_text(ch.pictures) p where p.key = ch.data #>> '{portrait,img}'),
        'time', case when m.user_id = private.me() then private.time_key(c.time_id, m.joined_at) end, 'step', private.time_step(ch.data, private.time_key(c.time_id, m.joined_at))) order by m.joined_at), '[]')
      from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'character', e.character_id, 'who', e.actor_name, 'mine', e.actor = private.me(), 'about_me', e.subject = private.me(),
        'name', e.character_name, 'kind', e.kind, 'text', e.text, 'data', e.data, 'private', e.private, 'at', e.at) order by e.id desc), '[]')
      from (select * from private.campaign_events x where x.campaign_id = c.id and x.id > coalesce((p_since ->> c.id::text)::bigint, 0)
        and (not x.private or c.dm = private.me() or x.subject = private.me() or x.actor = private.me())
        order by x.id desc limit 200) e),
    -- what waits for this player's characters, and what they have on others
    'casts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'group', x.group_id, 'to', x.target, 'from', x.caster, 'by', x.caster_name, 'what', x.what,
        'concentration', x.concentration, 'status', x.status, 'step', x.step, 'mine', x.caster_user = private.me()) order by x.created_at, x.id), '[]')
      from private.casts x join private.campaign_members t on t.character_id = x.target
      where x.campaign_id = c.id and ((x.status = 'waiting' and t.user_id = private.me())
        or (x.caster_user = private.me() and (x.status = 'waiting' or (x.status = 'applied' and private.lasts(x.what)))))),
    -- casts a character still has on it that have ended, been undone or no longer exist
    'over', (select coalesce(jsonb_object_agg(o.id, o.ids), '{}') from (
      select ch.id, jsonb_agg(f.id) ids from private.campaign_members m join private.characters ch on ch.id = m.character_id, private.cast_ids(ch.data) f (id)
      where m.campaign_id = c.id and m.user_id = private.me() and not exists (select 1 from private.casts x where x.id::text = f.id and x.target = ch.id and x.status = 'applied')
      group by ch.id) o),
    -- gifts waiting for an answer: to this player's characters, and from them
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'from', g.giver, 'to', g.target, 'items', g.items, 'coins', g.coins, 'name', g.name, 'carry', g.carry, 'party', g.party) order by g.created_at, g.id), '[]')
      from private.gifts g where g.campaign_id = c.id
        and exists (select 1 from private.campaign_members m where m.character_id in (g.giver, g.target) and m.user_id = private.me())),
    -- party time, and what this player's characters haven't been through yet
    'time', case when c.time_id is not null then jsonb_build_object('id', c.time_id, 'step', c.step, 'clock', c.clock, 'start', c.start_date,
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'kind', s.kind, 'seconds', s.seconds, 'clock', s.clock, 'rest', s.rest) order by s.n), '[]')
        from private.party_steps s where s.campaign_id = c.id and s.n > (select min(coalesce(private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)), c.step))
          from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = c.id and m.user_id = private.me()))) end
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
revoke all on function public.reset_roles(uuid) from public, anon;
grant execute on function public.reset_roles(uuid) to authenticated;
