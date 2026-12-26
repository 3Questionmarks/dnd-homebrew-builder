-- Playlists of a player's own, which only they see and hear, and more to keep playlists in order with: tags, favourites, an
-- order of their own, and ones in a campaign that only whoever made them sees. Everyone in a campaign can say whether they
-- like the song that's playing. Those who run the music see how many do and don't, and never who.

alter table private.playlists alter column campaign_id drop not null;
alter table private.playlists
  add column owner uuid references auth.users (id) on delete cascade,     -- a player's own. Otherwise it's a campaign's
  add column maker uuid references auth.users (id) on delete set null,    -- who made a campaign's. Null, from before this was kept: the DM
  add column hidden boolean not null default false,                       -- only its maker sees it
  add column tags jsonb not null default '[]',
  add column sort text not null default 'custom' check (sort in ('custom', 'name', 'artist', 'length', 'likes')),  -- `songs` stays in the order it was given by hand
  add column place bigint,                                                -- lists go in this order
  add constraint playlists_whose check ((campaign_id is null) <> (owner is null) and not (hidden and campaign_id is null));
create sequence private.playlist_place;
update private.playlists l set place = x.n from (select id, row_number() over (order by created_at, id) n from private.playlists) x where x.id = l.id;
select setval('private.playlist_place', (select count(*) + 1 from private.playlists));
alter table private.playlists alter column place set default nextval('private.playlist_place'), alter column place set not null;
create index playlists_owner on private.playlists (owner);

-- what the playlist still has to play was put in another order by hand, or had songs taken out: `queue` has it, as when shuffled
alter table private.now_playing add column edited boolean not null default false;

create table private.playlist_pins (              -- each player's favourites
  user_id uuid not null references auth.users (id) on delete cascade,
  list_id uuid not null references private.playlists (id) on delete cascade,
  primary key (user_id, list_id)
);
create index playlist_pins_list on private.playlist_pins (list_id);
alter table private.playlist_pins enable row level security;

create table private.song_votes (                 -- about the song itself, so they show in every playlist it's in
  campaign_id uuid not null references private.campaigns (id) on delete cascade,
  kind text not null, ref text not null,
  user_id uuid not null references auth.users (id) on delete cascade,  -- one each. It's never sent to anyone
  up boolean not null,
  primary key (campaign_id, kind, ref, user_id)
);
create index song_votes_user on private.song_votes (user_id);
alter table private.song_votes enable row level security;
create trigger music_changed after insert or update or delete on private.song_votes for each row execute function private.music_changed();

