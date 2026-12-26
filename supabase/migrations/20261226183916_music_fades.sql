-- The jukebox: a fade between a playlist's songs, and songs that go round between two points.

alter table private.playlists add column fade double precision not null default 0 check (fade between 0 and 15); -- in seconds

-- A song's loop, in seconds: played up to `end`, it goes on from `start`, for as long as it's on. The last `fade` before the
-- end is where the two run together, so there have to be two of those, and a second more, in between.
create function private.is_loop(p_loop jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_loop) = 'object' and jsonb_typeof(p_loop -> 'start') = 'number' and jsonb_typeof(p_loop -> 'end') = 'number' and jsonb_typeof(p_loop -> 'fade') = 'number'
      and not exists (select 1 from jsonb_object_keys(p_loop) k where k not in ('start', 'end', 'fade'))
    then (p_loop ->> 'start')::numeric >= 0 and (p_loop ->> 'end')::numeric <= 1000000 and (p_loop ->> 'fade')::numeric between 0 and 15
      and (p_loop ->> 'end')::numeric - (p_loop ->> 'start')::numeric >= 1 + 2 * (p_loop ->> 'fade')::numeric else false end
$$;

-- Where in a song someone is who has listened for this long. The app works it out the same way (inLoop in src/music/loop.ts):
-- only uploaded songs can run over themselves, so for the rest the fade takes no time off.
create function private.looped(p_song jsonb, p_at double precision) returns double precision
language sql immutable set search_path = '' as $$
  select case when p_song ? 'loop' and p_at >= x.back then x.start + mod((p_at - x.back)::numeric, (x.back - x.start)::numeric)::double precision else p_at end
  from (select (p_song #>> '{loop,start}')::double precision as start,
    (p_song #>> '{loop,end}')::double precision - case when p_song ->> 'kind' = 'file' then (p_song #>> '{loop,fade}')::double precision else 0 end as back) x
$$;

create or replace function private.check_songs(p_songs jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare v jsonb;
begin
  if jsonb_typeof(p_songs) is distinct from 'array' then raise exception 'bad_data'; end if;
  if jsonb_array_length(p_songs) > 500 then raise exception 'songs_full'; end if;
  for v in select value from jsonb_array_elements(p_songs) loop
    if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_object_keys(v) k where k not in ('id', 'kind', 'ref', 'title', 'secs', 'loop'))
      or coalesce(v ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,40}$' or jsonb_typeof(v -> 'title') is distinct from 'string' or length(v ->> 'title') > 200
      or (v ? 'secs' and (jsonb_typeof(v -> 'secs') <> 'number' or (v ->> 'secs')::numeric not between 0 and 1000000))
      or (v ? 'loop' and not private.is_loop(v -> 'loop'))
      or not (case v ->> 'kind' when 'youtube' then coalesce(v ->> 'ref', '') ~ '^[A-Za-z0-9_-]{11}$'
        when 'file' then coalesce(v ->> 'ref', '') ~ '^[0-9a-f-]{36}$' else false end) then raise exception 'bad_data'; end if;
  end loop;
  if (select count(distinct s ->> 'id') from jsonb_array_elements(p_songs) s) <> jsonb_array_length(p_songs) then raise exception 'bad_data'; end if;
end $$;

-- As before, with the fade. Null leaves that as it is.
drop function public.save_playlist(uuid, uuid, bigint, text, jsonb);
create function public.save_playlist(p_campaign uuid, p_id uuid, p_base bigint, p_name text, p_songs jsonb, p_fade double precision default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.playlists;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_edit'); perform private.check_songs(p_songs);
  if length(trim(coalesce(p_name, ''))) not between 1 and 80 or p_fade not between 0 and 15 then raise exception 'bad_data'; end if;
  select * into v_l from private.playlists l where l.id = p_id;
  if p_base is null then
    if found then return; end if;
    if (select count(*) from private.playlists l where l.campaign_id = p_campaign) >= 50 then raise exception 'playlists_full'; end if;
    insert into private.playlists (id, campaign_id, name, songs, fade) values (p_id, p_campaign, trim(p_name), p_songs, coalesce(p_fade, 0));
    return;
  end if;
  if not found or v_l.campaign_id <> p_campaign then raise exception 'not_found'; end if;
  if v_l.version <> p_base then raise exception 'playlist_changed'; end if;
  update private.playlists l set name = trim(p_name), songs = p_songs, fade = coalesce(p_fade, l.fade), version = l.version + 1 where l.id = p_id;
  -- a song that's changed while it plays. With another loop, or none, it goes on from where it is in the song now
  update private.now_playing n set song = s.value,
      at = case when s.value -> 'loop' is distinct from n.song -> 'loop' then private.looped(n.song, n.at + coalesce(extract(epoch from clock_timestamp() - n.since), 0)) else n.at end,
      since = case when s.value -> 'loop' is distinct from n.song -> 'loop' and n.since is not null then clock_timestamp() else n.since end
    from jsonb_array_elements(p_songs) s
    where n.campaign_id = p_campaign and n.list_id = p_id and s.value ->> 'id' = n.song ->> 'id' and s.value <> n.song;
end $$;

-- As before, but a song that loops doesn't end, and one that fades out may end that much sooner.
create or replace function public.step_music(p_campaign uuid, p_play bigint, p_do text, p_secs double precision default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_n private.now_playing; v_songs jsonb; v_song jsonb; v_queue jsonb; v_id text; v_own boolean; v_at int; v_count int; v_fade double precision;
begin
  if p_do is null or p_do not in ('next', 'prev', 'ended') then raise exception 'bad_data'; end if;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if not found or v_n.play <> p_play or v_n.song is null then return false; end if;
  if p_do = 'ended' and v_n.song ? 'loop' then return false; end if; -- it goes round until someone skips it
  select l.songs, l.fade into v_songs, v_fade from private.playlists l where l.id = v_n.list_id;
  if not private.may(p_campaign, v_me, 'music_skip') then
    if p_do <> 'ended' then raise exception 'no_permission'; end if;
    if v_n.since is null or p_secs is null or p_secs < greatest(1, coalesce((v_n.song ->> 'secs')::double precision, 0) - 5)
      or v_n.at + extract(epoch from clock_timestamp() - v_n.since) < p_secs - 5 - coalesce(v_fade, 0) then return false; end if;
  end if;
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

-- As before, with the fade, which everyone's app needs.
create or replace function public.get_music(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.music, 'now', (select jsonb_build_object('play', n.play, 'song', n.song, 'playing', n.since is not null, 'at', n.at + coalesce(extract(epoch from clock_timestamp() - n.since), 0),
        'fade', coalesce((select l.fade from private.playlists l where l.id = n.list_id), 0))
      || case when m.may then jsonb_build_object('list', n.list_id, 'repeat', n.repeat, 'shuffle', n.shuffle, 'up', n.up) else '{}' end from private.now_playing n where n.campaign_id = c.id))
    || case when m.may then jsonb_build_object('lists', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'songs', l.songs, 'version', l.version, 'fade', l.fade) order by l.created_at, l.id), '[]') from private.playlists l where l.campaign_id = c.id)) else '{}' end
  from private.campaigns c cross join lateral (select private.may(c.id, private.me(), 'music_pick') or private.may(c.id, private.me(), 'music_queue') or private.may(c.id, private.me(), 'music_edit') may) m where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

revoke all on function private.is_loop(jsonb), private.looped(jsonb, double precision) from public, anon, authenticated;
revoke all on function public.save_playlist(uuid, uuid, bigint, text, jsonb, double precision) from public, anon;
grant execute on function public.save_playlist(uuid, uuid, bigint, text, jsonb, double precision) to authenticated;
