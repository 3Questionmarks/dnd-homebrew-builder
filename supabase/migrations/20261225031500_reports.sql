-- Bug reports and suggestions from players, which only the site's owner can read.

create table private.site_owners (
  user_id uuid primary key references auth.users (id) on delete cascade
);
create table private.reports (
  id uuid primary key,                           -- made by the app, so sending again after a lost reply doesn't make two
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bug', 'idea')),
  text text not null,
  info jsonb not null default '{}',              -- the page, browser, window size and recent errors
  pictures text[] not null default '{}',         -- full names in storage: <player>/reports/<report>-<picture>
  seen boolean not null default false,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index reports_user on private.reports (user_id, created_at desc);
alter table private.site_owners enable row level security;
alter table private.reports enable row level security;

create function private.is_site_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.site_owners o where o.user_id = auth.uid())
$$;
create function private.need_owner() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_site_owner() then raise exception 'not_owner'; end if;
end $$;

-- ---------- sending ----------

create function public.send_report(p_id uuid, p_kind text, p_text text, p_info jsonb, p_pictures jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_pics text[];
begin
  if p_id is null or coalesce(p_kind, '') not in ('bug', 'idea') or coalesce(trim(p_text), '') = '' or length(p_text) > 5000
    or jsonb_typeof(p_info) is distinct from 'object' or octet_length(p_info::text) > 10000
    or jsonb_typeof(p_pictures) is distinct from 'array' then raise exception 'bad_data'; end if;
  select coalesce(array_agg(x), '{}') into v_pics from jsonb_array_elements_text(p_pictures) x;
  if cardinality(v_pics) > 4 or exists (select 1 from unnest(v_pics) x where x is null or x !~ ('^' || v_me || '/reports/' || p_id || '-[a-z0-9]{1,40}$')) then
    raise exception 'bad_data';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_me::text, 0));
  if exists (select 1 from private.reports r where r.id = p_id and r.user_id = v_me) then return; end if;
  if (select count(*) from private.reports r where r.user_id = v_me and r.created_at > now() - interval '1 day') >= 30
    or (select count(*) from private.reports r where r.user_id = v_me) >= 300 then raise exception 'too_many_reports'; end if;
  insert into private.reports (id, user_id, kind, text, info, pictures) values (p_id, v_me, p_kind, trim(p_text), p_info, v_pics);
end $$;

-- 10 MB and 60 pictures from each player, until the owner deletes some.
create function private.may_add_report_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_used bigint; v_count int;
begin
  if v_me is null or v_dir is distinct from array[v_me::text, 'reports'] then return false; end if;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0), count(*) into v_used, v_count
  from storage.objects o where o.bucket_id = 'pictures' and o.name like v_me || '/reports/%';
  return v_used < 10485760 and v_count < 60;
end $$;
create policy "report pictures: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'pictures' and private.may_add_report_picture(name));
create policy "report pictures: owner sees" on storage.objects for select to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[2] = 'reports' and (select private.is_site_owner()));
create policy "report pictures: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[2] = 'reports' and (select private.is_site_owner()));

-- ---------- reading ----------

-- How many the owner hasn't seen. Null for everyone else, which is how the app knows who to show the page to.
create function public.new_reports() returns int
language sql stable security definer set search_path = '' as $$
  select case when private.is_site_owner() then (select count(*)::int from private.reports r where not r.seen) end
$$;
create function public.list_reports() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_owner();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'from', p.username, 'kind', r.kind, 'text', r.text, 'info', r.info,
    'pictures', to_jsonb(r.pictures), 'seen', r.seen, 'done', r.done, 'created_at', r.created_at) order by r.created_at desc), '[]')
    from private.reports r join private.profiles p on p.user_id = r.user_id);
end $$;
create function public.mark_report(p_id uuid, p_seen boolean default null, p_done boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_owner();
  update private.reports r set seen = coalesce(p_seen, r.seen), done = coalesce(p_done, r.done) where r.id = p_id;
end $$;
-- The app deletes its pictures first (storage only allows that through its own API).
create function public.delete_report(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_owner();
  delete from private.reports r where r.id = p_id;
end $$;

-- ---------- for the project owner, in the SQL editor ----------

-- select private.set_site_owner('username');         → this player can read the reports
-- select private.set_site_owner('username', false);  → and now they can't
create function private.set_site_owner(p_username text, p_on boolean default true) returns text
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_name text;
begin
  select p.user_id, p.username into v_user, v_name from private.profiles p where lower(p.username) = lower(p_username);
  if v_user is null then raise exception 'No player called %', p_username; end if;
  if p_on then insert into private.site_owners (user_id) values (v_user) on conflict do nothing;
  else delete from private.site_owners o where o.user_id = v_user; end if;
  return v_name || case when p_on then ' can read reports.' else ' can''t read reports any more.' end;
end $$;

revoke all on private.site_owners, private.reports from public, anon, authenticated;
revoke all on function private.is_site_owner(), private.need_owner(), private.may_add_report_picture(text), private.set_site_owner(text, boolean) from public, anon, authenticated;
-- storage checks its policies as the player, so they need to reach these two
grant execute on function private.is_site_owner(), private.may_add_report_picture(text) to authenticated;
revoke all on function public.send_report(uuid, text, text, jsonb, jsonb), public.new_reports(), public.list_reports(),
  public.mark_report(uuid, boolean, boolean), public.delete_report(uuid) from public, anon;
grant execute on function public.send_report(uuid, text, text, jsonb, jsonb), public.new_reports(), public.list_reports(),
  public.mark_report(uuid, boolean, boolean), public.delete_report(uuid) to authenticated;
