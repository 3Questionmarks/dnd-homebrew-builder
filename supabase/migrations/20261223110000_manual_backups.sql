-- Backups a player makes themselves: up to 10 per character, apart from the 10 automatic ones.
-- They're kept until the player deletes them, and don't hold up or push out the automatic ones.

-- Keep the 10 newest automatic ones.
create or replace function private.add_version(p_character uuid, p_data jsonb, p_pictures jsonb, p_format int, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into private.character_versions (character_id, data, pictures, format, reason)
  values (p_character, p_data, coalesce(p_pictures, '{}'), p_format, p_reason);
  delete from private.character_versions v where v.character_id = p_character and v.reason <> 'manual' and v.id not in (
    select k.id from private.character_versions k where k.character_id = p_character and k.reason <> 'manual' order by k.id desc limit 10);
$$;

-- As before, except that a manual backup doesn't count as the hour's automatic one.
create or replace function public.save_character(p_id uuid, p_base bigint, p_data jsonb, p_history jsonb, p_pictures jsonb, p_format int, p_keep boolean default false) returns jsonb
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
  -- an automatic backup at most once an hour (whatever the player backs up themselves), so ten of them cover a few sessions rather than a few seconds
  if v_row.data <> p_data and (p_keep or not exists (
      select 1 from private.character_versions v
      where v.character_id = p_id and v.reason not in ('conflict', 'manual') and v.saved_at > now() - interval '1 hour')) then
    perform private.add_version(p_id, v_row.data, v_row.pictures, v_row.format, case when p_keep then 'restore' else 'earlier' end);
  end if;
  update private.characters c set data = p_data, history = coalesce(p_history, '{}'), pictures = coalesce(p_pictures, '{}'),
    format = p_format, version = c.version + 1, updated_at = now()
  where c.id = p_id returning c.* into v_row;
  return jsonb_build_object('version', v_row.version);
end $$;

-- Backs up the character as it's saved online now. At the limit nothing is replaced: the player picks what to delete.
create function public.make_backup(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row private.characters;
begin
  -- the lock makes two backups at once count one after the other
  select * into v_row from private.characters c where c.id = p_id and c.owner = private.me() for update;
  if not found then raise exception 'not_found'; end if;
  if (select count(*) from private.character_versions v where v.character_id = p_id and v.reason = 'manual') >= 10 then
    return jsonb_build_object('full', true);
  end if;
  perform private.add_version(p_id, v_row.data, v_row.pictures, v_row.format, 'manual');
  return jsonb_build_object('full', false);
end $$;

-- Only the player's own backups can be deleted. The automatic ones make room by themselves.
create function public.delete_backup(p_id uuid, p_version_id bigint) returns void
language sql security definer set search_path = '' as $$
  delete from private.character_versions v using private.characters c
  where v.id = p_version_id and v.character_id = p_id and v.reason = 'manual' and c.id = p_id and c.owner = private.me()
$$;

revoke all on function public.make_backup(uuid), public.delete_backup(uuid, bigint) from public, anon;
grant execute on function public.make_backup(uuid), public.delete_backup(uuid, bigint) to authenticated;
