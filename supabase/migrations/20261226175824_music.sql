-- The jukebox: playlists for a campaign, and one song playing for everyone in it. The DM, and whoever a role allows, choose
-- it. Everyone else is only told what's playing now, as the names of playlists and songs can give away what's coming.

alter table private.campaigns add column music bigint not null default 1;  -- goes up when any of this changes

create table private.playlists (
  id uuid primary key,                           -- made up by the app, so sending a new one again after a lost reply does nothing
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  songs jsonb not null default '[]',             -- [{"id", "kind": "youtube" | "file", "ref", "title", "secs"}]
  version bigint not null default 1,             -- goes up on every change; a save must name the version it started from
  created_at timestamptz not null default clock_timestamp()
);
create index playlists_campaign on private.playlists (campaign_id);
alter table private.playlists enable row level security;

create table private.now_playing (
  campaign_id uuid primary key references private.campaigns (id) on delete cascade,
  play bigint not null default 0,                -- goes up whenever a song starts, so two people pressing Next at once skip one
  list_id uuid references private.playlists (id) on delete set null,
  song jsonb,                                    -- as it was in the playlist; null = nothing is playing
  at double precision not null default 0,        -- how far in it was, in seconds, at `since`, or where it's paused
  since timestamptz,                             -- null = paused
  repeat text not null default 'list' check (repeat in ('list', 'one', 'off')),
  shuffle boolean not null default false,
  queue jsonb not null default '[]',             -- when shuffled: the playlist's songs still to come, by id
  up jsonb not null default '[]',                -- songs lined up by hand, whole, each with an id of its own. They go before the playlist's
  spot text,                                     -- the playlist's song that it goes on from. Not the one playing while that's from `up`
  past jsonb not null default '[]'               -- the playlist's songs before this one, by id, the last one last
);
alter table private.now_playing enable row level security;

create function private.music_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update private.campaigns c set music = c.music + 1 where c.id = case when tg_op = 'DELETE' then old.campaign_id else new.campaign_id end;
  return null;
end $$;
create trigger music_changed after insert or update or delete on private.playlists for each row execute function private.music_changed();
create trigger music_changed after insert or update or delete on private.now_playing for each row execute function private.music_changed();

-- Five more permissions, for the music. No role has them to begin with.
create or replace function private.check_perms(p_perms text[]) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_perms is null or cardinality(p_perms) > 30 or not p_perms <@ array['gold_add', 'gold_take', 'gold_manage', 'items_add', 'items_take', 'items_move', 'items_remove', 'custom_add', 'custom_edit',
    'food', 'storage', 'time_pass', 'time_set', 'rest_start', 'downtime_start', 'split', 'turns_start', 'fights_run', 'quests_add', 'quests_complete', 'quests_edit', 'rewards', 'casts', 'homebrew', 'roles',
    'music_play', 'music_skip', 'music_queue', 'music_pick', 'music_edit']
  then raise exception 'bad_data'; end if;
end $$;

-- ---------- playlists ----------

create function private.check_songs(p_songs jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare v jsonb;
begin
  if jsonb_typeof(p_songs) is distinct from 'array' then raise exception 'bad_data'; end if;
  if jsonb_array_length(p_songs) > 500 then raise exception 'songs_full'; end if;
  for v in select value from jsonb_array_elements(p_songs) loop
    if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_object_keys(v) k where k not in ('id', 'kind', 'ref', 'title', 'secs'))
      or coalesce(v ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,40}$' or jsonb_typeof(v -> 'title') is distinct from 'string' or length(v ->> 'title') > 200
      or (v ? 'secs' and (jsonb_typeof(v -> 'secs') <> 'number' or (v ->> 'secs')::numeric not between 0 and 1000000))
      or not (case v ->> 'kind' when 'youtube' then coalesce(v ->> 'ref', '') ~ '^[A-Za-z0-9_-]{11}$'
        when 'file' then coalesce(v ->> 'ref', '') ~ '^[0-9a-f-]{36}$' else false end) then raise exception 'bad_data'; end if;
  end loop;
  if (select count(distinct s ->> 'id') from jsonb_array_elements(p_songs) s) <> jsonb_array_length(p_songs) then raise exception 'bad_data'; end if;
end $$;

