-- Online saves: accounts, characters, older versions, account settings and pictures.
-- The app only ever calls the functions in `public`; every table lives in `private`, which the API can't reach.
-- Each function works on the signed-in player's own rows (auth.uid()) and nothing else.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------

create table private.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null,                       -- as typed; unique ignoring capitals
  created_at timestamptz not null default now()
);
create unique index profiles_username on private.profiles (lower(username));

create table private.characters (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  data jsonb not null,
  history jsonb not null default '{}',
  pictures jsonb not null default '{}',          -- picture id -> file name in storage
  format int not null,                           -- save format, so an older app can't overwrite a newer save
  version bigint not null default 1,             -- goes up on every save; a save must name the version it started from
  updated_at timestamptz not null default now()
);
create index characters_owner on private.characters (owner);

create table private.character_versions (
  id bigint generated always as identity primary key,
  character_id uuid not null references private.characters (id) on delete cascade,
  data jsonb not null,
  pictures jsonb not null default '{}',
  format int not null,
  reason text not null,                          -- earlier | conflict | restore
  saved_at timestamptz not null default now()
);
create index character_versions_character on private.character_versions (character_id, id desc);

create table private.accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,                           -- standard settings and homebrew files
  pictures jsonb not null default '{}',
  format int not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- The code a new player needs. No row = nobody can sign up.
create table private.signup_code (
  only_one boolean primary key default true check (only_one),
  code text not null check (length(code) >= 8)
);

alter table private.profiles enable row level security;
alter table private.characters enable row level security;
alter table private.character_versions enable row level security;
alter table private.accounts enable row level security;
alter table private.signup_code enable row level security;

-- ---------- sign-up ----------

-- Auth calls this before creating any account (Authentication > Hooks > Before User Created).
create function private.before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(event -> 'user' ->> 'email', ''));
  v_name text := coalesce(event -> 'user' -> 'user_metadata' ->> 'username', '');
  v_code text := coalesce(event -> 'user' -> 'user_metadata' ->> 'code', '');
begin
  if v_name !~ '^[A-Za-z0-9_-]{3,20}$' or v_email <> lower(v_name) || '@players.invalid' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'bad_username'));
  end if;
  if not exists (select 1 from private.signup_code s where s.code = v_code) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'bad_code'));
  end if;
  return '{}'::jsonb;
end $$;
revoke all on function private.before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;

create function private.make_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.profiles (user_id, username)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)));
  return new;
end $$;
revoke all on function private.make_profile() from public, anon, authenticated;
create trigger make_profile after insert on auth.users for each row execute function private.make_profile();

-- ---------- helpers ----------

create function private.me() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  return v;
end $$;

create function private.check_size(p_data jsonb, p_history jsonb, p_pictures jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'bad_data'; end if;
  if octet_length(p_data::text) > 2000000 or octet_length(coalesce(p_history, '{}')::text) > 500000
     or octet_length(coalesce(p_pictures, '{}')::text) > 100000 then
    raise exception 'too_big';
  end if;
end $$;

-- Keep the 10 newest older versions.
create function private.add_version(p_character uuid, p_data jsonb, p_pictures jsonb, p_format int, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into private.character_versions (character_id, data, pictures, format, reason)
  values (p_character, p_data, coalesce(p_pictures, '{}'), p_format, p_reason);
  delete from private.character_versions v where v.character_id = p_character and v.id not in (
    select k.id from private.character_versions k where k.character_id = p_character order by k.id desc limit 10);
$$;

create function private.character_json(c private.characters) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'data', c.data, 'history', c.history, 'pictures', c.pictures,
    'format', c.format, 'version', c.version, 'updated_at', c.updated_at)
$$;

-- ---------- characters ----------

-- What's online and how new it is, without the contents: the app checks this often and fetches only what changed.
create function public.sync_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'characters', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'format', c.format, 'version', c.version) order by c.id), '[]')
      from private.characters c where c.owner = private.me()),
    'account', (select a.version from private.accounts a where a.user_id = private.me()))
$$;

