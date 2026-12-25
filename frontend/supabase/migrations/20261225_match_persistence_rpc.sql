-- Persist one authenticated user's computed recommendations without granting
-- table-wide writes. No other user's match rows can be touched.
begin;

create or replace function public.replace_own_matches(payload jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  item jsonb;
  inserted integer := 0;
  opp_url text;
  opp_row public.opportunities_cache%rowtype;
begin
  if uid is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if jsonb_typeof(payload) <> 'array' or jsonb_array_length(payload) > 60 then
    raise exception 'match payload must be an array of at most 60 items' using errcode = '22023';
  end if;

  delete from public.user_opportunity_matches where user_id = uid;
  for item in select value from jsonb_array_elements(payload) loop
    if jsonb_typeof(item) <> 'object' then raise exception 'invalid match item' using errcode = '22023'; end if;
    opp_url := item->>'opportunity_url';
    if opp_url is null or char_length(opp_url) > 2048 then raise exception 'invalid opportunity URL' using errcode = '22023'; end if;
    select * into opp_row from public.opportunities_cache
      where application_url = opp_url and record_kind = 'opportunity'
        and is_active = true and verification_status <> 'rejected';
    if not found then raise exception 'opportunity is not active: %', opp_url using errcode = '22023'; end if;
    if jsonb_typeof(item->'matched_skills') <> 'array' or jsonb_typeof(item->'skill_gap') <> 'array'
       or jsonb_typeof(item->'breakdown') <> 'object' or jsonb_typeof(item->'requirement_summary') <> 'object' then
      raise exception 'invalid match arrays or summaries' using errcode = '22023';
    end if;
    insert into public.user_opportunity_matches(
      user_id, opportunity_url, score, matched_skills, skill_gap,
      breakdown, explanation, requirement_summary, engine_version, computed_at
    ) values (
      uid, opp_url,
      greatest(0, least(100, (item->>'score')::int)),
      item->'matched_skills', item->'skill_gap', item->'breakdown',
      left(coalesce(item->>'explanation', ''), 2000),
      item->'requirement_summary', 'requirements-v2', now()
    );
    inserted := inserted + 1;
  end loop;
  update public.user_profiles set last_matched_at = now() where id = uid;
  return inserted;
end $$;

revoke all on function public.replace_own_matches(jsonb) from public, anon;
grant execute on function public.replace_own_matches(jsonb) to authenticated, service_role;

commit;
