-- Items that look like other items: a Potion of Poison that passes for a Potion of Healing. The entry itself is what it
-- looks like. `odd` is a list of marks, one for each piece of the stack that has one, and what the DM says a marked piece
-- really is stays in private.unidentified_items under that mark, as with unidentified items. The app puts marks on every
-- magic item the DM hands out, so having one says nothing, and pieces with and without them stack together.

-- The marks of a stack, never more than it has pieces.
create function private.odd_of(p_e jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(o.value order by o.ordinality), '{}') from jsonb_array_elements_text(case when jsonb_typeof(p_e -> 'odd') = 'array' then p_e -> 'odd' else '[]' end) with ordinality o where o.ordinality <= (p_e ->> 'qty')::numeric
$$;
-- An entry with this many pieces and these marks.
create function private.with_odd(p_e jsonb, p_qty numeric, p_odd text[]) returns jsonb
language sql immutable set search_path = '' as $$ select (p_e - 'odd') || jsonb_build_object('qty', p_qty) || case when cardinality(p_odd) > 0 then jsonb_build_object('odd', to_jsonb(p_odd)) else '{}' end $$;

-- p_qty pieces of a stack, and the rest of it. Which pieces go looks random, but comes out the same for the same stack.
create function private.split_stack(p_e jsonb, p_qty numeric, out o_part jsonb, out o_left jsonb)
language plpgsql immutable set search_path = '' as $$
declare v_odd text[] := private.odd_of(p_e); v_have numeric := (p_e ->> 'qty')::numeric; v_go text[] := '{}'; v_stay text[] := '{}'; v_need numeric := p_qty; v_pool numeric := v_have; v_chance numeric;
begin
  for v_i in 1 .. cardinality(v_odd) loop
    -- each marked piece goes as often as one picked blindly would
    v_chance := ('x' || substr(md5(coalesce(p_e ->> 'uid', '') || ':' || v_have || ':' || v_i || ':' || v_odd[v_i]), 1, 7))::bit(28)::int / 268435456.0;
    if v_chance * v_pool < v_need then v_go := v_go || v_odd[v_i]; v_need := v_need - 1; else v_stay := v_stay || v_odd[v_i]; end if;
    v_pool := v_pool - 1;
  end loop;
  o_part := private.with_odd(p_e, p_qty, v_go); o_left := private.with_odd(p_e, v_have - p_qty, v_stay);
