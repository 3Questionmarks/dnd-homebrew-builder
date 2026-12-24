-- Hidden and assigned quests, rewards handed out in shares, the DM's notes, and sheets and pictures for storage.

-- ---------- quests ----------

-- In a quest: `hidden` = only the DM gets it; `for` = a character's own, seen by its player and the DM. When that
-- character leaves the campaign, only the DM still sees it. `rewards` = {coins, items, shares, given}.
create function private.sees_quest(p_campaign uuid, p_data jsonb, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_dm(p_campaign, p_user) or (coalesce(p_data -> 'hidden', 'false') <> 'true'
    and (not p_data ? 'for' or exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.user_id = p_user and m.character_id::text = p_data ->> 'for')))
$$;
-- A line of history about a quest reaches whoever sees the quest.
create function private.quest_event(p_campaign uuid, p_id text, p_data jsonb, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_data -> 'hidden' = 'true' then return; end if;
  perform private.log_event(p_campaign, (select m.character_id from private.campaign_members m where m.campaign_id = p_campaign and m.character_id::text = p_data ->> 'for'), 'quest', p_text, p_data ? 'for', jsonb_build_object('quest', p_id));
end $$;

create or replace function private.check_quest(p_id text, p_data jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 60000 or p_data ->> 'id' is distinct from p_id or jsonb_typeof(p_data -> 'name') is distinct from 'string'
    or jsonb_typeof(p_data -> 'objectives') is distinct from 'array' or coalesce(p_data ->> 'status', '') not in ('active', 'done', 'failed', 'abandoned')
    or exists (select 1 from jsonb_object_keys(p_data) o where o not in ('id', 'name', 'giver', 'giverLocation', 'destination', 'reward', 'deadline', 'description', 'objectives', 'status',
      'endReason', 'endedAt', 'links', 'tags', 'tagColors', 'hidden', 'for', 'rewards')) then raise exception 'bad_data'; end if;
  perform private.check_rewards(p_data);
  foreach k in array array['name', 'giver', 'giverLocation', 'destination', 'reward', 'description', 'endReason'] loop
    if p_data ? k and jsonb_typeof(p_data -> k) <> 'string' then raise exception 'bad_data'; end if;
  end loop;
  foreach k in array array['deadline', 'endedAt'] loop
    if p_data ? k and jsonb_typeof(p_data -> k) <> 'number' then raise exception 'bad_data'; end if;
  end loop;
  foreach k in array array['links', 'tags'] loop
    if p_data ? k and jsonb_typeof(p_data -> k) <> 'array' then raise exception 'bad_data'; end if;
  end loop;
  if p_data ? 'tagColors' and jsonb_typeof(p_data -> 'tagColors') <> 'object' then raise exception 'bad_data'; end if;
  if exists (select 1 from jsonb_array_elements(p_data -> 'objectives') o where jsonb_typeof(o.value) <> 'object' or jsonb_typeof(o.value -> 'id') is distinct from 'string' or jsonb_typeof(o.value -> 'text') is distinct from 'string')
    or exists (select 1 from jsonb_array_elements(case when p_data ? 'links' then p_data -> 'links' else '[]' end) l where jsonb_typeof(l.value) <> 'object' or jsonb_typeof(l.value -> 'id') is distinct from 'string')
    or exists (select 1 from jsonb_array_elements(case when p_data ? 'tags' then p_data -> 'tags' else '[]' end) t where jsonb_typeof(t.value) <> 'string') then raise exception 'bad_data'; end if;
end $$;

create function private.check_rewards(p_data jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare r jsonb := p_data -> 'rewards';
begin
  if p_data ? 'hidden' and jsonb_typeof(p_data -> 'hidden') <> 'boolean' or p_data ? 'for' and jsonb_typeof(p_data -> 'for') <> 'string' then raise exception 'bad_data'; end if;
  if r is null then return; end if;
  if jsonb_typeof(r) <> 'object' or exists (select 1 from jsonb_object_keys(r) k where k not in ('coins', 'items', 'shares', 'given'))
    or (r ? 'items' and jsonb_typeof(r -> 'items') <> 'array') or (r ? 'shares' and jsonb_typeof(r -> 'shares') <> 'object') or (r ? 'given' and r -> 'given' <> 'true') then raise exception 'bad_data'; end if;
  if r ? 'coins' then perform private.check_coins(r -> 'coins'); end if;
  if jsonb_array_length(coalesce(r -> 'items', '[]')) > 50 or exists (select 1 from jsonb_array_elements(coalesce(r -> 'items', '[]')) i where jsonb_typeof(i.value) <> 'object' or jsonb_typeof(i.value -> 'id') is distinct from 'string') then raise exception 'bad_data'; end if;
end $$;

-- What changing takes its own permission, or only the DM may, isn't part of its text.
create or replace function private.quest_text(p_data jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select p_data - array['status', 'endReason', 'endedAt', 'links', 'hidden', 'for', 'rewards'] || jsonb_build_object('objectives', (select coalesce(jsonb_agg(o.value - 'done' order by o.ordinality), '[]') from jsonb_array_elements(p_data -> 'objectives') with ordinality o))
$$;

create or replace function public.save_quest(p_campaign uuid, p_id text, p_base bigint, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_q private.party_quests; v_was jsonb; v_text text;
begin
  perform private.check_quest(p_id, p_data);
  select * into v_q from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id;
  if v_q.id is null then
    if p_base <> 0 then return jsonb_build_object('gone', true); end if;
    perform private.need(p_campaign, v_me, 'quests_add');
    if p_data ?| array['hidden', 'for'] then perform private.need_dm(p_campaign); end if;
    if p_data #> '{rewards,given}' = 'true' then raise exception 'bad_data'; end if;
    if (select count(*) from private.party_quests q where q.campaign_id = p_campaign) >= 200 then raise exception 'quests_full'; end if;
    insert into private.party_quests (campaign_id, id, data, author) values (p_campaign, p_id, p_data, v_me);
  elsif not private.sees_quest(p_campaign, v_q.data, v_me) then return jsonb_build_object('gone', true);
  else
    if v_q.data = p_data then return jsonb_build_object('version', v_q.version); end if;
    if p_base is distinct from v_q.version then return jsonb_build_object('conflict', true); end if;
    if private.quest_text(v_q.data) is distinct from private.quest_text(p_data) then
      perform private.need(p_campaign, v_me, case when v_q.author = v_me then 'quests_add' else 'quests_edit' end);
    end if;
    if (v_q.data -> 'hidden', v_q.data -> 'for') is distinct from (p_data -> 'hidden', p_data -> 'for') then perform private.need_dm(p_campaign); end if;
    if v_q.data -> 'rewards' is distinct from p_data -> 'rewards' then
      -- once handed out they stay as they were, and only give_rewards says that they have been
      if v_q.data #> '{rewards,given}' = 'true' or p_data #> '{rewards,given}' = 'true' then raise exception 'bad_data'; end if;
      if not private.may(p_campaign, v_me, 'rewards') then perform private.need(p_campaign, v_me, case when v_q.author = v_me then 'quests_add' else 'quests_edit' end); end if;
    end if;
    -- a quest given to one character is its player's to finish
    if private.is_mine((select m.character_id from private.campaign_members m where m.campaign_id = p_campaign and m.character_id::text = v_q.data ->> 'for')) then null;
    elsif private.quest_moves(v_q.data, p_data) then perform private.need(p_campaign, v_me, 'quests_complete');
    elsif not (private.may(p_campaign, v_me, 'quests_add') or private.may(p_campaign, v_me, 'quests_edit') or private.may(p_campaign, v_me, 'quests_complete') or private.may(p_campaign, v_me, 'rewards')) then raise exception 'no_permission'; end if;
    update private.party_quests q set data = p_data, version = q.version + 1 where q.campaign_id = p_campaign and q.id = p_id;
  end if;
  -- one that has just been shown, or given to someone else, is new to them
  v_was := case when v_q.data -> 'hidden' = 'true' or v_q.data -> 'for' is distinct from p_data -> 'for' then null else v_q.data end;
  v_text := private.quest_news(v_was, p_data);
  -- writing a quest up saves many times: one line does for each spell of it
  if v_text is null and trim(p_data ->> 'name') <> '' and v_was - array['links', 'objectives'] is distinct from p_data - array['links', 'objectives']
    and not exists (select 1 from private.campaign_events e where e.campaign_id = p_campaign and e.actor = v_me and e.kind = 'quest' and e.data ->> 'quest' = p_id and e.at > now() - interval '10 minutes')
  then v_text := 'Quest updated: ' || private.quest_name(p_data); end if;
  if v_text is not null then perform private.quest_event(p_campaign, p_id, p_data, v_text); end if;
  return jsonb_build_object('version', coalesce(v_q.version, 0) + 1);
end $$;

create or replace function public.delete_quest(p_campaign uuid, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_data jsonb;
begin
  if exists (select 1 from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id and not private.sees_quest(p_campaign, q.data, v_me)) then return; end if;
  perform private.need(p_campaign, v_me, case when exists (select 1 from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id and q.author = v_me) then 'quests_add' else 'quests_edit' end);
  delete from private.party_quests q where q.campaign_id = p_campaign and q.id = p_id returning q.data into v_data;
  if v_data is not null and trim(v_data ->> 'name') <> '' then perform private.quest_event(p_campaign, p_id, v_data, 'Quest removed: ' || private.quest_name(v_data)); end if;
end $$;

create or replace function public.get_party_quests(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.quests, 'quests', (select coalesce(jsonb_agg(jsonb_build_object('version', q.version, 'data', q.data, 'mine', q.author is not distinct from private.me()) order by q.created_at desc), '[]') from private.party_quests q where q.campaign_id = c.id and private.sees_quest(c.id, q.data, private.me())))
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

create or replace function private.add_step(p_campaign uuid, p_group uuid, p_id uuid, p_kind text, p_seconds bigint, p_clock bigint, p_rest jsonb, p_gap boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n bigint; v_was bigint; v_time uuid; v_q record;
begin
  -- while a rest is being taken, only the rest moves the clock
  if exists (select 1 from private.party_rests r where r.campaign_id = p_campaign and r.group_id is not distinct from p_group and not r.going) then raise exception 'resting'; end if;
  -- and in turn-based mode, only its rounds do
  if exists (select 1 from private.fights f where f.campaign_id = p_campaign and f.group_id is not distinct from p_group and not f.going) then raise exception 'fighting'; end if;
  update private.campaigns c set step = c.step + 1 where c.id = p_campaign returning c.step, c.clock, coalesce(c.time_id, c.id) into v_n, v_was, v_time;
  insert into private.party_steps (campaign_id, n, id, kind, seconds, clock, rest, gap, who) values (p_campaign, v_n, p_id, p_kind, p_seconds, p_clock, p_rest, p_gap,
    (select coalesce(array_agg(m.character_id), '{}') from private.campaign_members m where m.campaign_id = p_campaign and m.group_id is not distinct from p_group));
  if p_group is null then update private.campaigns c set clock = p_clock, time_at = v_n where c.id = p_campaign;
  else update private.party_groups g set clock = p_clock, time_at = v_n where g.id = p_group; end if;
  -- steps everyone has been through aren't needed, but an older copy of a character can be brought back, so some stay
  delete from private.party_steps s where s.campaign_id = p_campaign and (s.n <= v_n - 5001 or (s.n <= v_n - 201 and not exists (
    select 1 from private.campaign_members m join private.characters ch on ch.id = m.character_id where m.campaign_id = p_campaign and (s.who is null or m.character_id = any (s.who))
      and s.n > coalesce(private.time_step(ch.data, private.time_key(v_time, m.joined_at)), v_n))));
  if p_group is null and p_kind <> 'set' and exists (select 1 from private.campaigns c where c.id = p_campaign and c.time_id is not null) then
    for v_q in select q.id, q.data from private.party_quests q where q.campaign_id = p_campaign and q.data ->> 'status' = 'active' and jsonb_typeof(q.data -> 'deadline') = 'number'
      and (q.data ->> 'deadline')::numeric > v_was and (q.data ->> 'deadline')::numeric <= p_clock order by q.created_at
    loop perform private.quest_event(p_campaign, v_q.id, v_q.data, 'Deadline passed: ' || private.quest_name(v_q.data)); end loop;
  end if;
end $$;

-- ---------- handing rewards out ----------

-- A reward is offered like a gift, but no character gives it: it waits in the party inventory, with nobody, and stays
-- there if it's turned down. `quest` is what it's from.
alter table private.gifts alter column giver drop not null, add column quest text;

-- p_gives: [{character, coins, items: [{items, name, stack}]}], where no character = the party's own share, which goes to p_to.
create function public.give_rewards(p_campaign uuid, p_quest text, p_base bigint, p_gives jsonb, p_to jsonb, p_format int) returns text
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_q private.party_quests; v_g jsonb; v_i jsonb; v_who uuid; v_c private.characters; v_p private.party_purses; v_to record; v_ask boolean; v_id uuid; v_items jsonb; v_name text; v_text text;
begin
  select * into v_q from private.party_quests q where q.campaign_id = p_campaign and q.id = p_quest;
  if not found or not private.sees_quest(p_campaign, v_q.data, v_me) then raise exception 'not_found'; end if;
  perform private.need(p_campaign, v_me, 'rewards');
  if v_q.version is distinct from p_base or v_q.data #> '{rewards,given}' = 'true' then return 'changed'; end if;
  if v_q.data ->> 'status' <> 'done' or not v_q.data ? 'rewards' or jsonb_typeof(p_gives) is distinct from 'array' or jsonb_array_length(p_gives) not between 1 and 25 then raise exception 'bad_data'; end if;
  -- what only some can see isn't named to the others
  v_name := case when v_q.data ? 'for' or v_q.data -> 'hidden' = 'true' then 'a quest' else private.quest_name(v_q.data) end;
  for v_g in select value from jsonb_array_elements(p_gives) order by value ->> 'character' loop -- always held in the same order
    if v_g ? 'items' and (jsonb_typeof(v_g -> 'items') <> 'array' or jsonb_array_length(v_g -> 'items') > 50) then raise exception 'bad_data'; end if;
    if v_g ? 'coins' then perform private.check_coins(v_g -> 'coins'); end if;
    v_who := (v_g ->> 'character')::uuid;
    if v_who is not null and not exists (select 1 from private.campaign_members m where m.campaign_id = p_campaign and m.character_id = v_who) then raise exception 'not_found'; end if;
    if v_who is not null and private.is_mine(v_who) then
      v_c := private.party_character(p_campaign, v_who, true, p_format);
      v_text := null;
      if v_g ? 'coins' then
        v_c.data := v_c.data || jsonb_build_object('currency', private.add_coins(v_c.data -> 'currency', v_g -> 'coins', 1)); v_text := private.say_coins(v_g -> 'coins');
      end if;
      for v_i in select value from jsonb_array_elements(coalesce(v_g -> 'items', '[]')) loop
        v_items := private.fresh_items(v_i -> 'items');
        v_c.data := private.add_items(v_c.data, v_items, coalesce((v_i ->> 'stack')::boolean, false));
        v_text := concat_ws(', ', v_text, private.amount_of((v_items #>> '{0,qty}')::numeric, v_i ->> 'name'));
      end loop;
      if v_text is null then continue; end if;
      perform private.party_save(v_who, v_c.data);
      perform private.log_event(p_campaign, v_who, 'item', 'Got ' || v_text || ' from ' || v_name);
    elsif v_who is not null then
      if v_g ? 'coins' then
        v_p := private.purse(p_campaign, null, null);
        update private.party_purses p set coins = private.add_coins(p.coins, v_g -> 'coins', 1) where p.id = v_p.id;
        insert into private.gifts (id, campaign_id, target, coins, name, party, quest) values (gen_random_uuid(), p_campaign, v_who, v_g -> 'coins', 'Coins', true, v_name);
      end if;
      for v_i in select value from jsonb_array_elements(coalesce(v_g -> 'items', '[]')) loop
        v_items := private.fresh_items(v_i -> 'items');
        v_id := private.put_items(p_campaign, v_items, null, null, private.name_of(v_me), false);
        insert into private.gifts (id, campaign_id, target, items, name, stack, party, party_item, quest)
          values (gen_random_uuid(), p_campaign, v_who, v_items, coalesce(nullif(left(trim(v_i ->> 'name'), 80), ''), 'something'), coalesce((v_i ->> 'stack')::boolean, false), true, v_id, v_name);
      end loop;
    else
      select * into v_to from private.place(p_campaign, p_to);
      v_ask := private.asks_first(p_campaign, v_to.o_carrier);
      if v_g ? 'coins' then
        v_p := private.purse(p_campaign, case when not v_ask then v_to.o_carrier end, v_to.o_base);
        update private.party_purses p set coins = private.add_coins(p.coins, v_g -> 'coins', 1) where p.id = v_p.id;
        if v_ask then perform private.ask_to_carry_coins(p_campaign, v_to.o_carrier, v_g -> 'coins', null, null); end if;
        perform private.log_event(p_campaign, null, 'gold', 'Added ' || private.say_coins(v_g -> 'coins') || ' to the party gold from ' || v_name);
      end if;
      for v_i in select value from jsonb_array_elements(coalesce(v_g -> 'items', '[]')) loop
        v_items := private.fresh_items(v_i -> 'items');
        v_id := private.put_items(p_campaign, v_items, case when not v_ask then v_to.o_carrier end, v_to.o_base, private.name_of(v_me), coalesce((v_i ->> 'stack')::boolean, false));
        if v_ask then perform private.ask_to_carry(p_campaign, v_to.o_carrier, v_id, (v_items #>> '{0,qty}')::numeric, v_i ->> 'name', coalesce((v_i ->> 'stack')::boolean, false)); end if;
        perform private.log_event(p_campaign, null, 'item', 'Added ' || private.amount_of((v_items #>> '{0,qty}')::numeric, v_i ->> 'name') || ' to the party inventory from ' || v_name);
      end loop;
    end if;
  end loop;
  update private.party_quests q set data = jsonb_set(q.data, '{rewards,given}', 'true'), version = q.version + 1 where q.campaign_id = p_campaign and q.id = p_quest;
  return 'done';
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

-- ---------- the DM's notes ----------

alter table private.campaigns add column notes bigint not null default 0; -- goes up when one of the DM's notes changes
create table private.dm_notes (
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  id text not null check (length(id) between 1 and 60),
  data jsonb not null,                           -- {title, folder, html, links: [{kind, id}], pictures: {picture id: file}}
  version bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  primary key (campaign_id, id)
);
alter table private.dm_notes enable row level security;
create function private.notes_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.campaigns c set notes = c.notes + 1 where c.id = case when tg_op = 'DELETE' then old.campaign_id else new.campaign_id end;
  return null;
end $$;
create trigger notes_changed after insert or update or delete on private.dm_notes for each row execute function private.notes_changed();

-- As with quests: p_base is the version the change was made to, 0 for a new note.
create function public.save_dm_note(p_campaign uuid, p_id text, p_base bigint, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n private.dm_notes;
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 200000 or exists (select 1 from jsonb_object_keys(p_data) k where k not in ('title', 'folder', 'html', 'links', 'pictures'))
    or jsonb_typeof(p_data -> 'title') is distinct from 'string' or jsonb_typeof(p_data -> 'html') is distinct from 'string' or (p_data ? 'folder' and jsonb_typeof(p_data -> 'folder') <> 'string')
    or (p_data ? 'links' and jsonb_typeof(p_data -> 'links') <> 'array') or (p_data ? 'pictures' and jsonb_typeof(p_data -> 'pictures') <> 'object') then raise exception 'bad_data'; end if;
  select * into v_n from private.dm_notes n where n.campaign_id = p_campaign and n.id = p_id;
  if v_n.id is null then
    if p_base <> 0 then return jsonb_build_object('gone', true); end if;
    if (select count(*) from private.dm_notes n where n.campaign_id = p_campaign) >= 500 then raise exception 'notes_full'; end if;
    insert into private.dm_notes (campaign_id, id, data) values (p_campaign, p_id, p_data);
    return jsonb_build_object('version', 1);
  end if;
  if v_n.data = p_data then return jsonb_build_object('version', v_n.version); end if;
  if p_base is distinct from v_n.version then return jsonb_build_object('conflict', true); end if;
  update private.dm_notes n set data = p_data, version = n.version + 1 where n.campaign_id = p_campaign and n.id = p_id;
  return jsonb_build_object('version', v_n.version + 1);
end $$;
create function public.delete_dm_note(p_campaign uuid, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign);
  delete from private.dm_notes n where n.campaign_id = p_campaign and n.id = p_id;
end $$;
-- p_have: the versions the app has already, by note. Those come without their text.
create function public.get_dm_notes(p_campaign uuid, p_have jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign);
  return (select jsonb_build_object('version', c.notes, 'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'version', n.version)
      || case when p_have ->> n.id = n.version::text then '{}' else jsonb_build_object('data', n.data) end order by n.created_at, n.id), '[]') from private.dm_notes n where n.campaign_id = c.id))
    from private.campaigns c where c.id = p_campaign);
end $$;

-- ---------- storage: sheets and pictures ----------

-- pic: {img, file}. sheet: {type: creature | location, what, ac, hp, max, speed, abilities, html, who, pictures}
create or replace function private.check_storage(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k not in ('kind', 'label', 'limit', 'block', 'reach', 'text', 'pic', 'sheet'))
    or coalesce(p ->> 'kind', '') not in ('place', 'vehicle', 'mount', 'magic', 'container', 'other') or coalesce(p ->> 'reach', '') not in ('there', 'with', 'anywhere')
    or (p ? 'label' and (jsonb_typeof(p -> 'label') <> 'string' or length(p ->> 'label') > 40)) or (p ? 'text' and (jsonb_typeof(p -> 'text') <> 'string' or length(p ->> 'text') > 4000))
    or (p ? 'block' and jsonb_typeof(p -> 'block') <> 'boolean') then raise exception 'bad_data'; end if;
  if p ? 'pic' and (jsonb_typeof(p -> 'pic') <> 'object' or octet_length((p -> 'pic')::text) > 400) then raise exception 'bad_data'; end if;
  if p ? 'sheet' then perform private.check_storage_sheet(p -> 'sheet'); end if;
  if p ? 'limit' then
    if jsonb_typeof(p -> 'limit') <> 'number' or (p ->> 'limit')::numeric not between 0 and 100000000 then raise exception 'bad_data'; end if;
  end if;
end $$;

create function private.check_storage_sheet(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare k text;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text) > 60000 or coalesce(p ->> 'type', '') not in ('creature', 'location')
    or exists (select 1 from jsonb_object_keys(p) x where x not in ('type', 'what', 'ac', 'hp', 'max', 'speed', 'abilities', 'html', 'who', 'pictures')) then raise exception 'bad_data'; end if;
  foreach k in array array['ac', 'hp', 'max'] loop
    if p ? k then
      if jsonb_typeof(p -> k) <> 'number' then raise exception 'bad_data'; end if;
      if (p ->> k)::numeric not between 0 and 100000 or (p ->> k)::numeric % 1 <> 0 then raise exception 'bad_data'; end if;
    end if;
  end loop;
  foreach k in array array['what', 'speed', 'html'] loop
    if p ? k and jsonb_typeof(p -> k) <> 'string' then raise exception 'bad_data'; end if;
  end loop;
  if (p ? 'abilities' and jsonb_typeof(p -> 'abilities') <> 'object') or (p ? 'pictures' and jsonb_typeof(p -> 'pictures') <> 'object') or (p ? 'who' and jsonb_typeof(p -> 'who') <> 'array') then raise exception 'bad_data'; end if;
  if exists (select 1 from jsonb_each(coalesce(p -> 'abilities', '{}')) a where jsonb_typeof(a.value) <> 'number') or exists (select 1 from jsonb_array_elements(coalesce(p -> 'who', '[]')) w where jsonb_typeof(w.value) <> 'object') then raise exception 'bad_data'; end if;
end $$;

-- As before. A sheet or picture that isn't mentioned stays; null takes it away.
create or replace function public.save_base(p_campaign uuid, p_id uuid, p_name text, p_reachable boolean, p_data jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old private.campaign_bases; v_data jsonb; v_reach boolean;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'storage');
  if p_id is not null then
    select * into v_old from private.campaign_bases b where b.id = p_id and b.campaign_id = p_campaign;
    if not found then raise exception 'not_found'; end if;
  end if;
  v_data := coalesce(p_data, v_old.data, '{"kind": "place", "reach": "there"}');
  if p_data is not null then
    if v_old.data ? 'sheet' and not v_data ? 'sheet' then v_data := v_data || jsonb_build_object('sheet', v_old.data -> 'sheet'); end if;
    if v_old.data ? 'pic' and not v_data ? 'pic' then v_data := v_data || jsonb_build_object('pic', v_old.data -> 'pic'); end if;
    if v_data -> 'sheet' = 'null' then v_data := v_data - 'sheet'; end if;
    if v_data -> 'pic' = 'null' then v_data := v_data - 'pic'; end if;
    perform private.check_storage(v_data);
  end if;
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

-- Only its Hit Points, which change far more often than the rest. In a fight they're the same there.
create function public.set_base_hp(p_campaign uuid, p_id uuid, p_hp int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'storage');
  if p_hp is null or p_hp not between 0 and 100000 then raise exception 'bad_data'; end if;
  update private.campaign_bases b set data = jsonb_set(b.data, '{sheet,hp}', to_jsonb(p_hp)) where b.id = p_id and b.campaign_id = p_campaign and b.data #>> '{sheet,type}' = 'creature';
  if not found then raise exception 'not_found'; end if;
  update private.fight_entries e set hp = p_hp where e.base = p_id;
  update private.fights f set moves = f.moves + 1 where exists (select 1 from private.fight_entries e where e.fight_id = f.id and e.base = p_id);
end $$;

-- Pictures of the campaign's: <who added it>/<campaign>/<file>. Storage's are for everyone in it. The DM's notes keep
-- theirs in the DM's own folder too, where nobody else can see one that isn't in storage.
create or replace function private.may_add_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_used bigint; v_count int; v_max bigint; v_max_count int;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 or v_dir[1] <> v_me::text then return false; end if;
  if v_dir[2] = 'account' then
    v_max := 5242880; v_max_count := 3;
  elsif exists (select 1 from private.characters c where c.id::text = v_dir[2] and c.owner = v_me) then
    v_max := 20971520; v_max_count := 500;
  elsif exists (select 1 from private.campaigns c where c.id::text = v_dir[2] and private.may(c.id, v_me, 'storage')) then
    v_max := 20971520; v_max_count := 200;
  else
    return false;
  end if;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0), count(*) into v_used, v_count
  from storage.objects o
  where o.bucket_id = 'pictures' and o.name like v_dir[1] || '/' || v_dir[2] || '/%';
  return v_used < v_max and v_count < v_max_count;
end $$;

create or replace function private.may_see_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_file text; v_c private.characters; v_m private.campaign_members; v_seen text;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 or v_dir[2] = 'account' then return false; end if;
  if exists (select 1 from private.campaigns c where c.id::text = v_dir[2]) then
    return private.in_campaign(v_dir[2]::uuid, v_me) and exists (select 1 from private.campaign_bases b where b.campaign_id::text = v_dir[2] and position(p_name in b.data::text) > 0);
  end if;
  select c.* into v_c from private.characters c where c.id::text = v_dir[2] and c.owner::text = v_dir[1];
  if not found then return false; end if;
  select m.* into v_m from private.campaign_members m where m.character_id = v_c.id;
  if not found or not private.in_campaign(v_m.campaign_id, v_me) then return false; end if;
  v_file := substr(p_name, length(v_dir[1]) + length(v_dir[2]) + 3);
  v_seen := private.redact(v_c.data, v_m.visibility, case when private.is_dm(v_m.campaign_id, v_me) then 'dm' else 'all' end)::text;
  return exists (select 1 from jsonb_each_text(v_c.pictures) p where p.value = v_file and length(p.key) >= 4 and position(p.key in v_seen) > 0);
end $$;

-- ---------- vehicles and creatures in a fight ----------

alter table private.fight_entries add column base uuid references private.campaign_bases (id) on delete set null; -- the party's own, with a sheet
create index fight_entries_base on private.fight_entries (base);

-- As before; the party's own vehicles and creatures aren't enemies, so players' turns still go together around them.
create or replace function private.fight_on(p_fight uuid, p_go boolean, p_round boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_f private.fights; v_e record; v_first record; v_how text;
begin
  select * into v_f from private.fights f where f.id = p_fight;
  if exists (select 1 from private.fight_entries e where e.fight_id = p_fight and e.state = 'acting' and not e.hidden) then return; end if;
  if not exists (select 1 from private.fight_entries e where e.fight_id = p_fight and e.state = 'waiting' and not e.hidden) then
    if exists (select 1 from private.fight_entries e where e.fight_id = p_fight and e.state = 'holding') or not exists (select 1 from private.fight_entries e where e.fight_id = p_fight and not e.hidden)
      or not (p_round or coalesce(private.fight_setting(v_f.campaign_id, 'fightRound') = 'auto', false)) then return; end if;
    perform private.fight_time(v_f, false);
    update private.fights f set round = f.round + 1 where f.id = p_fight;
    update private.fight_entries e set state = 'waiting' where e.fight_id = p_fight;
  elsif not p_go then return;
  end if;
  if not v_f.ordered then update private.fight_entries e set state = 'acting', used = false where e.fight_id = p_fight and e.state = 'waiting' and not e.hidden; return; end if;
  v_how := coalesce(private.fight_setting(v_f.campaign_id, 'fightTurns'), 'each');
  for v_e in select e.* from private.fight_entries e where e.fight_id = p_fight and not e.hidden order by e.init desc nulls last, e.pos loop
    if v_first is null then
      if v_e.state <> 'waiting' then continue; end if;
      v_first := v_e;
    elsif v_first.character_id is not null and v_how <> 'each' and v_e.base is not null then continue;
    elsif v_first.character_id is null or v_how = 'each' or v_e.character_id is null or (v_how = 'same' and v_e.init is distinct from v_first.init) then exit;
    elsif v_e.state <> 'waiting' then continue; end if;
    update private.fight_entries e set state = 'acting', used = false where e.id = v_e.id;
  end loop;
end $$;

create or replace function public.add_creatures(p_fight uuid, p_creatures jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_f private.fights := private.run_fight(p_fight); v jsonb; v_entry uuid; v_hp int; v_b private.campaign_bases;
begin
  if jsonb_typeof(p_creatures) is distinct from 'array' or jsonb_array_length(p_creatures) not between 1 and 30 then raise exception 'bad_data'; end if;
  if (select count(*) from private.fight_entries e where e.fight_id = p_fight) + jsonb_array_length(p_creatures) > 80 then raise exception 'fight_full'; end if;
  for v in select value from jsonb_array_elements(p_creatures) loop
    if v ? 'base' then
      select * into v_b from private.campaign_bases b where b.id = (v ->> 'base')::uuid and b.campaign_id = v_f.campaign_id and b.data #>> '{sheet,type}' = 'creature';
      if not found or exists (select 1 from private.fight_entries e where e.base = v_b.id) then raise exception 'not_found'; end if;
      insert into private.fight_entries (fight_id, name, init, hp, max_hp, ac, base) values (p_fight, left(v_b.name, 60), private.fight_number(v, 'init', -100, 1000), private.fight_number(v_b.data -> 'sheet', 'hp', 0, 100000),
        private.fight_number(v_b.data -> 'sheet', 'max', 0, 100000), private.fight_number(v_b.data -> 'sheet', 'ac', 0, 100000), v_b.id) returning id into v_entry;
      perform private.fight_place(v_entry);
      continue;
    end if;
    if length(btrim(coalesce(v ->> 'name', ''))) not between 1 and 60 then raise exception 'bad_data'; end if;
    v_hp := private.fight_number(v, 'hp', 0, 100000);
    insert into private.fight_entries (fight_id, name, init, hp, max_hp, ac, hidden) values (p_fight, btrim(v ->> 'name'), private.fight_number(v, 'init', -100, 1000), v_hp, v_hp, private.fight_number(v, 'ac', 0, 1000),
      coalesce((v ->> 'hidden')::boolean, false) and private.is_dm(v_f.campaign_id, private.me())) returning id into v_entry;
    perform private.fight_place(v_entry);
  end loop;
  perform private.fight_changed(p_fight);
end $$;

create or replace function public.edit_entry(p_entry uuid, p_set jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_f private.fights := private.hold_fight(private.fight_of(p_entry)); v_runs boolean := private.runs_fight(v_f); v_e private.fight_entries; v_new private.fight_entries;
begin
  select * into v_e from private.fight_entries e where e.id = p_entry;
  if not found then raise exception 'fight_over'; end if;
  if jsonb_typeof(p_set) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_set) k where k not in ('name', 'init', 'hp', 'max', 'ac', 'hidden', 'used')) then raise exception 'bad_data'; end if;
  if not v_runs and (not coalesce(private.is_mine(v_e.character_id), false) or exists (select 1 from jsonb_object_keys(p_set) k where k not in ('init', 'used'))) then raise exception 'no_permission'; end if;
  if p_set ? 'hidden' and (v_e.character_id is not null or not private.is_dm(v_f.campaign_id, private.me())) then raise exception 'no_permission'; end if;
  if p_set ? 'name' and (v_e.character_id is not null or length(btrim(coalesce(p_set ->> 'name', ''))) not between 1 and 60) then raise exception 'bad_data'; end if;
  update private.fight_entries e set name = case when p_set ? 'name' then btrim(p_set ->> 'name') else e.name end, init = case when p_set ? 'init' then private.fight_number(p_set, 'init', -100, 1000) else e.init end,
    hp = case when p_set ? 'hp' then private.fight_number(p_set, 'hp', 0, 100000) else e.hp end, max_hp = case when p_set ? 'max' then private.fight_number(p_set, 'max', 0, 100000) else e.max_hp end,
    ac = case when p_set ? 'ac' then private.fight_number(p_set, 'ac', 0, 1000) else e.ac end, hidden = coalesce((p_set ->> 'hidden')::boolean, e.hidden), used = coalesce((p_set ->> 'used')::boolean, e.used)
    where e.id = p_entry returning * into v_new;
  if v_new.base is not null and p_set ?| array['hp', 'max'] then
    update private.campaign_bases b set data = b.data || jsonb_build_object('sheet', jsonb_strip_nulls((b.data -> 'sheet') || jsonb_build_object('hp', v_new.hp, 'max', v_new.max_hp))) where b.id = v_new.base and b.data ? 'sheet';
  end if;
  if v_e.hidden and not v_new.hidden then perform private.fight_place(p_entry); end if;
  -- in a fight players started, the order begins once they've all rolled
  if p_set ? 'init' and not v_f.ordered and not v_f.by_dm and not exists (select 1 from private.fight_entries e where e.fight_id = v_f.id and not e.hidden and e.init is null) then perform private.fight_begin(v_f.id); end if;
  if not v_e.hidden and v_new.hidden then perform private.fight_on(v_f.id, true, false); end if;
  perform private.fight_changed(v_f.id);
end $$;

create or replace function private.fights_for(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'group', f.group_id, 'round', f.round, 'ordered', f.ordered, 'moves', f.moves, 'by_dm', f.by_dm, 'runs', private.runs_fight(f), 'can', private.players_move(f),
      'undo', private.runs_fight(f) and f.log <> '[]',
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'character', e.character_id, 'name', e.name, 'init', e.init, 'state', e.state)
          || case when e.base is not null then jsonb_build_object('base', e.base) else '{}' end || case when e.locked then '{"locked": true}'::jsonb else '{}' end || case when e.hidden then '{"hidden": true}'::jsonb else '{}' end || case when e.used then '{"used": true}'::jsonb else '{}' end
          || case when private.is_mine(e.character_id) and e.state <> 'acting' and private.undo_at(e.id) is not null then '{"undo": true}'::jsonb else '{}' end
          || case when private.runs_fight(f) and e.character_id is null then jsonb_build_object('hp', e.hp, 'max', e.max_hp, 'ac', e.ac) else '{}' end order by e.init desc nulls last, e.pos), '[]')
        from private.fight_entries e where e.fight_id = f.id and (not e.hidden or private.is_dm(p_campaign, auth.uid())))) order by f.created_at), '[]')
  from private.fights f where f.campaign_id = p_campaign
$$;

create or replace function public.save_campaign_settings(p_campaign uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if jsonb_typeof(p_settings) is distinct from 'object' or exists (select 1 from jsonb_each(p_settings) s where not coalesce(case s.key
      when 'restWait' then jsonb_typeof(s.value) = 'number' and s.value::text ~ '^[0-9]{1,4}$' and (s.value::text)::int between 5 and 3600
      when 'questShare' then s.value in ('"party"', '"own"')
      when 'fightRound' then s.value in ('"dm"', '"auto"') when 'fightTurns' then s.value in ('"each"', '"same"', '"between"')
      when 'fightPlayers' then jsonb_typeof(s.value) = 'boolean' when 'fightDm' then jsonb_typeof(s.value) = 'boolean' end, false)) then raise exception 'bad_data'; end if;
  update private.campaigns c set settings = c.settings || p_settings where c.id = p_campaign;
end $$;

-- ---------- what the app fetches ----------

create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests, 'settings', c.settings, 'notes', case when c.dm = private.me() then c.notes end,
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
        'time', case when m.user_id = private.me() then private.time_key(coalesce(c.time_id, c.id), m.joined_at) end, 'step', private.time_step(ch.data, private.time_key(coalesce(c.time_id, c.id), m.joined_at)),
        'group', m.group_id, 'behind', c.time_id is not null and (private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)) is null or exists (
          select 1 from private.party_steps s where s.campaign_id = c.id and s.n > private.time_step(ch.data, private.time_key(c.time_id, m.joined_at)) and (s.who is null or m.character_id = any (s.who))))) order by m.joined_at), '[]')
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
    'gifts', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'from', g.giver, 'to', g.target, 'items', g.items, 'coins', g.coins, 'name', g.name, 'carry', g.carry, 'party', g.party, 'quest', g.quest) order by g.created_at, g.id), '[]')
      from private.gifts g where g.campaign_id = c.id
        and exists (select 1 from private.campaign_members m where m.character_id in (g.giver, g.target) and m.user_id = private.me())),
    -- party time, and what this player's characters haven't been through yet
    'time', case when c.time_id is not null then jsonb_build_object('id', c.time_id, 'step', c.step, 'clock', c.clock, 'start', c.start_date,
      -- those who have split off, and who's been asked to go with them
      'groups', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'clock', g.clock, 'asking', g.asking) order by g.created_at, g.id), '[]') from private.party_groups g where g.campaign_id = c.id),
      'asks', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'group', a.group_id, 'to', a.target, 'by', a.by) order by a.created_at, a.id), '[]') from private.group_asks a where a.campaign_id = c.id),
      'steps', private.steps_left(c.id)) end,
    -- with party time off, rests taken together reach each character the same way, but each keeps its own clock
    'own', case when c.time_id is null then jsonb_build_object('id', c.id, 'step', c.step, 'clock', c.clock, 'start', c.start_date, 'steps', private.steps_left(c.id)) end,
    -- rests being taken together. What someone picked is only sent to them
    'rests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'group', r.group_id, 'kind', r.kind, 'hours', r.hours, 'hourly', r.hourly, 'fed', r.fed, 'done', r.done, 'extra', r.extra,
        'by', r.by_name, 'mine', r.starter = private.me(), 'groups', r.groups, 'left', greatest(0, ceil(extract(epoch from r.until - now()))),
        'answers', (select coalesce(jsonb_agg(jsonb_build_object('character', a.character_id, 'state', a.state, 'ready', a.ready)
            || case when r.kind = 'downtime' then jsonb_build_object('lasts', (select l.days from private.downtime_lasts(r.id) l where l.character_id = a.character_id)) else '{}' end || case when m.user_id = private.me() then jsonb_build_object('plan', a.plan) else '{}' end order by m.joined_at), '[]')
          from private.rest_answers a join private.campaign_members m on m.character_id = a.character_id where a.rest_id = r.id)) order by r.created_at), '[]') from private.party_rests r where r.campaign_id = c.id),
    'fights', private.fights_for(c.id)
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.give_rewards(uuid, text, bigint, jsonb, jsonb, int)', 'public.save_dm_note(uuid, text, bigint, jsonb)', 'public.delete_dm_note(uuid, text)', 'public.get_dm_notes(uuid, jsonb)', 'public.set_base_hp(uuid, uuid, int)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
