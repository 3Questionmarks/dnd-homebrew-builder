-- Giving things straight to another player's character. A gift is an offer: the thing stays in the giver's inventory
-- until the other player's app accepts it, by their own settings or when they press Accept. It then moves in one step,
-- so it can't be lost or end up in both places, whatever happens to either player in between.

create table private.gifts (
  id uuid primary key,                           -- made up by the app, so sending it again after a lost reply does nothing
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  giver uuid not null references private.campaign_members (character_id) on delete cascade,
  target uuid not null references private.campaign_members (character_id) on delete cascade,
  items jsonb,                                   -- the thing as it was offered, first, then what's inside it
  coins jsonb,                                   -- or coins
  name text not null,
  stack boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  check ((items is null) <> (coins is null)), check (giver <> target)
);
create index gifts_campaign on private.gifts (campaign_id);
create index gifts_giver on private.gifts (giver);
create index gifts_target on private.gifts (target);
alter table private.gifts enable row level security;
create trigger nudge after insert or update or delete on private.gifts for each row execute function private.nudge();

-- How a character takes gifts from each other player, by their user id: 'auto' or 'ask'. Anyone not in it follows the
-- player's own settings. Only its player is sent this.
alter table private.campaign_members add column gift_from jsonb not null default '{}';

-- ---------- taking things out of an inventory and putting them in ----------

-- Take some or all of an entry out of a character's inventory, with what's inside it. A container only goes whole.
create function private.split_out(p_data jsonb, p_uid text, p_qty numeric, out o_group jsonb, out o_left jsonb)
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
    o_group := jsonb_build_array(v_e || jsonb_build_object('qty', p_qty));
    select jsonb_agg(case when e.value ->> 'uid' = p_uid then e.value || jsonb_build_object('qty', v_have - p_qty) else e.value end order by e.ordinality) into o_left
      from jsonb_array_elements(v_all) with ordinality e;
  elsif p_qty > v_have then raise exception 'not_enough';
  else
    select coalesce(jsonb_agg(e.value order by e.ordinality), '[]') into o_left from jsonb_array_elements(v_all) with ordinality e
      where not exists (select 1 from jsonb_array_elements(o_group) g where g.value ->> 'uid' = e.value ->> 'uid');
  end if;
end $$;