end $$;
-- A stack with another of the same on it.
create function private.join_stack(p_e jsonb, p_add jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select private.with_odd(p_e, (p_e ->> 'qty')::numeric + (p_add ->> 'qty')::numeric, private.odd_of(p_e) || private.odd_of(p_add)) $$;
create function private.without_odd(p_items jsonb) returns jsonb
language sql immutable set search_path = '' as $$ select jsonb_agg(e.value - 'odd' order by e.ordinality) from jsonb_array_elements(p_items) with ordinality e $$;

-- ---------- as before, with marks kept with their pieces ----------

create or replace function private.same_stack(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select (a - array['uid', 'qty', 'equipped', 'attuned', 'odd']) = (b - array['uid', 'qty', 'equipped', 'attuned', 'odd'])
$$;

create or replace function private.split_out(p_data jsonb, p_uid text, p_qty numeric, out o_group jsonb, out o_left jsonb)
language plpgsql immutable set search_path = '' as $$
declare v_all jsonb := case when jsonb_typeof(p_data -> 'inventory') = 'array' then p_data -> 'inventory' else '[]' end; v_e jsonb; v_have numeric;
begin
  select e.value into v_e from jsonb_array_elements(v_all) e where e.value ->> 'uid' = p_uid limit 1;
  if v_e is null then raise exception 'gone'; end if;
  -- it, then what's in it, then what's in that
  with recursive g (e, depth, n) as (
    select v_e, 0, 0::bigint
    union all
    select x.value, g.depth + 1, x.ordinality from g join jsonb_array_elements(v_all) with ordinality x on x.value ->> 'in' = g.e ->> 'uid' and x.value ->> 'uid' <> p_uid
    where g.depth < 20)
  select jsonb_agg(g.e order by g.depth, g.n) into o_group from g;
  v_have := (v_e ->> 'qty')::numeric;
  if p_qty is not null and p_qty < v_have then
    if p_qty <= 0 or jsonb_array_length(o_group) > 1 then raise exception 'bad_data'; end if;
    select jsonb_build_array(s.o_part), s.o_left into o_group, v_e from private.split_stack(v_e, p_qty) s;
    select jsonb_agg(case when e.value ->> 'uid' = p_uid then v_e else e.value end order by e.ordinality) into o_left
      from jsonb_array_elements(v_all) with ordinality e;
  elsif p_qty > v_have then raise exception 'not_enough';
  else
    select coalesce(jsonb_agg(e.value order by e.ordinality), '[]') into o_left from jsonb_array_elements(v_all) with ordinality e
      where not exists (select 1 from jsonb_array_elements(o_group) g where g.value ->> 'uid' = e.value ->> 'uid');
  end if;
end $$;

create or replace function private.add_items(p_data jsonb, p_items jsonb, p_stack boolean) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_inv jsonb := case when jsonb_typeof(p_data -> 'inventory') = 'array' then p_data -> 'inventory' else '[]' end; v_uid text;
begin
  if p_stack and jsonb_array_length(p_items) = 1 then
    select e.value ->> 'uid' into v_uid from jsonb_array_elements(v_inv) e where private.same_stack(e.value, p_items -> 0) and jsonb_typeof(e.value -> 'qty') = 'number' limit 1;
  end if;
  if v_uid is null then v_inv := v_inv || p_items;
  else
    select jsonb_agg(case when e.value ->> 'uid' = v_uid then private.join_stack(e.value, p_items -> 0) else e.value end order by e.ordinality) into v_inv
      from jsonb_array_elements(v_inv) with ordinality e;
  end if;
  return p_data || jsonb_build_object('inventory', v_inv);
end $$;

create or replace function private.put_items(p_campaign uuid, p_items jsonb, p_carrier uuid, p_base uuid, p_by text, p_stack boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_stack and jsonb_array_length(p_items) = 1 then
    select i.id into v_id from private.party_items i where i.campaign_id = p_campaign and i.carrier is not distinct from p_carrier and i.base is not distinct from p_base
      and jsonb_array_length(i.items) = 1 and private.same_stack(i.items -> 0, p_items -> 0) limit 1;
    if v_id is not null then
      update private.party_items i set items = jsonb_build_array(private.join_stack(i.items -> 0, p_items -> 0)) where i.id = v_id;
      return v_id;
    end if;
  end if;
  insert into private.party_items (campaign_id, items, carrier, base, added_by) values (p_campaign, p_items, p_carrier, p_base, p_by) returning id into v_id;
  if (select count(*) > 500 or sum(octet_length(i.items::text)) > 600000 from private.party_items i where i.campaign_id = p_campaign) then raise exception 'party_full'; end if;
  return v_id;
end $$;

create or replace function private.take_items(p_item private.party_items, p_qty numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_have numeric := (p_item.items #>> '{0,qty}')::numeric; v_s record;
begin
  if p_qty is not null and p_qty <= 0 then raise exception 'bad_data'; end if;
  if p_qty > v_have then raise exception 'not_enough'; end if;
  if p_qty is null or p_qty = v_have then
    delete from private.party_items i where i.id = p_item.id;
    return p_item.items;
  end if;
  if jsonb_array_length(p_item.items) > 1 then raise exception 'bad_data'; end if;
  select * into v_s from private.split_stack(p_item.items -> 0, p_qty);
  update private.party_items i set items = jsonb_build_array(v_s.o_left) where i.id = p_item.id;
  return jsonb_build_array(v_s.o_part);
end $$;

create or replace function public.loot_add(p_id uuid, p_items jsonb, p_coins jsonb, p_stack boolean) returns void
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
    else jsonb_set(l.items, array[v_at::text, '0'], private.join_stack(l.items #> array[v_at::text, '0'], v_new -> 0)) end where l.id = p_id returning * into v_l;
  if jsonb_array_length(v_l.items) > 200 or octet_length(v_l.items::text) > 300000 then raise exception 'loot_full'; end if;
end $$;

create or replace function private.out_of_loot(p_l private.loot_lists, p_uid text, p_qty numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_at int; v_g jsonb; v_have numeric; v_s record;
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
  select * into v_s from private.split_stack(v_g -> 0, p_qty);
  update private.loot_lists l set items = jsonb_set(l.items, array[v_at::text, '0'], v_s.o_left) where l.id = p_l.id;
  return jsonb_build_array(v_s.o_part);
end $$;

create or replace function public.answer_gift(p_gift uuid, p_answer text, p_format int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_g private.gifts; v_from private.characters; v_to private.characters; v_s record; v_said text; v_i private.party_items; v_p private.party_purses; v_items jsonb;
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
    perform private.log_event(v_g.campaign_id, v_g.target, 'item', 'Turned down ' || case when v_g.carry then 'carrying ' else '' end || v_said || case when v_g.carry then ' for the party, asked by ' when v_g.quest is not null then ' from ' || v_g.quest || ', so it stays with the party' when v_g.party then ' of the party gold from ' else ' from ' end || coalesce((select left(c.data ->> 'name', 60) from private.characters c where c.id = v_g.giver), ''));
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
      if v_g.coins is not null then
        v_p := private.purse(v_g.campaign_id, v_g.from_carrier, v_g.from_base);
        update private.party_purses p set coins = private.add_coins(p.coins, v_g.coins, -1) where p.id = v_p.id;
        delete from private.party_purses p where p.campaign_id = v_g.campaign_id and not exists (select 1 from jsonb_each_text(p.coins) c where c.value::numeric > 0);
        v_to.data := v_to.data || jsonb_build_object('currency', private.add_coins(v_to.data -> 'currency', v_g.coins, 1));
      else
        select * into v_i from private.party_items i where i.id = v_g.party_item;
        v_to.data := private.add_items(v_to.data, private.fresh_items(private.take_items(v_i, case when jsonb_array_length(v_g.items) = 1 then (v_g.items #>> '{0,qty}')::numeric end)), v_g.stack);
      end if;
    exception when raise_exception then return 'gone';
    end;
    perform private.party_save(v_to.id, v_to.data);
    perform private.log_event(v_g.campaign_id, v_g.target, case when v_g.coins is null then 'item' else 'gold' end, 'Accepted ' || v_said || ' from ' || coalesce(v_g.quest, 'the party gold'));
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
      v_items := private.as_offered(v_s.o_group); -- the marks may have changed since
      if private.without_odd(v_items) <> private.without_odd(v_g.items) then raise exception 'gone'; end if;
      v_from.data := v_from.data || jsonb_build_object('inventory', v_s.o_left);
    end if;
  exception when raise_exception then return 'gone';
  end;
  if v_g.coins is not null then v_to.data := v_to.data || jsonb_build_object('currency', private.add_coins(v_to.data -> 'currency', v_g.coins, 1));
  else v_to.data := private.add_items(v_to.data, private.fresh_items(v_items), v_g.stack); end if;
  perform private.party_save(v_from.id, v_from.data);
  perform private.party_save(v_to.id, v_to.data);
  perform private.log_event(v_g.campaign_id, v_g.giver, case when v_g.coins is null then 'item' else 'gold' end, 'Gave ' || v_said || ' to ' || left(v_to.data ->> 'name', 60));
  return 'done';
end $$;

-- Whether these have this one, unidentified or marked.
create or replace function private.has_unidentified(p_items jsonb, p_id text) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_items) = 'array' then p_items @> jsonb_build_array(jsonb_build_object('unid', jsonb_build_object('id', p_id))) or p_items @> jsonb_build_array(jsonb_build_object('odd', jsonb_build_array(p_id))) else false end
$$;

-- ---------- finding out ----------

-- These entries, with the pieces of p_uid that have this mark (all of them, or one) turned into p_item. A whole stack
-- turns where it is, and part of one goes next to it as p_new. Without p_item the marks only come off.
create function private.reveal(p_items jsonb, p_uid text, p_tag text, p_one boolean, p_item jsonb, p_new text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_e jsonb; v_out jsonb := '[]'; v_odd text[]; v_rest text[] := '{}'; v_n int := 0; v_have numeric; v_real jsonb; v_t text;
begin
  for v_e in select e.value from jsonb_array_elements(p_items) with ordinality e order by e.ordinality loop
    if v_e ->> 'uid' is distinct from p_uid then v_out := v_out || jsonb_build_array(v_e); continue; end if;
    v_odd := private.odd_of(v_e); v_have := (v_e ->> 'qty')::numeric;
    foreach v_t in array v_odd loop
      if v_t = p_tag and (v_n = 0 or not p_one) then v_n := v_n + 1; else v_rest := v_rest || v_t; end if;
    end loop;
    if p_item is null then v_out := v_out || jsonb_build_array(private.with_odd(v_e, v_have, v_rest)); continue; end if;
    v_real := (v_e - array['odd', 'itemId', 'variant', 'baseId', 'custom', 'edits', 'chargesUsed', 'chargesMax', 'spent', 'running']) || p_item;
    if v_n >= v_have then v_out := v_out || jsonb_build_array(v_real);
    else v_out := v_out || jsonb_build_array(private.with_odd(v_e, v_have - v_n, v_rest), (v_real - array['equipped', 'attuned', 'slot', 'oneHand']) || jsonb_build_object('qty', v_n, 'uid', p_new)); end if;
  end loop;
  return v_out;
end $$;

-- What a marked piece really is, now that it's been used or attuned to, or because the DM says so (p_character null: in
-- the party inventory or loot). Returns the entry it is now. Null when it's just what it looks like: on a player's own
-- sheet its mark then comes off, so it isn't asked about again. p_one: only one piece, not all with this mark.
create function public.reveal_item(p_campaign uuid, p_character uuid, p_uid text, p_tag text, p_one boolean, p_name text, p_format int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_dm boolean := private.is_dm(p_campaign, auth.uid()); v_c private.characters; v_all jsonb; v_e jsonb; v_u private.unidentified_items;
  v_new text := 'p' || replace(gen_random_uuid()::text, '-', ''); v_i private.party_items; v_l private.loot_lists; v_at int; v_said text; v_two boolean; v_now jsonb;
begin
  if coalesce(p_uid, '') = '' or coalesce(p_tag, '') = '' or p_one is null then raise exception 'bad_data'; end if;
  if p_character is not null then
    v_c := private.party_character(p_campaign, p_character, not v_dm, p_format);
    v_all := case when jsonb_typeof(v_c.data -> 'inventory') = 'array' then v_c.data -> 'inventory' else '[]' end;
  else
    perform private.need_dm(p_campaign);
    select * into v_i from private.party_items i where i.campaign_id = p_campaign and i.items @> jsonb_build_array(jsonb_build_object('uid', p_uid)) limit 1;
    v_all := v_i.items;
    if v_all is null then
      select l.id, g.ordinality - 1, g.value into v_l.id, v_at, v_all from private.loot_lists l cross join jsonb_array_elements(l.items) with ordinality g where l.campaign_id = p_campaign and g.value @> jsonb_build_array(jsonb_build_object('uid', p_uid)) limit 1;
    end if;
  end if;
  select e.value into v_e from jsonb_array_elements(v_all) e where e.value ->> 'uid' = p_uid limit 1;
  if v_e is null or not p_tag = any (private.odd_of(v_e)) then raise exception 'gone'; end if;
  select * into v_u from private.unidentified_items u where u.campaign_id = p_campaign and u.id = p_tag;
  if not found then
    if p_character is not null and not v_dm then perform private.party_save(v_c.id, v_c.data || jsonb_build_object('inventory', private.reveal(v_all, p_uid, p_tag, p_one, null, v_new))); end if;
    return null;
  end if;
  v_two := jsonb_array_length(v_all) = 1;
  v_all := private.reveal(v_all, p_uid, p_tag, p_one, v_u.item, v_new);
  v_two := v_two and jsonb_array_length(v_all) = 2; -- a stack the party has or that's in loot is one thing, so two kinds are two
  select e.value into v_now from jsonb_array_elements(v_all) e where e.value ->> 'uid' in (v_new, p_uid) order by e.value ->> 'uid' = v_new desc limit 1;
  v_said := coalesce(nullif(left(trim(p_name), 120), ''), 'Something') || ' was really ' || v_u.name;
  if p_character is not null then
    perform private.party_save(v_c.id, v_c.data || jsonb_build_object('inventory', v_all));
    perform private.log_event(p_campaign, v_c.id, 'item', v_said);
  elsif v_i.id is not null then
    update private.party_items i set items = case when v_two then jsonb_build_array(v_all -> 0) else v_all end where i.id = v_i.id;
    if v_two then insert into private.party_items (campaign_id, items, carrier, base, added_by) values (p_campaign, jsonb_build_array(v_all -> 1), v_i.carrier, v_i.base, v_i.added_by); end if;
    perform private.log_event(p_campaign, null, 'item', v_said);
  else
    update private.loot_lists l set items = jsonb_set(l.items, array[v_at::text], case when v_two then jsonb_build_array(v_all -> 0) else v_all end) || case when v_two then jsonb_build_array(jsonb_build_array(v_all -> 1)) else '[]' end where l.id = v_l.id;
  end if;
  return v_now;
end $$;

-- ---------- who may call what ----------

revoke all on function private.odd_of(jsonb), private.with_odd(jsonb, numeric, text[]), private.split_stack(jsonb, numeric), private.join_stack(jsonb, jsonb), private.without_odd(jsonb),
  private.reveal(jsonb, text, text, boolean, jsonb, text) from public, anon, authenticated;
revoke all on function public.reveal_item(uuid, uuid, text, text, boolean, text, int) from public, anon;
grant execute on function public.reveal_item(uuid, uuid, text, text, boolean, text, int) to authenticated;
