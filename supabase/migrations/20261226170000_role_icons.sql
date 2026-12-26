-- An icon for each role: one of the app's own by name, {"icon"}, or a picture the DM added, {"img", "file"}.

alter table private.campaign_roles add column icon jsonb;

-- Null takes it away. Everyone has none, as it isn't shown on anybody.
create function public.set_role_icon(p_campaign uuid, p_id uuid, p_icon jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_icon jsonb := nullif(p_icon, 'null');
begin
  perform private.need_dm(p_campaign); perform private.hold_party(p_campaign);
  if v_icon is not null and not coalesce(jsonb_typeof(v_icon) = 'object' and octet_length(v_icon::text) <= 400 and (
    (v_icon = jsonb_build_object('icon', v_icon ->> 'icon') and v_icon ->> 'icon' ~ '^[A-Za-z0-9]{1,40}$')
    or (v_icon = jsonb_build_object('img', v_icon ->> 'img', 'file', v_icon ->> 'file') and v_icon ->> 'img' ~ '^[\w-]{4,60}$'
      and starts_with(v_icon ->> 'file', auth.uid() || '/' || p_campaign || '/' || (v_icon ->> 'img')))), false) then raise exception 'bad_data'; end if;
  update private.campaign_roles r set icon = v_icon where r.id = p_id and r.campaign_id = p_campaign and not r.everyone;
  if not found then raise exception 'not_found'; end if;
end $$;

-- As before, and everyone in the campaign sees the roles' pictures.
create or replace function private.may_see_picture(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := auth.uid(); v_dir text[] := storage.foldername(p_name); v_file text; v_c private.characters; v_m private.campaign_members; v_seen text;
begin
  if v_me is null or array_length(v_dir, 1) is distinct from 2 or v_dir[2] = 'account' then return false; end if;
  if exists (select 1 from private.campaigns c where c.id::text = v_dir[2]) then
    return private.in_campaign(v_dir[2]::uuid, v_me) and (exists (select 1 from private.campaign_bases b where b.campaign_id::text = v_dir[2] and position(p_name in b.data::text) > 0)
      or exists (select 1 from private.campaign_roles r where r.campaign_id::text = v_dir[2] and r.icon ->> 'file' = p_name));
  end if;
  select c.* into v_c from private.characters c where c.id::text = v_dir[2] and c.owner::text = v_dir[1];
  if not found then return false; end if;
  select m.* into v_m from private.campaign_members m where m.character_id = v_c.id;
  if not found or not private.in_campaign(v_m.campaign_id, v_me) then return false; end if;
  v_file := substr(p_name, length(v_dir[1]) + length(v_dir[2]) + 3);
  v_seen := private.redact(v_c.data, v_m.visibility, case when private.is_dm(v_m.campaign_id, v_me) then 'dm' else 'all' end)::text;
  return exists (select 1 from jsonb_each_text(v_c.pictures) p where p.value = v_file and length(p.key) >= 4 and position(p.key in v_seen) > 0);
end $$;

-- As before, with the roles' icons.
create or replace function public.get_party_stash(p_campaign uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', c.stash, 'dm_only', '[]'::jsonb,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'items', i.items, 'carrier', i.carrier, 'base', i.base, 'by', i.added_by) order by i.created_at), '[]') from private.party_items i where i.campaign_id = c.id),
    'purses', (select coalesce(jsonb_agg(jsonb_build_object('coins', p.coins, 'carrier', p.carrier, 'base', p.base) order by p.id), '[]') from private.party_purses p where p.campaign_id = c.id),
    'bases', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'reachable', b.reachable, 'data', b.data) order by b.created_at), '[]') from private.campaign_bases b where b.campaign_id = c.id),
    'loot', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'items', l.items, 'coins', l.coins, 'shown', l.shown) order by l.created_at), '[]') from private.loot_lists l
      where l.campaign_id = c.id and (l.shown or c.dm = private.me())),
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'perms', r.perms, 'everyone', r.everyone, 'icon', r.icon,
        'holders', (select coalesce(jsonb_agg(h.character_id), '[]') from private.campaign_role_holders h where h.role_id = r.id)) order by r.everyone desc, r.created_at), '[]') from private.campaign_roles r where r.campaign_id = c.id))
    || case when c.dm = private.me() then jsonb_build_object('unidentified', (select coalesce(jsonb_object_agg(u.id, jsonb_build_object('item', u.item, 'name', u.name)), '{}') from private.unidentified_items u where u.campaign_id = c.id)) else '{}' end
  from private.campaigns c where c.id = p_campaign and private.in_campaign(c.id, private.me())
$$;

revoke all on function public.set_role_icon(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_role_icon(uuid, uuid, jsonb) to authenticated;
