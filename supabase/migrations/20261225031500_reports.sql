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
  seen boolean not null default false,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index reports_user on private.reports (user_id, created_at desc);
-- Kept here rather than in storage, so whoever looks after the database can open them with SQL alone.
create table private.report_pictures (
  id bigint generated always as identity primary key,
  report_id uuid not null references private.reports (id) on delete cascade,
  data text not null                             -- a data: address, as the app shows it
);
create index report_pictures_report on private.report_pictures (report_id);
alter table private.site_owners enable row level security;
alter table private.reports enable row level security;
alter table private.report_pictures enable row level security;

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
-- Up to 4 pictures of about 1 MB each in a report, and about 8 MB from each player until the owner deletes some.

create function public.send_report(p_id uuid, p_kind text, p_text text, p_info jsonb, p_pictures jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_pics text[]; v_used bigint;
begin
  if p_id is null or coalesce(p_kind, '') not in ('bug', 'idea') or coalesce(trim(p_text), '') = '' or length(p_text) > 5000
    or jsonb_typeof(p_info) is distinct from 'object' or octet_length(p_info::text) > 10000
    or jsonb_typeof(p_pictures) is distinct from 'array' then raise exception 'bad_data'; end if;
  select coalesce(array_agg(x), '{}') into v_pics from jsonb_array_elements_text(p_pictures) x;
  if cardinality(v_pics) > 4 or exists (select 1 from unnest(v_pics) x where x is null or length(x) > 1500000 or x !~ '^data:image/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$') then
    raise exception 'bad_data';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_me::text, 0));
  if exists (select 1 from private.reports r where r.id = p_id and r.user_id = v_me) then return; end if;
  if (select count(*) from private.reports r where r.user_id = v_me and r.created_at > now() - interval '1 day') >= 30
    or (select count(*) from private.reports r where r.user_id = v_me) >= 300 then raise exception 'too_many_reports'; end if;
  if cardinality(v_pics) > 0 then
    select coalesce(sum(length(x.data)), 0) into v_used from private.report_pictures x join private.reports r on r.id = x.report_id where r.user_id = v_me;
    if v_used + (select sum(length(x)) from unnest(v_pics) x) > 11000000 then raise exception 'pictures_full'; end if;
  end if;
  insert into private.reports (id, user_id, kind, text, info) values (p_id, v_me, p_kind, trim(p_text), p_info);
  insert into private.report_pictures (report_id, data) select p_id, x from unnest(v_pics) with ordinality u(x, n) order by n;
end $$;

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
    'pictures', (select coalesce(jsonb_agg(x.id order by x.id), '[]') from private.report_pictures x where x.report_id = r.id), 'seen', r.seen, 'done', r.done, 'created_at', r.created_at) order by r.created_at desc), '[]')
    from private.reports r join private.profiles p on p.user_id = r.user_id);
end $$;
create function public.report_picture(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.need_owner();
  return (select x.data from private.report_pictures x where x.id = p_id);
end $$;
create function public.mark_report(p_id uuid, p_seen boolean default null, p_done boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_owner();
  update private.reports r set seen = coalesce(p_seen, r.seen), done = coalesce(p_done, r.done) where r.id = p_id;
end $$;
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

revoke all on private.site_owners, private.reports, private.report_pictures from public, anon, authenticated;
revoke all on function private.is_site_owner(), private.need_owner(), private.set_site_owner(text, boolean) from public, anon, authenticated;
revoke all on function public.send_report(uuid, text, text, jsonb, jsonb), public.new_reports(), public.list_reports(), public.report_picture(bigint),
  public.mark_report(uuid, boolean, boolean), public.delete_report(uuid) from public, anon;
grant execute on function public.send_report(uuid, text, text, jsonb, jsonb), public.new_reports(), public.list_reports(), public.report_picture(bigint),
  public.mark_report(uuid, boolean, boolean), public.delete_report(uuid) to authenticated;