-- A character with these in its inventory (from fresh_items), stacked with others exactly like them if p_stack.
create function private.add_items(p_data jsonb, p_items jsonb, p_stack boolean) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_inv jsonb := case when jsonb_typeof(p_data -> 'inventory') = 'array' then p_data -> 'inventory' else '[]' end; v_uid text;
begin
  if p_stack and jsonb_array_length(p_items) = 1 then
    select e.value ->> 'uid' into v_uid from jsonb_array_elements(v_inv) e where private.same_stack(e.value, p_items -> 0) and jsonb_typeof(e.value -> 'qty') = 'number' limit 1;
  end if;
  if v_uid is null then v_inv := v_inv || p_items;
  else
    select jsonb_agg(case when e.value ->> 'uid' = v_uid then e.value || jsonb_build_object('qty', (e.value ->> 'qty')::numeric + (p_items #>> '{0,qty}')::numeric) else e.value end order by e.ordinality) into v_inv
      from jsonb_array_elements(v_inv) with ordinality e;
  end if;
  return p_data || jsonb_build_object('inventory', v_inv);
end $$;

-- These two do just what they did, now with the steps above.
create or replace function public.party_give(p_character uuid, p_uid text, p_qty numeric, p_to jsonb, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid; v_camp uuid; v_c private.characters; v_to record; v_s record;
begin
  select m.campaign_id into v_camp from private.campaign_members m where m.character_id = p_character and m.user_id = private.me();
  if not found then raise exception 'not_found'; end if;
  v_me := private.hold_party(v_camp);
  v_c := private.party_character(v_camp, p_character, true, p_format);
  select * into v_to from private.place(v_camp, p_to);
  select * into v_s from private.split_out(v_c.data, p_uid, p_qty);
  perform private.put_items(v_camp, private.fresh_items(v_s.o_group), v_to.o_carrier, v_to.o_base, private.name_of(v_me), p_stack);
  perform private.party_save(p_character, v_c.data || jsonb_build_object('inventory', v_s.o_left));
  perform private.log_event(v_camp, p_character, 'item', 'Gave ' || private.amount_of((v_s.o_group #>> '{0,qty}')::numeric, p_name) || ' to the party');
end $$;

create or replace function public.party_take(p_item uuid, p_character uuid, p_qty numeric, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i private.party_items; v_c private.characters; v_items jsonb; v_qty numeric;
begin
  v_i := private.item_for(p_item);
  v_c := private.party_character(v_i.campaign_id, p_character, not private.is_dm(v_i.campaign_id, auth.uid()), p_format);
  v_items := private.fresh_items(private.take_items(v_i, p_qty)); v_qty := (v_items #>> '{0,qty}')::numeric;
  perform private.party_save(p_character, private.add_items(v_c.data, v_items, p_stack));
  perform private.log_event(v_i.campaign_id, p_character, 'item', case when v_c.owner = auth.uid() then 'Took ' else 'Was given ' end || private.amount_of(v_qty, p_name) || ' from the party inventory');
end $$;

-- ---------- gifts ----------

-- What has to be the same when a gift is accepted as when it was offered: everything but whether it's worn.
create function private.as_offered(p_items jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_agg(case when e.ordinality = 1 then e.value - array['equipped', 'attuned', 'in'] else e.value - array['equipped', 'attuned'] end order by e.ordinality) from jsonb_array_elements(p_items) with ordinality e
$$;

-- Offer something of your own character's to another in the campaign: p_uid and p_qty (null = all of it), or p_coins.
create function public.send_gift(p_id uuid, p_character uuid, p_to uuid, p_uid text, p_qty numeric, p_coins jsonb, p_name text, p_stack boolean, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_camp uuid; v_c private.characters; v_s record; v_items jsonb; v_offered numeric;
begin
  select m.campaign_id into v_camp from private.campaign_members m where m.character_id = p_character and m.user_id = private.me();
  if not found then raise exception 'not_found'; end if;
  perform private.hold_party(v_camp);
  if exists (select 1 from private.gifts g where g.id = p_id) then return; end if;
  if p_to = p_character or not exists (select 1 from private.campaign_members m where m.character_id = p_to and m.campaign_id = v_camp) then raise exception 'not_found'; end if;
  if (select count(*) from private.gifts g where g.giver = p_character) >= 50 then raise exception 'gifts_full'; end if;
  v_c := private.party_character(v_camp, p_character, true, p_format);
  if p_coins is not null then
    if p_uid is not null then raise exception 'bad_data'; end if;
    perform private.check_coins(p_coins);
    perform private.add_coins(v_c.data -> 'currency', p_coins, -1); -- raises if they haven't got them
  else
    select * into v_s from private.split_out(v_c.data, p_uid, p_qty);
    v_items := private.as_offered(v_s.o_group);
    perform private.fresh_items(v_items); -- raises if it's too big or makes no sense
    select sum((g.items #>> '{0,qty}')::numeric) into v_offered from private.gifts g where g.giver = p_character and g.items #>> '{0,uid}' = p_uid;
    if v_offered + (v_items #>> '{0,qty}')::numeric > (select (e.value ->> 'qty')::numeric from jsonb_array_elements(v_c.data -> 'inventory') e where e.value ->> 'uid' = p_uid limit 1) then raise exception 'already_offered'; end if;
  end if;
  insert into private.gifts (id, campaign_id, giver, target, items, coins, name, stack)
    values (p_id, v_camp, p_character, p_to, v_items, p_coins, coalesce(nullif(left(trim(p_name), 80), ''), 'something'), p_stack);
end $$;

-- The other player accepts or declines a gift, or the giver withdraws it. Says 'done', or 'gone' when there's nothing
-- to accept: it was withdrawn or answered already, or the giver no longer has it as it was offered.
create function public.answer_gift(p_gift uuid, p_answer text, p_format int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_g private.gifts; v_from private.characters; v_to private.characters; v_s record; v_whole boolean; v_said text;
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
    perform private.log_event(v_g.campaign_id, v_g.target, 'item', 'Turned down ' || v_said || ' from ' || (select left(c.data ->> 'name', 60) from private.characters c where c.id = v_g.giver));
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

create function public.set_gift_from(p_character uuid, p_from jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_from) is distinct from 'object' or octet_length(p_from::text) > 4000 or exists (select 1 from jsonb_each(p_from) f where f.value not in ('"auto"', '"ask"')) then raise exception 'bad_data'; end if;
  update private.campaign_members m set gift_from = p_from where m.character_id = p_character and m.user_id = private.me();
  if not found then raise exception 'not_found'; end if;
end $$;

-- ---------- what others see of a sheet ----------

-- As before, with the settings added since: how a player's screen looks and what they accept are nobody else's business.
create or replace function private.redact(p_data jsonb, p_visibility jsonb, p_who text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, case
      when e.key = 'details' then (select coalesce(jsonb_object_agg(d.key, d.value), '{}')
        from jsonb_each(case when jsonb_typeof(e.value) = 'object' then e.value else '{}' end) d
        where private.shows(p_visibility, 'details.' || d.key, p_who))
      when e.key = 'settings' and jsonb_typeof(e.value) = 'object' then e.value - array['sheetBackground', 'themeColors', 'abilityColors', 'speedColors', 'armorColors', 'historyColors', 'damageColors', 'uiColors', 'sheetLayout', 'gifts']
      else e.value end), '{}')
  from jsonb_each(p_data) e where e.key = 'details' or private.shows(p_visibility, e.key, p_who)
$$;

-- ---------- what the app fetches ----------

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
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'from', g.giver, 'to', g.target, 'items', g.items, 'coins', g.coins, 'name', g.name) order by g.created_at, g.id), '[]')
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

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.send_gift(uuid, uuid, uuid, text, numeric, jsonb, text, boolean, int)', 'public.answer_gift(uuid, text, int)', 'public.set_gift_from(uuid, jsonb)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