create function private.sees_lists(p_campaign uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.may(p_campaign, p_user, 'music_pick') or private.may(p_campaign, p_user, 'music_queue') or private.may(p_campaign, p_user, 'music_edit')
$$;
-- Whether a playlist is this player's to hide or show again.
create function private.made_list(p_l private.playlists, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(p_l.maker = p_user, private.is_dm(p_l.campaign_id, p_user)) $$;
-- For one of a campaign's, by someone who sees its playlists. Once whoever hid it has left, it's the DM's.
create function private.sees_list(p_l private.playlists, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not p_l.hidden or private.made_list(p_l, p_user) or (private.is_dm(p_l.campaign_id, p_user) and not private.in_campaign(p_l.campaign_id, p_l.maker))
$$;

-- A playlist's songs in the order they're shown and played in. Those without what it goes by come last.
create function private.in_order(p_l private.playlists) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_l.sort = 'custom' then p_l.songs else (
    select coalesce(jsonb_agg(s.value order by
        case when p_l.sort = 'likes' then (select count(*) filter (where v.up) - count(*) filter (where not v.up) from private.song_votes v where v.campaign_id = p_l.campaign_id and v.kind = s.value ->> 'kind' and v.ref = s.value ->> 'ref') end desc nulls last,
        case when p_l.sort = 'length' then (s.value ->> 'secs')::numeric end nulls last,
        case when p_l.sort = 'artist' then nullif(lower(s.value ->> 'artist'), '') end nulls last,
        case when p_l.sort in ('name', 'artist') then nullif(lower(s.value ->> 'title'), '') end nulls last, s.ordinality), '[]')
    from jsonb_array_elements(p_l.songs) with ordinality s) end
$$;
-- The ids of the songs after one.
create function private.after_song(p_songs jsonb, p_id text) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(s.value -> 'id' order by s.ordinality), '[]') from jsonb_array_elements(p_songs) with ordinality s
    where s.ordinality > coalesce((select x.ordinality from jsonb_array_elements(p_songs) with ordinality x where x.value ->> 'id' = p_id), 0)
$$;

create function private.check_tags(p_tags jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_tags) <> 'array' or jsonb_array_length(p_tags) > 10
    or exists (select 1 from jsonb_array_elements(p_tags) t where jsonb_typeof(t.value) <> 'string' or length(trim(t.value #>> '{}')) not between 1 and 30)
    or (select count(distinct lower(t.value #>> '{}')) from jsonb_array_elements(p_tags) t) <> jsonb_array_length(p_tags) then raise exception 'bad_data'; end if;
end $$;

-- As before, with the artist and album.
create or replace function private.check_songs(p_songs jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare v jsonb;
begin
  if jsonb_typeof(p_songs) is distinct from 'array' then raise exception 'bad_data'; end if;
  if jsonb_array_length(p_songs) > 500 then raise exception 'songs_full'; end if;
  for v in select value from jsonb_array_elements(p_songs) loop
    if jsonb_typeof(v) <> 'object' or exists (select 1 from jsonb_object_keys(v) k where k not in ('id', 'kind', 'ref', 'title', 'secs', 'loop', 'artist', 'album'))
      or coalesce(v ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,40}$' or jsonb_typeof(v -> 'title') is distinct from 'string' or length(v ->> 'title') > 200
      or exists (select 1 from jsonb_each(v) x where x.key in ('artist', 'album') and (jsonb_typeof(x.value) <> 'string' or length(x.value #>> '{}') > 200))
      or (v ? 'secs' and (jsonb_typeof(v -> 'secs') <> 'number' or (v ->> 'secs')::numeric not between 0 and 1000000))
      or (v ? 'loop' and not private.is_loop(v -> 'loop'))
      or not (case v ->> 'kind' when 'youtube' then coalesce(v ->> 'ref', '') ~ '^[A-Za-z0-9_-]{11}$'
        when 'file' then coalesce(v ->> 'ref', '') ~ '^[0-9a-f-]{36}$' else false end) then raise exception 'bad_data'; end if;
  end loop;
  if (select count(distinct s ->> 'id') from jsonb_array_elements(p_songs) s) <> jsonb_array_length(p_songs) then raise exception 'bad_data'; end if;
end $$;

-- As before, and for a player's own playlist without a campaign. What's null stays as it is, the songs too. While they're
-- sorted, they come here in that order, so the one given by hand is kept, unless `p_sort` says that's what this is.
drop function public.save_playlist(uuid, uuid, bigint, text, jsonb, double precision);
create function public.save_playlist(p_campaign uuid, p_id uuid, p_base bigint, p_name text, p_songs jsonb, p_fade double precision default null, p_tags jsonb default null, p_hidden boolean default null, p_sort text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_l private.playlists; v_me uuid := private.me(); v_songs jsonb := p_songs;
begin
  if p_campaign is null then perform pg_advisory_xact_lock(hashtextextended(v_me::text, 0));
  else perform private.need(p_campaign, private.hold_party(p_campaign), 'music_edit'); end if;
  if p_songs is not null or p_base is null then perform private.check_songs(p_songs); end if;
  perform private.check_tags(p_tags);
  if length(trim(coalesce(p_name, ''))) not between 1 and 80 or p_fade not between 0 and 15 or (p_campaign is null and (p_hidden or p_sort = 'likes')) or p_sort not in ('custom', 'name', 'artist', 'length', 'likes') then raise exception 'bad_data'; end if;
  select * into v_l from private.playlists l where l.id = p_id;
  if p_base is null then
    if found then return; end if;
    if (select count(*) from private.playlists l where l.campaign_id = p_campaign or (p_campaign is null and l.owner = v_me)) >= 50 then raise exception 'playlists_full'; end if;
    insert into private.playlists (id, campaign_id, owner, maker, name, songs, fade, tags, hidden, sort)
      values (p_id, p_campaign, case when p_campaign is null then v_me end, case when p_campaign is not null then v_me end, trim(p_name), p_songs, coalesce(p_fade, 0), coalesce(p_tags, '[]'), coalesce(p_hidden, false), coalesce(p_sort, 'custom'));
    return;
  end if;
  if not found or v_l.campaign_id is distinct from p_campaign or not coalesce(case when p_campaign is null then v_l.owner = v_me else private.sees_list(v_l, v_me) end, false) then raise exception 'not_found'; end if;
  if v_l.version <> p_base then raise exception 'playlist_changed'; end if;
  if p_hidden and not v_l.hidden and not private.made_list(v_l, v_me) then raise exception 'no_permission'; end if;
  if v_songs is null then v_songs := v_l.songs;
  elsif coalesce(p_sort, v_l.sort) <> 'custom' then
    select coalesce(jsonb_agg(s.value order by o.ordinality nulls last, s.ordinality), '[]') into v_songs from jsonb_array_elements(p_songs) with ordinality s
      left join jsonb_array_elements(v_l.songs) with ordinality o on o.value ->> 'id' = s.value ->> 'id';
  end if;
  update private.playlists l set name = trim(p_name), songs = v_songs, sort = coalesce(p_sort, l.sort), fade = coalesce(p_fade, l.fade), tags = coalesce(p_tags, l.tags), hidden = coalesce(p_hidden, l.hidden),
    maker = case when p_hidden then v_me else l.maker end, version = l.version + 1 where l.id = p_id;
  -- a song that's changed while it plays. With another loop, or none, it goes on from where it is in the song now
  update private.now_playing n set song = s.value,
      at = case when s.value -> 'loop' is distinct from n.song -> 'loop' then private.looped(n.song, n.at + coalesce(extract(epoch from clock_timestamp() - n.since), 0)) else n.at end,
      since = case when s.value -> 'loop' is distinct from n.song -> 'loop' and n.since is not null then clock_timestamp() else n.since end
    from jsonb_array_elements(p_songs) s
    where n.campaign_id = p_campaign and n.list_id = p_id and s.value ->> 'id' = n.song ->> 'id' and s.value <> n.song;
end $$;

create or replace function public.delete_playlist(p_campaign uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if p_campaign is null then delete from private.playlists l where l.id = p_id and l.owner = v_me; return; end if;
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_edit');
  delete from private.playlists l where l.id = p_id and l.campaign_id = p_campaign and private.sees_list(l, v_me);
end $$;

-- Put playlists in this order. Any it doesn't name, such as ones hidden from this player, stay where they are.
create function public.order_playlists(p_campaign uuid, p_ids jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if jsonb_typeof(p_ids) is distinct from 'array' or jsonb_array_length(p_ids) > 50 then raise exception 'bad_data'; end if;
  if p_campaign is not null then perform private.need(p_campaign, private.hold_party(p_campaign), 'music_edit'); end if;
  with got as (select l.id, l.place, min(x.ordinality) n from jsonb_array_elements_text(p_ids) with ordinality x join private.playlists l on l.id::text = x.value
      where case when p_campaign is null then l.owner = v_me else l.campaign_id = p_campaign and private.sees_list(l, v_me) end group by l.id, l.place),
    a as (select id, row_number() over (order by n) r from got), b as (select place, row_number() over (order by place) r from got)
  update private.playlists l set place = b.place from a join b using (r) where l.id = a.id and l.place <> b.place;
end $$;

create function public.pin_playlist(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_l private.playlists;
begin
  select * into v_l from private.playlists l where l.id = p_id;
  if not found or not coalesce(case when v_l.campaign_id is null then v_l.owner = v_me else private.sees_lists(v_l.campaign_id, v_me) and private.sees_list(v_l, v_me) end, false) then raise exception 'not_found'; end if;
  if p_on then insert into private.playlist_pins (user_id, list_id) values (v_me, p_id) on conflict do nothing;
  else delete from private.playlist_pins p where p.user_id = v_me and p.list_id = p_id; end if;
  update private.campaigns c set music = c.music + 1 where c.id = v_l.campaign_id; -- so their other devices fetch it
end $$;

-- Whether this player likes the song that's playing. Null takes back what they said.
create function public.vote_song(p_campaign uuid, p_play bigint, p_up boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_n private.now_playing;
begin
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if not found or v_n.play <> p_play or v_n.song is null then raise exception 'song_over'; end if;
  if p_up is null then delete from private.song_votes v where v.campaign_id = p_campaign and v.kind = v_n.song ->> 'kind' and v.ref = v_n.song ->> 'ref' and v.user_id = v_me; return; end if;
  insert into private.song_votes (campaign_id, kind, ref, user_id, up) values (p_campaign, v_n.song ->> 'kind', v_n.song ->> 'ref', v_me, p_up)
    on conflict (campaign_id, kind, ref, user_id) do update set up = p_up;
end $$;

-- As before, but not from a playlist that's hidden from this player.
create or replace function public.play_music(p_campaign uuid, p_list uuid, p_song text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n private.now_playing; v_songs jsonb; v_song jsonb; v_queue jsonb := '[]'; v_likes boolean;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_pick');
  select private.in_order(l), l.sort = 'likes' into v_songs, v_likes from private.playlists l where l.id = p_list and l.campaign_id = p_campaign and private.sees_list(l, private.me());
  if not found then raise exception 'not_found'; end if;
  if jsonb_array_length(v_songs) = 0 then raise exception 'playlist_empty'; end if;
  insert into private.now_playing (campaign_id) values (p_campaign) on conflict do nothing;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if p_song is not null then
    v_song := private.song_in(v_songs, p_song);
    if v_song is null then raise exception 'not_found'; end if;
  elsif v_n.shuffle then v_song := private.song_in(v_songs, private.shuffled(v_songs, null) ->> 0);
  else v_song := v_songs -> 0; end if;
  if v_n.shuffle then v_queue := private.shuffled(v_songs, v_song ->> 'id'); elsif v_likes then v_queue := private.after_song(v_songs, v_song ->> 'id'); end if;
  update private.now_playing n set edited = v_likes and not n.shuffle where n.campaign_id = p_campaign;
  perform private.start_song(p_campaign, p_list, v_song, v_queue, case when v_n.list_id is distinct from p_list or v_n.song is null then '[]' when v_n.song ->> 'id' = v_n.spot then v_n.past || jsonb_build_array(v_n.spot) else v_n.past end);
end $$;

-- As before, minding the order that what's to come was given by hand.
create or replace function private.start_song(p_campaign uuid, p_list uuid, p_song jsonb, p_queue jsonb, p_past jsonb, p_spot text default null) returns void
language sql security definer set search_path = '' as $$
  update private.now_playing n set play = n.play + 1, list_id = p_list, song = p_song, at = 0, since = case when p_song is not null then clock_timestamp() end, queue = p_queue, edited = n.edited and p_song is not null,
    spot = coalesce(p_spot, p_song ->> 'id'), up = case when p_song is null then '[]' else n.up end,
    past = (select coalesce(jsonb_agg(x.value order by x.ordinality), '[]') from jsonb_array_elements(p_past) with ordinality x where x.ordinality > jsonb_array_length(p_past) - 50)
  where n.campaign_id = p_campaign
$$;

create or replace function public.step_music(p_campaign uuid, p_play bigint, p_do text, p_secs double precision default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.hold_party(p_campaign); v_n private.now_playing; v_songs jsonb; v_song jsonb; v_queue jsonb; v_id text; v_own boolean; v_at int; v_count int; v_fade double precision; v_likes boolean;
begin
  if p_do is null or p_do not in ('next', 'prev', 'ended') then raise exception 'bad_data'; end if;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if not found or v_n.play <> p_play or v_n.song is null then return false; end if;
  if p_do = 'ended' and v_n.song ? 'loop' then return false; end if; -- it goes round until someone skips it
  select private.in_order(l), l.fade, l.sort = 'likes' into v_songs, v_fade, v_likes from private.playlists l where l.id = v_n.list_id;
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
    elsif v_n.shuffle or v_n.edited then v_queue := jsonb_build_array(v_id) || v_queue; end if;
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
  elsif v_n.edited then
    while v_song is null and jsonb_array_length(v_queue) > 0 loop
      v_song := private.song_in(v_songs, v_queue ->> 0); v_queue := v_queue - 0;
    end loop;
    if v_song is null then -- that was the last. From here it's in the playlist's own order again
      update private.now_playing n set edited = v_likes where n.campaign_id = p_campaign;
      if p_do = 'next' or v_n.repeat = 'list' then v_song := v_songs -> 0; if v_likes then v_queue := private.after_song(v_songs, v_song ->> 'id'); end if; end if;
    end if;
  else
    select s.ordinality into v_at from jsonb_array_elements(v_songs) with ordinality s where s.value ->> 'id' = v_id;
    v_at := coalesce(v_at, 0); -- the one after this, counting from 0. If it was taken out: the first
    if v_at < v_count then v_song := v_songs -> v_at;
    elsif p_do = 'next' or v_n.repeat = 'list' then v_song := v_songs -> 0; end if;
  end if;
  perform private.start_song(p_campaign, v_n.list_id, v_song, v_queue, v_n.past);
  return true;
end $$;

create or replace function public.set_music(p_campaign uuid, p_play bigint, p_set jsonb) returns void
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
    update private.now_playing n set shuffle = not v_n.shuffle, edited = false, queue = case when not v_n.shuffle and v_songs is not null then private.shuffled(v_songs, v_n.spot) else '[]' end where n.campaign_id = p_campaign;
  end if;
  if v_n.play is distinct from p_play or v_n.song is null then return; end if;
  if p_set ? 'stop' then perform private.start_song(p_campaign, v_n.list_id, null, '[]', '[]'); return; end if;
  if p_set ?| array['paused', 'at'] then
    v_at := coalesce((p_set ->> 'at')::double precision, v_n.at + coalesce(extract(epoch from v_now - v_n.since), 0));
    update private.now_playing n set at = v_at, since = case when not coalesce((p_set ->> 'paused')::boolean, v_n.since is null) then v_now end where n.campaign_id = p_campaign;
  end if;
end $$;

-- As before, and {up: songs, had: ids, coming: ids} for everything that's up next at once: the queue as it should be, the ids it
-- had when this was made, and the playlist's songs that still follow it. That last part doesn't change the playlist itself.
create or replace function public.queue_music(p_campaign uuid, p_do jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n private.now_playing; v_up jsonb; v_new jsonb; v_song jsonb;
begin
  perform private.need(p_campaign, private.hold_party(p_campaign), 'music_queue');
  if jsonb_typeof(p_do) is distinct from 'object' then raise exception 'bad_data'; end if;
  insert into private.now_playing (campaign_id) values (p_campaign) on conflict do nothing;
  select * into v_n from private.now_playing n where n.campaign_id = p_campaign;
  if p_do ? 'up' then
    perform private.check_songs(p_do -> 'up');
    if jsonb_typeof(p_do -> 'had') is distinct from 'array' or (p_do ? 'coming' and (jsonb_typeof(p_do -> 'coming') <> 'array' or jsonb_array_length(p_do -> 'coming') > 500)) then raise exception 'bad_data'; end if;
    -- what has started or been taken out since they looked stays gone, and what was added since goes last
    select coalesce(jsonb_agg(s.value order by s.ordinality), '[]') into v_up from jsonb_array_elements(p_do -> 'up') with ordinality s
      where not (p_do -> 'had') ? (s.value ->> 'id') or private.song_in(v_n.up, s.value ->> 'id') is not null;
    select v_up || coalesce(jsonb_agg(s.value order by s.ordinality), '[]') into v_up from jsonb_array_elements(v_n.up) with ordinality s
      where not (p_do -> 'had') ? (s.value ->> 'id') and private.song_in(v_up, s.value ->> 'id') is null;
    if jsonb_array_length(v_up) > 100 then raise exception 'queue_full'; end if;
    if p_do ? 'coming' and v_n.song is not null then
      update private.now_playing n set edited = true, queue = (select coalesce(jsonb_agg(x.value order by x.ordinality), '[]') from jsonb_array_elements(p_do -> 'coming') with ordinality x
        where x.value #>> '{}' is distinct from n.spot and private.song_in((select l.songs from private.playlists l where l.id = n.list_id), x.value #>> '{}') is not null) where n.campaign_id = p_campaign;
    end if;
  elsif p_do ? 'add' then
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

create function private.list_for(p_l private.playlists, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_l.id, 'name', p_l.name, 'songs', private.in_order(p_l), 'sort', p_l.sort, 'version', p_l.version, 'fade', p_l.fade, 'tags', p_l.tags,
      'pinned', exists (select 1 from private.playlist_pins p where p.list_id = p_l.id and p.user_id = p_user))
    || case when p_l.campaign_id is null then '{}' else jsonb_build_object('hidden', p_l.hidden, 'mine', private.made_list(p_l, p_user)) end
$$;

-- As before, with this player's own thumb on the song that's playing. For those who see the playlists: how many thumbs each
-- song has, up and down, what the playlist plays next, and the uploads used by playlists that are hidden from them, so those aren't cleared away.
create or replace function public.get_music(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.music, 'now', (select jsonb_build_object('play', n.play, 'song', n.song, 'playing', n.since is not null, 'at', n.at + coalesce(extract(epoch from clock_timestamp() - n.since), 0),
        'fade', coalesce((select l.fade from private.playlists l where l.id = n.list_id), 0),
        'vote', (select v.up from private.song_votes v where v.campaign_id = c.id and v.kind = n.song ->> 'kind' and v.ref = n.song ->> 'ref' and v.user_id = m.me))
      || case when m.may then jsonb_build_object('list', n.list_id, 'repeat', n.repeat, 'shuffle', n.shuffle, 'up', n.up) || coalesce((select jsonb_build_object('coming', case when n.shuffle or n.edited then n.queue else
          private.after_song(private.in_order(l), n.spot) end)
          from private.playlists l where l.id = n.list_id and n.song is not null and private.sees_list(l, m.me)), '{}') else '{}' end from private.now_playing n where n.campaign_id = c.id))
    || case when m.may then jsonb_build_object(
      'lists', (select coalesce(jsonb_agg(private.list_for(l, m.me) order by l.place), '[]') from private.playlists l where l.campaign_id = c.id and private.sees_list(l, m.me)),
      'held', (select coalesce(jsonb_agg(distinct s.value -> 'ref'), '[]') from private.playlists l, jsonb_array_elements(l.songs) s where l.campaign_id = c.id and not private.sees_list(l, m.me) and s.value ->> 'kind' = 'file'),
      'votes', (select coalesce(jsonb_object_agg(x.kind || ':' || x.ref, jsonb_build_array(x.ups, x.downs)), '{}') from (
        select v.kind, v.ref, count(*) filter (where v.up) ups, count(*) filter (where not v.up) downs from private.song_votes v where v.campaign_id = c.id group by v.kind, v.ref) x)) else '{}' end
  from private.campaigns c cross join lateral (select private.me() me, private.sees_lists(c.id, private.me()) may) m where c.id = p_campaign and private.in_campaign(c.id, m.me)
$$;

create function public.get_my_music() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lists', (select coalesce(jsonb_agg(private.list_for(l, m.me) order by l.place), '[]') from private.playlists l where l.owner = m.me)) from (select private.me() me) m
$$;

-- ---------- uploaded songs ----------
-- A player's own are in <player>/, which only they can reach.

create or replace function private.may_hear_music(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(private.music_folder(p_name) = auth.uid() or private.in_campaign(private.music_folder(p_name), auth.uid()), false) $$;
create or replace function private.may_remove_music(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(private.music_folder(p_name) = auth.uid() or private.may(private.music_folder(p_name), auth.uid(), 'music_edit'), false) $$;
-- 50 MB for each player's own, 100 MB in each campaign, and 400 MB in all.
create or replace function private.may_add_music(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.may_remove_music(p_name) and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 419430400
    and coalesce(sum((o.metadata ->> 'size')::bigint) filter (where o.name like split_part(p_name, '/', 1) || '/%'), 0) < case when private.music_folder(p_name) = auth.uid() then 52428800 else 104857600 end
  from storage.objects o where o.bucket_id = 'music'
$$;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if exists (select 1 from storage.objects o where o.bucket_id in ('pictures', 'music') and (storage.foldername(o.name))[1] = v_me::text) then
    raise exception 'pictures_left';
  end if;
  delete from auth.users u where u.id = v_me;
end $$;

-- ---------- who may call what ----------

revoke all on private.playlist_pins, private.song_votes, private.playlist_place from public, anon, authenticated;
revoke all on function private.sees_lists(uuid, uuid), private.made_list(private.playlists, uuid), private.sees_list(private.playlists, uuid), private.check_tags(jsonb), private.list_for(private.playlists, uuid), private.in_order(private.playlists), private.after_song(jsonb, text) from public, anon, authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array['public.save_playlist(uuid, uuid, bigint, text, jsonb, double precision, jsonb, boolean, text)', 'public.order_playlists(uuid, jsonb)', 'public.pin_playlist(uuid, boolean)',
    'public.vote_song(uuid, bigint, boolean)', 'public.get_my_music()']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
