-- Homebrew options (fighting styles, maneuvers and other lists) can be sent in to a campaign. As before, with the new kind.
create or replace function public.submit_homebrew(p_campaign uuid, p_key text, p_kind text, p_name text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.me(); v_dm boolean := private.is_dm(p_campaign, v_me); v_id uuid;
begin
  if not private.in_campaign(p_campaign, v_me) then raise exception 'not_found'; end if;
  perform private.need(p_campaign, v_me, 'homebrew');
  if octet_length(p_text) > 100000 or length(p_key) > 200 or length(p_name) not between 1 and 120
    or p_kind not in ('class', 'subclass', 'species', 'background', 'feat', 'option', 'item', 'spell', 'creature', 'rules', 'glossary') then raise exception 'bad_data'; end if;
  if (select count(*) from private.campaign_homebrew h where h.campaign_id = p_campaign) >= 300 then raise exception 'too_much_homebrew'; end if;
  insert into private.campaign_homebrew as h (campaign_id, author, author_name, key, kind, name, text)
  values (p_campaign, v_me, private.name_of(v_me), p_key, p_kind, p_name, p_text)
  on conflict (campaign_id, author, key) do update set text = excluded.text, name = excluded.name, status = 'waiting', note = '', updated_at = now()
  returning h.id into v_id;
  if v_dm then perform public.decide_homebrew(v_id, true, '');
  else perform private.log_event(p_campaign, null, 'homebrew', 'Sent in homebrew: ' || p_name, true); end if;
end $$;