create function public.get_character(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.character_json(c) from private.characters c where c.id = p_id and c.owner = private.me()
$$;

-- p_id is made by the app, so sending the same new character twice (a lost reply) doesn't make two.
create function public.create_character(p_id uuid, p_data jsonb, p_history jsonb, p_pictures jsonb, p_format int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_row private.characters;
begin
  perform private.check_size(p_data, p_history, p_pictures);
  perform pg_advisory_xact_lock(hashtextextended(v_me::text, 0));
  select * into v_row from private.characters c where c.id = p_id;
  if found then
    if v_row.owner <> v_me then raise exception 'not_found'; end if;
    return jsonb_build_object('conflict', true, 'current', private.character_json(v_row));
  end if;
  if (select count(*) from private.characters c where c.owner = v_me) >= 30 then raise exception 'too_many_characters'; end if;
  insert into private.characters (id, owner, data, history, pictures, format)
  values (p_id, v_me, p_data, coalesce(p_history, '{}'), coalesce(p_pictures, '{}'), p_format);
  return jsonb_build_object('version', 1);
end $$;

-- Saves only if nobody saved since p_base; otherwise hands back what's there now, for the app to merge.
create function public.save_character(p_id uuid, p_base bigint, p_data jsonb, p_history jsonb, p_pictures jsonb, p_format int, p_keep boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_row private.characters;
begin
  perform private.check_size(p_data, p_history, p_pictures);
  select * into v_row from private.characters c where c.id = p_id and c.owner = v_me for update;
  if not found then return jsonb_build_object('missing', true); end if;
  if v_row.format > p_format then return jsonb_build_object('newer_format', true); end if;
  if v_row.version <> p_base then
    return jsonb_build_object('conflict', true, 'current', private.character_json(v_row));
  end if;
  -- an older version at most once an hour, so ten of them cover a few sessions rather than a few seconds
  if v_row.data <> p_data and (p_keep or not exists (
      select 1 from private.character_versions v
      where v.character_id = p_id and v.reason <> 'conflict' and v.saved_at > now() - interval '1 hour')) then
    perform private.add_version(p_id, v_row.data, v_row.pictures, v_row.format, case when p_keep then 'restore' else 'earlier' end);
  end if;
  update private.characters c set data = p_data, history = coalesce(p_history, '{}'), pictures = coalesce(p_pictures, '{}'),
    format = p_format, version = c.version + 1, updated_at = now()
  where c.id = p_id returning c.* into v_row;
  return jsonb_build_object('version', v_row.version);
end $$;

create function public.delete_character(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.characters c where c.id = p_id and c.owner = private.me()
$$;

-- ---------- older versions ----------

create function public.list_versions(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'reason', v.reason, 'saved_at', v.saved_at,
    'name', v.data ->> 'name', 'level', v.data -> 'level', 'format', v.format, 'pictures', v.pictures) order by v.id desc), '[]')
  from private.character_versions v join private.characters c on c.id = v.character_id
  where c.id = p_id and c.owner = private.me()
$$;

create function public.get_version(p_id uuid, p_version_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('data', v.data, 'pictures', v.pictures, 'format', v.format)
  from private.character_versions v join private.characters c on c.id = v.character_id
  where c.id = p_id and v.id = p_version_id and c.owner = private.me()
$$;

-- The side not chosen when two computers changed the same thing.
create function public.keep_version(p_id uuid, p_data jsonb, p_pictures jsonb, p_format int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_size(p_data, null, p_pictures);
  if not exists (select 1 from private.characters c where c.id = p_id and c.owner = private.me()) then raise exception 'not_found'; end if;
  perform private.add_version(p_id, p_data, p_pictures, p_format, 'conflict');
end $$;

-- ---------- account ----------

create function public.get_account() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('username', p.username, 'data', a.data, 'pictures', a.pictures, 'format', a.format, 'version', a.version)
  from private.profiles p left join private.accounts a on a.user_id = p.user_id where p.user_id = private.me()
$$;

create function public.save_account(p_base bigint, p_data jsonb, p_pictures jsonb, p_format int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_row private.accounts;
begin
  perform private.check_size(p_data, null, p_pictures);
  perform pg_advisory_xact_lock(hashtextextended(v_me::text, 0));
  select * into v_row from private.accounts a where a.user_id = v_me;
  if not found then
    insert into private.accounts (user_id, data, pictures, format) values (v_me, p_data, coalesce(p_pictures, '{}'), p_format);
    return jsonb_build_object('version', 1);
  end if;
  if v_row.format > p_format then return jsonb_build_object('newer_format', true); end if;
  if v_row.version <> p_base then
    return jsonb_build_object('conflict', true, 'current',
      jsonb_build_object('data', v_row.data, 'pictures', v_row.pictures, 'format', v_row.format, 'version', v_row.version));
  end if;
  update private.accounts a set data = p_data, pictures = coalesce(p_pictures, '{}'), format = p_format,
    version = a.version + 1, updated_at = now() where a.user_id = v_me returning a.* into v_row;
  return jsonb_build_object('version', v_row.version);
end $$;

-- The app deletes the player's picture files first (storage only allows that through its own API).
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me();
begin
  if exists (select 1 from storage.objects o where o.bucket_id = 'pictures' and (storage.foldername(o.name))[1] = v_me::text) then
    raise exception 'pictures_left';
  end if;
  delete from auth.users u where u.id = v_me;
end $$;

-- ---------- pictures ----------
-- Files are <player>/<character id or "account">/<file name>. File names are never reused: a changed picture gets a new one.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pictures', 'pictures', false, 5242880, array['image/*']);

-- True if this file may be added: in the player's own folder, for a character of theirs, with room left.
-- Sizes are the real ones storage recorded, so the total can go over by part of one file at most.
create function private.may_add_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_used bigint; v_count int; v_max bigint; v_max_count int;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 or v_dir[1] <> v_me::text then return false; end if;
  if v_dir[2] = 'account' then
    v_max := 5242880; v_max_count := 3;
  elsif exists (select 1 from private.characters c where c.id::text = v_dir[2] and c.owner = v_me) then
    v_max := 20971520; v_max_count := 500;
  else
    return false;
  end if;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0), count(*) into v_used, v_count
  from storage.objects o
  where o.bucket_id = 'pictures' and o.name like v_dir[1] || '/' || v_dir[2] || '/%';
  return v_used < v_max and v_count < v_max_count;
end $$;

create policy "own pictures: see" on storage.objects for select to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own pictures: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'pictures' and private.may_add_picture(name));
create policy "own pictures: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------- for the project owner, in the SQL editor ----------

-- select private.reset_player_password('username');  → a new password to pass on; signs the player out everywhere
create function private.reset_player_password(p_username text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid; v_new text := '';
  v_letters text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_bytes bytea := extensions.gen_random_bytes(64); i int := 0;
begin
  select p.user_id into v_user from private.profiles p where lower(p.username) = lower(p_username);
  if v_user is null then raise exception 'No player called %', p_username; end if;
  while length(v_new) < 16 loop
    -- skip the last few byte values so every letter is equally likely
    if get_byte(v_bytes, i) < 248 then v_new := v_new || substr(v_letters, get_byte(v_bytes, i) % 31 + 1, 1); end if;
    i := i + 1;
  end loop;
  v_new := substr(v_new, 1, 4) || '-' || substr(v_new, 5, 4) || '-' || substr(v_new, 9, 4) || '-' || substr(v_new, 13, 4);
  update auth.users u set encrypted_password = extensions.crypt(v_new, extensions.gen_salt('bf', 10)), updated_at = now() where u.id = v_user;
  delete from auth.sessions s where s.user_id = v_user;
  return v_new;
end $$;

-- select private.set_signup_code('some-long-code');   → only people with this code can sign up
-- select private.set_signup_code(null);               → nobody can
create function private.set_signup_code(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.signup_code where only_one;
  if p_code is null then return 'Sign-ups are closed.'; end if;
  insert into private.signup_code (code) values (p_code);
  return 'Players can sign up with: ' || p_code;
end $$;

-- ---------- who may call what ----------

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
-- storage checks the picture policy as the player, so they need to reach that one function
grant usage on schema private to authenticated;
grant execute on function private.may_add_picture(text) to authenticated;

revoke all on function public.sync_state(), public.get_character(uuid), public.create_character(uuid, jsonb, jsonb, jsonb, int),
  public.save_character(uuid, bigint, jsonb, jsonb, jsonb, int, boolean), public.delete_character(uuid), public.list_versions(uuid),
  public.get_version(uuid, bigint), public.keep_version(uuid, jsonb, jsonb, int), public.get_account(),
  public.save_account(bigint, jsonb, jsonb, int), public.delete_my_account() from public, anon;
grant execute on function public.sync_state(), public.get_character(uuid), public.create_character(uuid, jsonb, jsonb, jsonb, int),
  public.save_character(uuid, bigint, jsonb, jsonb, jsonb, int, boolean), public.delete_character(uuid), public.list_versions(uuid),
  public.get_version(uuid, bigint), public.keep_version(uuid, jsonb, jsonb, int), public.get_account(),
  public.save_account(bigint, jsonb, jsonb, int), public.delete_my_account() to authenticated;
