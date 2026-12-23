-- The party screen shows pictures and coins, and nobody carries the party's things without agreeing to it.

-- ---------- asking before someone carries something ----------

-- Asking is a gift that isn't the giver's own: the thing stays where it is in the party inventory until the other
-- player accepts, by their own settings or when they press Accept. The DM isn't asked to ask.
alter table private.gifts
  add column carry boolean not null default false,
  add column party_item uuid references private.party_items (id) on delete cascade,             -- which of the party's things, or
  add column from_carrier uuid references private.campaign_members (character_id) on delete cascade, -- where its coins are
  add column from_base uuid references private.campaign_bases (id) on delete cascade;
create index gifts_party_item on private.gifts (party_item);
create index gifts_from_carrier on private.gifts (from_carrier);
create index gifts_from_base on private.gifts (from_base);

create function private.asks_first(p_campaign uuid, p_carrier uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_carrier is not null and not private.is_dm(p_campaign, auth.uid())
    and not exists (select 1 from private.campaign_members m where m.character_id = p_carrier and m.user_id = auth.uid())
$$;

-- The player's own character in the campaign, which the asking comes from.
create function private.asker(p_campaign uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select m.character_id into v from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = auth.uid() order by m.joined_at limit 1;
  if v is null then raise exception 'not_found'; end if;
  if (select count(*) from private.gifts g where g.giver = v) >= 50 then raise exception 'gifts_full'; end if;
  return v;
end $$;

-- p_qty null = all of it.
create function private.ask_to_carry(p_campaign uuid, p_target uuid, p_item uuid, p_qty numeric, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from uuid := private.asker(p_campaign); v_items jsonb; v_have numeric; v_qty numeric; v_asked numeric;
begin
  select i.items into v_items from private.party_items i where i.id = p_item;
  v_have := (v_items #>> '{0,qty}')::numeric; v_qty := coalesce(p_qty, v_have);
  if v_qty <= 0 or (v_qty < v_have and jsonb_array_length(v_items) > 1) then raise exception 'bad_data'; end if;
  if v_qty > v_have then raise exception 'not_enough'; end if;
  select coalesce(sum((g.items #>> '{0,qty}')::numeric), 0) into v_asked from private.gifts g where g.party_item = p_item;
  if v_asked + v_qty > v_have then raise exception 'already_offered'; end if;
  insert into private.gifts (id, campaign_id, giver, target, items, name, stack, carry, party_item)
    values (gen_random_uuid(), p_campaign, v_from, p_target, jsonb_set(v_items, '{0,qty}', to_jsonb(v_qty)), coalesce(nullif(left(trim(p_name), 80), ''), 'something'), p_stack, true, p_item);
end $$;

create function private.ask_to_carry_coins(p_campaign uuid, p_target uuid, p_coins jsonb, p_carrier uuid, p_base uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_from uuid := private.asker(p_campaign);
begin
  insert into private.gifts (id, campaign_id, giver, target, coins, name, carry, from_carrier, from_base)
    values (gen_random_uuid(), p_campaign, v_from, p_target, p_coins, 'Coins', true, p_carrier, p_base);
end $$;

-- As before, and says which of the party's things they're now in.
drop function private.put_items(uuid, jsonb, uuid, uuid, text, boolean);
create function private.put_items(p_campaign uuid, p_items jsonb, p_carrier uuid, p_base uuid, p_by text, p_stack boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_stack and jsonb_array_length(p_items) = 1 then
    select i.id into v_id from private.party_items i where i.campaign_id = p_campaign and i.carrier is not distinct from p_carrier and i.base is not distinct from p_base
      and jsonb_array_length(i.items) = 1 and private.same_stack(i.items -> 0, p_items -> 0) limit 1;
    if v_id is not null then
      update private.party_items i set items = jsonb_set(i.items, '{0,qty}', to_jsonb((i.items #>> '{0,qty}')::numeric + (p_items #>> '{0,qty}')::numeric)) where i.id = v_id;
      return v_id;
    end if;
  end if;
  insert into private.party_items (campaign_id, items, carrier, base, added_by) values (p_campaign, p_items, p_carrier, p_base, p_by) returning id into v_id;
  if (select count(*) > 500 or sum(octet_length(i.items::text)) > 600000 from private.party_items i where i.campaign_id = p_campaign) then raise exception 'party_full'; end if;
  return v_id;
end $$;

-- These do what they did, but ask first when someone else would carry it.
create or replace function public.party_add(p_campaign uuid, p_items jsonb, p_to jsonb, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_to record; v_ask boolean; v_id uuid;
begin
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
  v_ask := private.asks_first(v_camp, v_to.o_carrier);
  v_id := private.put_items(v_camp, private.fresh_items(v_s.o_group), case when v_ask then p_character else v_to.o_carrier end, v_to.o_base, private.name_of(v_me), p_stack);
  if v_ask then perform private.ask_to_carry(v_camp, v_to.o_carrier, v_id, (v_s.o_group #>> '{0,qty}')::numeric, p_name, p_stack); end if;
  perform private.party_save(p_character, v_c.data || jsonb_build_object('inventory', v_s.o_left));
  perform private.log_event(v_camp, p_character, 'item', 'Gave ' || private.amount_of((v_s.o_group #>> '{0,qty}')::numeric, p_name) || ' to the party');
end $$;

create or replace function public.party_move(p_item uuid, p_qty numeric, p_to jsonb, p_name text, p_stack boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items := private.item_for(p_item); v_to record; v_items jsonb;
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

create or replace function public.party_gold(p_campaign uuid, p_from jsonb, p_to jsonb, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.hold_party(p_campaign); v_party boolean; v_from record; v_to record; v_t jsonb; v_coins jsonb; v_total jsonb := '{}';
  v_c private.characters; v_p private.party_purses; v_ask boolean;
begin
  if jsonb_typeof(p_from) is distinct from 'object' or jsonb_typeof(p_to) is distinct from 'array' or jsonb_array_length(p_to) not between 1 and 25 then raise exception 'bad_data'; end if;
  v_party := not (p_from ? 'new' or p_from ? 'character');
  select null::uuid o_carrier, null::uuid o_base, null::text o_name into v_from;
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
    perform private.log_event(v_g.campaign_id, v_g.target, 'item', 'Turned down ' || case when v_g.carry then 'carrying ' else '' end || v_said || case when v_g.carry then ' for the party, asked by ' else ' from ' end || (select left(c.data ->> 'name', 60) from private.characters c where c.id = v_g.giver));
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

-- ---------- what the app fetches ----------

-- As before, with each character's coins (when this player may see them) and picture.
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
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'from', g.giver, 'to', g.target, 'items', g.items, 'coins', g.coins, 'name', g.name, 'carry', g.carry) order by g.created_at, g.id), '[]')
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