-- p_base: the version it was changed from, or null for a new one.
create function public.save_playlist(p_campaign uuid, p_id uuid, p_base bigint, p_name text, p_songs jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.playlists;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_edit'); perform private.check_songs(p_songs);
  if length(trim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'bad_data'; end if;
  select * into v_l from private.playlists l where l.id = p_id;
  if p_base is null then
    if found then return; end if;
    if (select count(*) from private.playlists l where l.campaign_id = p_campaign) >= 50 then raise exception 'playlists_full'; end if;
    insert into private.playlists (id, campaign_id, name, songs) values (p_id, p_campaign, trim(p_name), p_songs);
    return;
  end if;
  if not found or v_l.campaign_id <> p_campaign then raise exception 'not_found'; end if;
  if v_l.version <> p_base then raise exception 'playlist_changed'; end if;
  update private.playlists l set name = trim(p_name), songs = p_songs, version = l.version + 1 where l.id = p_id;
  -- a song that's been given another name while it plays
  update private.now_playing n set song = s.value from jsonb_array_elements(p_songs) s
    where n.campaign_id = p_campaign and n.list_id = p_id and s.value ->> 'id' = n.song ->> 'id' and s.value <> n.song;
end $$;

-- What's playing plays on to its end.
create function public.delete_playlist(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_edit');
  delete from private.playlists l where l.id = p_id and l.campaign_id = p_campaign;
end $$;

-- ---------- what's playing ----------

create function private.song_in(p_songs jsonb, p_id text) returns jsonb
language sql immutable set search_path = '' as $$ select s.value from jsonb_array_elements(p_songs) s where s.value ->> 'id' = p_id limit 1 $$;
create function private.shuffled(p_songs jsonb, p_but text) returns jsonb
language sql volatile set search_path = '' as $$
  select coalesce(jsonb_agg(x.id order by x.r), '[]') from (select s.value -> 'id' id, random() r from jsonb_array_elements(p_songs) s where s.value ->> 'id' is distinct from p_but) x
$$;

-- Start a song from the beginning. Null stops the music, and forgets what was lined up. p_spot: for a song that isn't the playlist's own.
create function private.start_song(p_campaign uuid, p_list uuid, p_song jsonb, p_queue jsonb, p_past jsonb, p_spot text default null) returns void
language sql security definer set search_path = '' as $$
  update private.now_playing n set play = n.play + 1, list_id = p_list, song = p_song, at = 0, since = case when p_song is not null then clock_timestamp() end, queue = p_queue,
    spot = coalesce(p_spot, p_song ->> 'id'), up = case when p_song is null then '[]' else n.up end,
    past = (select coalesce(jsonb_agg(x.value order by x.ordinality), '[]') from jsonb_array_elements(p_past) with ordinality x where x.ordinality > jsonb_array_length(p_past) - 50)
  where n.campaign_id = p_campaign
$$;

-- Play a playlist, from one of its songs, or from its first (any, when shuffled).
create function public.play_music(p_campaign uuid, p_list uuid, p_song text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n private.now_playing; v_songs jsonb; v_song jsonb; v_queue jsonb := '[]';
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_pick');
  select l.songs into v_songs from private.playlists l where l.id = p_list and l.campaign_id = p_campaign;
  if not found then raise exception 'not_found'; end if;
  if jsonb_array_length(v_songs) = 0 then raise exception 'playlist_empty'; end if;
  insert into private.now_playing (campaign_id) values (p_campaign) on conflict do nothing;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if p_song is not null then
    v_song := private.song_in(v_songs, p_song);
    if v_song is null then raise exception 'not_found'; end if;
  elsif v_n.shuffle then v_song := private.song_in(v_songs, private.shuffled(v_songs, null) ->> 0);
  else v_song := v_songs -> 0; end if;
  if v_n.shuffle then v_queue := private.shuffled(v_songs, v_song ->> 'id'); end if;
  perform private.start_song(p_campaign, p_list, v_song, v_queue, case when v_n.list_id is distinct from p_list or v_n.song is null then '[]' when v_n.song ->> 'id' = v_n.spot then v_n.past || jsonb_build_array(v_n.spot) else v_n.past end);
end $$;

-- On to another song: next, prev, or what follows once this one has ended. p_play is the one it's said about, so when
-- several say it at once, only the first counts. Every listener's app says when a song has ended, as nobody else might be
-- there to; from someone who may not skip songs, it counts once the song has had time to end. False: nothing was done.
create function public.step_music(p_campaign uuid, p_play bigint, p_do text, p_secs double precision default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_n private.now_playing; v_songs jsonb; v_song jsonb; v_queue jsonb; v_id text; v_own boolean; v_at int; v_count int;
begin
  if p_do is null or p_do not in ('next', 'prev', 'ended') then raise exception 'bad_data'; end if;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if not found or v_n.play <> p_play or v_n.song is null then return false; end if;
  if not private.may(p_campaign, v_me, 'music_skip') then
    if p_do <> 'ended' then raise exception 'no_permission'; end if;
    if v_n.since is null or p_secs is null or p_secs < greatest(1, coalesce((v_n.song ->> 'secs')::double precision, 0) - 5)
      or v_n.at + extract(epoch from clock_timestamp() - v_n.since) < p_secs - 5 then return false; end if;
  end if;
  select l.songs into v_songs from private.playlists l where l.id = v_n.list_id;
  v_count := coalesce(jsonb_array_length(v_songs), 0); v_queue := v_n.queue; v_id := v_n.spot; v_own := v_n.song ->> 'id' = v_id;
  if p_do = 'prev' then
    if v_count = 0 then perform private.start_song(p_campaign, v_n.list_id, v_n.song, v_queue, v_n.past, v_id); return true; end if;
    while v_song is null and jsonb_array_length(v_n.past) > 0 loop
      v_song := private.song_in(v_songs, v_n.past ->> -1); v_n.past := v_n.past - -1;
    end loop;
    if v_song is null then
      select greatest(s.ordinality - 2, 0) into v_at from jsonb_array_elements(v_songs) with ordinality s where s.value ->> 'id' = v_id;
      v_song := v_songs -> coalesce(v_at, 0);
    end if;
    -- so that Next comes back to this one
    if not v_own then update private.now_playing n set up = jsonb_build_array(v_n.song) || n.up where n.campaign_id = p_campaign;
    elsif v_n.shuffle then v_queue := jsonb_build_array(v_id) || v_queue; end if;
    perform private.start_song(p_campaign, v_n.list_id, v_song, v_queue, v_n.past);
    return true;
  end if;
  if v_own then v_n.past := v_n.past || jsonb_build_array(v_id); end if;
  if jsonb_array_length(v_n.up) > 0 then
    update private.now_playing n set up = n.up - 0 where n.campaign_id = p_campaign;
    perform private.start_song(p_campaign, v_n.list_id, v_n.up -> 0, v_queue, v_n.past, v_id);
    return true;
  end if;
  if p_do = 'ended' and v_n.repeat = 'one' then -- after one that was lined up: back to the one being repeated
    v_song := case when not v_own then private.song_in(v_songs, v_id) end;
    perform private.start_song(p_campaign, v_n.list_id, coalesce(v_song, v_n.song), v_queue, v_n.past - -1, v_id);
    return true;
  end if;
  if v_count = 0 then perform private.start_song(p_campaign, null, null, '[]', '[]'); return true; end if;
  if v_n.shuffle then
    for i in 1..2 loop
      while v_song is null and jsonb_array_length(v_queue) > 0 loop
        v_song := private.song_in(v_songs, v_queue ->> 0); v_queue := v_queue - 0;
      end loop;
      exit when v_song is not null or (p_do = 'ended' and v_n.repeat = 'off');
      v_queue := private.shuffled(v_songs, case when v_count > 1 then v_id end); -- all played: once more round
    end loop;
  else
    select s.ordinality into v_at from jsonb_array_elements(v_songs) with ordinality s where s.value ->> 'id' = v_id;
    v_at := coalesce(v_at, 0); -- the one after this, counting from 0. If it was taken out: the first
    if v_at < v_count then v_song := v_songs -> v_at;
    elsif p_do = 'next' or v_n.repeat = 'list' then v_song := v_songs -> 0; end if;
  end if;
  perform private.start_song(p_campaign, v_n.list_id, v_song, v_queue, v_n.past);
  return true;
end $$;

-- p_set: any of {paused, at, stop} for the song p_play, and {repeat, shuffle} for whatever plays.
create function public.set_music(p_campaign uuid, p_play bigint, p_set jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_n private.now_playing; v_now timestamptz := clock_timestamp(); v_at double precision; v_songs jsonb;
begin
  if jsonb_typeof(p_set) is distinct from 'object' or exists (select 1 from jsonb_each(p_set) x where not case x.key when 'at' then jsonb_typeof(x.value) = 'number' and (x.value #>> '{}')::numeric between 0 and 1000000
    when 'repeat' then x.value in ('"list"', '"one"', '"off"') when 'paused' then jsonb_typeof(x.value) = 'boolean' when 'stop' then x.value = 'true' when 'shuffle' then jsonb_typeof(x.value) = 'boolean' else false end) then raise exception 'bad_data'; end if;
  if p_set ?| array['paused', 'at'] then perform private.need(p_campaign, v_me, 'music_play'); end if;
  if p_set ?| array['stop', 'repeat', 'shuffle'] then perform private.need(p_campaign, v_me, 'music_pick'); end if;
  insert into private.now_playing (campaign_id) values (p_campaign) on conflict do nothing;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if p_set ? 'repeat' then update private.now_playing n set repeat = p_set ->> 'repeat' where n.campaign_id = p_campaign; end if;
  if p_set ? 'shuffle' and (p_set -> 'shuffle')::boolean <> v_n.shuffle then
    select l.songs into v_songs from private.playlists l where l.id = v_n.list_id;
    update private.now_playing n set shuffle = not v_n.shuffle, queue = case when not v_n.shuffle and v_songs is not null then private.shuffled(v_songs, v_n.spot) else '[]' end where n.campaign_id = p_campaign;
  end if;
  if v_n.play is distinct from p_play or v_n.song is null then return; end if;
  if p_set ? 'stop' then perform private.start_song(p_campaign, v_n.list_id, null, '[]', '[]'); return; end if;
  if p_set ?| array['paused', 'at'] then
    v_at := coalesce((p_set ->> 'at')::double precision, v_n.at + coalesce(extract(epoch from v_now - v_n.since), 0));
    update private.now_playing n set at = v_at, since = case when not coalesce((p_set ->> 'paused')::boolean, v_n.since is null) then v_now end where n.campaign_id = p_campaign;
  end if;
end $$;

-- What's lined up. p_do is one of {add: songs, first: true to put them at the front}, {remove: id} and {move: id, to: place, from 0}.
-- With nothing playing, the first one added starts.
create function public.queue_music(p_campaign uuid, p_do jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n private.now_playing; v_up jsonb; v_new jsonb; v_song jsonb;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_queue');
  if jsonb_typeof(p_do) is distinct from 'object' then raise exception 'bad_data'; end if;
  insert into private.now_playing (campaign_id) values (p_campaign) on conflict do nothing;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if p_do ? 'add' then
    perform private.check_songs(p_do -> 'add');
    -- not the ones it has already, when it's sent again after a lost reply
    select coalesce(jsonb_agg(s.value order by s.ordinality), '[]') into v_new from jsonb_array_elements(p_do -> 'add') with ordinality s
      where private.song_in(v_n.up, s.value ->> 'id') is null and s.value ->> 'id' is distinct from v_n.song ->> 'id';
    v_up := case when p_do -> 'first' = 'true' then v_new || v_n.up else v_n.up || v_new end;
    if jsonb_array_length(v_up) > 100 then raise exception 'queue_full'; end if;
    if v_n.song is null and jsonb_array_length(v_up) > 0 then v_song := v_up -> 0; v_up := v_up - 0; end if;
  else
    select coalesce(jsonb_agg(s.value order by s.ordinality), '[]') into v_up from jsonb_array_elements(v_n.up) with ordinality s
      where s.value ->> 'id' is distinct from coalesce(p_do ->> 'remove', p_do ->> 'move');
    if p_do ? 'move' then
      if jsonb_typeof(p_do -> 'to') is distinct from 'number' or (p_do ->> 'to') !~ '^[0-9]{1,3}$' then raise exception 'bad_data'; end if;
      v_new := private.song_in(v_n.up, p_do ->> 'move');
      if v_new is null then return; end if; -- it has started, or been taken out
      v_up := jsonb_insert(v_up, array[least((p_do ->> 'to')::int, jsonb_array_length(v_up))::text], v_new);
    elsif not p_do ? 'remove' then raise exception 'bad_data'; end if;
  end if;
  if v_up <> v_n.up then update private.now_playing n set up = v_up where n.campaign_id = p_campaign; end if;
  if v_song is not null then perform private.start_song(p_campaign, null, v_song, '[]', '[]'); end if;
end $$;

-- What's playing and how far in it is now, with the playlists and what's lined up for those who may use them.
create function public.get_music(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.music, 'now', (select jsonb_build_object('play', n.play, 'song', n.song, 'playing', n.since is not null, 'at', n.at + coalesce(extract(epoch from clock_timestamp() - n.since), 0))
      || case when m.may then jsonb_build_object('list', n.list_id, 'repeat', n.repeat, 'shuffle', n.shuffle, 'up', n.up) else '{}' end from private.now_playing n where n.campaign_id = c.id))
    || case when m.may then jsonb_build_object('lists', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'songs', l.songs, 'version', l.version) order by l.created_at, l.id), '[]') from private.playlists l where l.campaign_id = c.id)) else '{}' end
  from private.campaigns c cross join lateral (select private.may(c.id, private.me(), 'music_pick') or private.may(c.id, private.me(), 'music_queue') or private.may(c.id, private.me(), 'music_edit') may) m where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

-- ---------- uploaded songs ----------
-- Files are <campaign>/<made-up id>. The app takes them out once no playlist has them.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('music', 'music', false, 20971520, array['audio/*']);

create function private.music_folder(p_name text) returns uuid
language sql immutable set search_path = '' as $$ select case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f-]{36}$' then split_part(p_name, '/', 1)::uuid end $$;
create function private.may_hear_music(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(private.in_campaign(private.music_folder(p_name), auth.uid()), false) $$;
create function private.may_remove_music(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(private.may(private.music_folder(p_name), auth.uid(), 'music_edit'), false) $$;
-- 100 MB in each campaign, and 400 MB in all, so music never takes the space that characters' pictures need. Sizes are the
-- ones storage recorded, so either can go over by part of one file.
create function private.may_add_music(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.may_remove_music(p_name) and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 419430400
    and coalesce(sum((o.metadata ->> 'size')::bigint) filter (where o.name like split_part(p_name, '/', 1) || '/%'), 0) < 104857600
  from storage.objects o where o.bucket_id = 'music'
$$;
create policy "music: hear" on storage.objects for select to authenticated using (bucket_id = 'music' and private.may_hear_music(name));
create policy "music: add" on storage.objects for insert to authenticated with check (bucket_id = 'music' and private.may_add_music(name));
create policy "music: remove" on storage.objects for delete to authenticated using (bucket_id = 'music' and private.may_remove_music(name));

-- ---------- what the app fetches ----------

-- As before, with the music's version.
create or replace function public.party_state(p_since jsonb default '{}') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'dm', private.name_of(c.dm), 'is_dm', c.dm = private.me(), 'version', c.version, 'stash', c.stash, 'quests', c.quests, 'music', c.music, 'settings', c.settings, 'roll_to', true, 'notes', case when c.dm = private.me() then c.notes end,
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
        'name', e.character_name, 'kind', e.kind, 'text', e.text, 'data', e.data, 'private', e.private, 'shown_to', e.shown_to, 'at', e.at) order by e.id desc), '[]')
      from (select * from private.campaign_events x where x.campaign_id = c.id and x.id > coalesce((p_since ->> c.id::text)::bigint, 0)
        and (not x.private or c.dm = private.me() or x.subject = private.me() or x.actor = private.me() or private.me() = any (x.shown_to))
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
    'fights', private.fights_for(c.id),
    'checks', private.checks_for(c.id, c.dm = private.me())
  ) order by c.created_at), '[]')
  from private.campaigns c where private.in_campaign(c.id, private.me())
$$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.may_add_picture(text), private.may_see_picture(text), private.may_listen(text),
  private.may_hear_music(text), private.may_add_music(text), private.may_remove_music(text) to authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.save_playlist(uuid, uuid, bigint, text, jsonb)', 'public.delete_playlist(uuid, uuid)', 'public.play_music(uuid, uuid, text)',
    'public.step_music(uuid, bigint, text, double precision)', 'public.set_music(uuid, bigint, jsonb)', 'public.queue_music(uuid, jsonb)', 'public.get_music(uuid)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
