-- Pathify security and complete workflow migration.
-- Safe to run repeatedly. No existing user or application row is deleted.

begin;

create extension if not exists pgcrypto;

-- --------------------------------------------------------------------------
-- 1. Profiles: protect database-owned fields at the privilege and trigger layers
-- --------------------------------------------------------------------------

alter table public.user_profiles
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.user_profiles
  drop constraint if exists user_profiles_metadata_object_check;
alter table public.user_profiles
  add constraint user_profiles_metadata_object_check
  check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 65536) not valid;

alter table public.user_profiles
  drop constraint if exists user_profiles_public_individual_check;
alter table public.user_profiles
  add constraint user_profiles_public_individual_check
  check (account_type = 'individual' or (is_passport_public = false and passport_id is null)) not valid;

revoke all on table public.user_profiles from anon;
revoke insert, update, delete on table public.user_profiles from authenticated;
grant select on table public.user_profiles to authenticated;
grant update (
  name, role, country, skills, goals, metadata, onboarding_completed,
  org_name, org_website, org_focus, org_skills, org_geo,
  is_passport_public, alert_opt_in, alert_threshold
) on table public.user_profiles to authenticated;

-- Existing user data is preserved. Only future writes are checked; operators may
-- VALIDATE these constraints after repairing any legacy rows reported by the
-- audit queries at the end of this file.
create or replace function public.enforce_profile_rules()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then
      raise exception 'profile identity cannot be changed' using errcode = '42501';
    end if;
    if new.account_type is distinct from old.account_type
       or new.is_admin is distinct from old.is_admin
       or (new.jurisdiction is distinct from old.jurisdiction
           and coalesce(current_setting('pathify.allow_passport_change', true), '') <> 'on')
       or (new.passport_share_slug is distinct from old.passport_share_slug
           and coalesce(current_setting('pathify.allow_share_slug_change', true), '') <> 'on')
       or (new.passport_issued_at is distinct from old.passport_issued_at
           and coalesce(current_setting('pathify.allow_passport_change', true), '') <> 'on')
       or new.unsubscribe_token is distinct from old.unsubscribe_token then
      raise exception 'protected profile fields can only be changed by Pathify server operations' using errcode = '42501';
    end if;
    if new.passport_id is distinct from old.passport_id
       and coalesce(current_setting('pathify.allow_passport_change', true), '') <> 'on' then
      raise exception 'passport identifiers are database-owned' using errcode = '42501';
    end if;
  end if;

  if new.is_passport_public and new.account_type <> 'individual' then
    raise exception 'only individual accounts can publish a Talent Passport' using errcode = '42501';
  end if;

  if new.onboarding_completed then
    if new.account_type = 'individual' then
      if nullif(btrim(new.name), '') is null
         or nullif(btrim(new.role), '') is null
         or nullif(btrim(new.country), '') is null
         or cardinality(new.skills) = 0
         or cardinality(new.goals) = 0 then
        raise exception 'individual onboarding requires name, role, country, skills and goals' using errcode = '23514';
      end if;
    else
      if nullif(btrim(new.name), '') is null
         or nullif(btrim(coalesce(new.org_name, new.name)), '') is null
         or cardinality(new.org_focus) = 0
         or cardinality(new.org_skills) = 0
         or cardinality(new.org_geo) = 0 then
        raise exception 'organization onboarding requires identity, focus, skills and regions' using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_enforce_profile_rules on public.user_profiles;
create trigger trg_enforce_profile_rules
  before insert or update on public.user_profiles
  for each row execute function public.enforce_profile_rules();

-- Allocate without relying on catching a unique violation inside a trigger
-- (Postgres unique enforcement is deferred until after the trigger returns).
create or replace function public.generate_passport_id()
returns text language plpgsql volatile set search_path = public as $$
declare
  alphabet text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  candidate text;
  body text;
  i int;
  n bigint;
  check_char text;
  attempts int := 0;
begin
  loop
    body := '';
    for i in 1..5 loop
      body := body || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    n := 0;
    for i in 1..5 loop
      n := (n * 32 + (strpos(alphabet, substr(body, i, 1)) - 1)) % 37;
    end loop;
    check_char := case
      when n < 10 then chr(48 + n::int)::text
      when n < 36 then chr(55 + n::int)::text
      else '*'
    end;
    candidate := 'PYF-' || body || '-' || check_char;
    perform pg_advisory_xact_lock(hashtext(candidate));
    exit when not exists (select 1 from public.user_profiles where passport_id = candidate);
    attempts := attempts + 1;
    if attempts > 20 then raise exception 'could not allocate a unique passport identifier'; end if;
  end loop;
  return candidate;
end $$;

create or replace function public.reissue_own_passport()
returns table(passport_id text, passport_issued_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  candidate text;
begin
  if uid is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.user_profiles p where p.id = uid and p.account_type = 'individual'
  ) then raise exception 'only individual accounts can receive a passport' using errcode = '42501'; end if;
  perform set_config('pathify.allow_passport_change', 'on', true);
  candidate := public.generate_passport_id();
  update public.user_profiles p
     set passport_id = candidate, passport_issued_at = now()
   where p.id = uid;
  return query select p.passport_id, p.passport_issued_at from public.user_profiles p where p.id = uid;
end $$;
revoke all on function public.reissue_own_passport() from public, anon;
grant execute on function public.reissue_own_passport() to authenticated, service_role;

-- Rotating a share slug must retain publication state. The transaction-local
-- flag is available only inside this self-only definer function.
create or replace function public.generate_share_slug(uid uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  slug text;
  attempts int := 0;
begin
  if auth.uid() is null or auth.uid() is distinct from uid then
    raise exception 'forbidden: can only generate a share slug for your own passport' using errcode = '42501';
  end if;
  perform set_config('pathify.allow_share_slug_change', 'on', true);
  loop
    slug := encode(gen_random_bytes(5), 'hex');
    perform pg_advisory_xact_lock(hashtext(slug));
    begin
      update public.user_profiles set passport_share_slug = slug where id = uid;
      return slug;
    exception when unique_violation then
      attempts := attempts + 1;
      if attempts > 8 then raise exception 'could not allocate a unique share slug'; end if;
    end;
  end loop;
end $$;
revoke all on function public.generate_share_slug(uuid) from public, anon;
grant execute on function public.generate_share_slug(uuid) to authenticated, service_role;

-- Publication is a separate explicit, validated operation.
create or replace function public.set_own_passport_public(next_public boolean)
returns table(passport_share_slug text, is_passport_public boolean)
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  slug text;
begin
  if uid is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.user_profiles p
     where p.id = uid and p.account_type = 'individual' and p.onboarding_completed
       and nullif(btrim(p.name), '') is not null
  ) then raise exception 'complete individual onboarding before publishing' using errcode = '42501'; end if;
  select p.passport_share_slug into slug from public.user_profiles p where p.id = uid;
  if next_public and slug is null then slug := public.generate_share_slug(uid); end if;
  perform set_config('pathify.allow_share_slug_change', 'on', true);
  update public.user_profiles p set is_passport_public = next_public where p.id = uid;
  return query select p.passport_share_slug, p.is_passport_public from public.user_profiles p where p.id = uid;
end $$;
revoke all on function public.set_own_passport_public(boolean) from public, anon;
grant execute on function public.set_own_passport_public(boolean) to authenticated, service_role;

-- --------------------------------------------------------------------------
-- 2. Connections and outreach: immutable identities, valid transitions/consent
-- --------------------------------------------------------------------------

create or replace function public.can_request_connection(target_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.user_profiles requester
      join public.user_profiles recipient on recipient.id = target_id
     where requester.id = auth.uid()
       and requester.id <> recipient.id
       and requester.onboarding_completed and recipient.onboarding_completed
       and (requester.account_type = 'individual') <> (recipient.account_type = 'individual')
       and (requester.account_type = 'individual' or recipient.is_passport_public)
  );
$$;
revoke all on function public.can_request_connection(uuid) from public, anon;
grant execute on function public.can_request_connection(uuid) to authenticated, service_role;

drop policy if exists connections_insert_own on public.connections;
create policy connections_insert_own on public.connections
  for insert with check (
    auth.uid() = requester_id and public.can_request_connection(recipient_id)
  );

drop policy if exists connections_update_recipient on public.connections;
create policy connections_update_recipient on public.connections
  for update using (auth.uid() = recipient_id and status = 'pending')
  with check (auth.uid() = recipient_id and status in ('accepted', 'declined'));

drop policy if exists connections_delete_requester on public.connections;
create policy connections_delete_requester on public.connections
  for delete using (auth.uid() = requester_id and status = 'pending');

create or replace function public.connections_validate_write()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.requester_id is distinct from old.requester_id
       or new.recipient_id is distinct from old.recipient_id
       or new.requester_label is distinct from old.requester_label
       or new.recipient_label is distinct from old.recipient_label
       or new.requester_account_type is distinct from old.requester_account_type
       or new.recipient_passport_id is distinct from old.recipient_passport_id
       or new.message is distinct from old.message
       or new.created_at is distinct from old.created_at then
      raise exception 'connection identity and original message are immutable' using errcode = '42501';
    end if;
    if old.status <> 'pending' or new.status not in ('accepted', 'declined') then
      raise exception 'only pending connections can be accepted or declined' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_connections_validate_write on public.connections;
create trigger trg_connections_validate_write
  before update on public.connections
  for each row execute function public.connections_validate_write();

drop policy if exists outreach_insert_participant on public.outreach_messages;
create policy outreach_insert_participant on public.outreach_messages
  for insert with check (
    auth.uid() = sender_id
    and exists (
      select 1 from public.connections c
       where c.id = connection_id and c.status = 'accepted'
         and auth.uid() in (c.requester_id, c.recipient_id)
    )
  );

-- --------------------------------------------------------------------------
-- 3. Applications and saved opportunities: real dates, notes, progress, history
-- --------------------------------------------------------------------------

alter table public.saved_jobs
  add column if not exists notes text not null default '',
  add column if not exists applied_at timestamptz,
  add column if not exists deadline date,
  add column if not exists next_action text,
  add column if not exists progress smallint not null default 0,
  add column if not exists priority text not null default 'normal',
  add column if not exists completed_at timestamptz,
  add column if not exists status_changed_at timestamptz,
  add column if not exists archived_at timestamptz;

alter table public.saved_jobs
  drop constraint if exists saved_jobs_notes_length,
  drop constraint if exists saved_jobs_progress_range,
  drop constraint if exists saved_jobs_priority_check,
  drop constraint if exists saved_jobs_safe_url,
  drop constraint if exists saved_jobs_data_object;

alter table public.saved_jobs add constraint saved_jobs_notes_length
  check (char_length(notes) <= 4000) not valid;
alter table public.saved_jobs add constraint saved_jobs_progress_range
  check (progress between 0 and 100) not valid;
alter table public.saved_jobs add constraint saved_jobs_priority_check
  check (priority in ('low', 'normal', 'high')) not valid;
alter table public.saved_jobs add constraint saved_jobs_safe_url
  check (job_url ~* '^https?://') not valid;
alter table public.saved_jobs add constraint saved_jobs_data_object
  check (job_data is null or jsonb_typeof(job_data) = 'object') not valid;

-- Preserve legacy notes/deadlines by copying only valid existing values.
update public.saved_jobs
   set notes = left(coalesce(job_data->>'notes', ''), 4000)
 where notes = '' and coalesce(job_data->>'notes', '') <> '';

update public.saved_jobs
   set deadline = (job_data->>'deadline')::date
 where deadline is null
   and coalesce(job_data->>'deadline', '') ~ '^\d{4}-\d{2}-\d{2}$';

create index if not exists idx_saved_jobs_user_deadline on public.saved_jobs(user_id, deadline) where deadline is not null;
create index if not exists idx_saved_jobs_user_applied on public.saved_jobs(user_id, applied_at desc) where applied_at is not null;

create or replace function public.saved_jobs_validate_write()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.user_id is distinct from old.user_id
       or new.job_url is distinct from old.job_url or new.created_at is distinct from old.created_at then
      raise exception 'saved application identity is immutable' using errcode = '42501';
    end if;
    if new.stage is distinct from old.stage then
      new.status_changed_at := now();
      if new.stage in ('accepted', 'rejected', 'withdrawn') then new.completed_at := coalesce(new.completed_at, now()); end if;
      if new.stage not in ('accepted', 'rejected', 'withdrawn') then new.completed_at := null; end if;
    end if;
    if new.stage = 'applied' and new.applied_at is null then new.applied_at := now(); end if;
  else
    if new.stage = 'applied' then new.applied_at := coalesce(new.applied_at, now()); end if;
    if new.stage in ('accepted', 'rejected', 'withdrawn') then new.completed_at := coalesce(new.completed_at, now()); end if;
  end if;
  new.notes := left(coalesce(new.notes, ''), 4000);
  new.next_action := left(nullif(btrim(new.next_action), ''), 500);
  return new;
end $$;

drop trigger if exists trg_saved_jobs_validate_write on public.saved_jobs;
create trigger trg_saved_jobs_validate_write
  before insert or update on public.saved_jobs
  for each row execute function public.saved_jobs_validate_write();

create table if not exists public.application_events (
  id uuid primary key default gen_random_uuid(),
  saved_job_id uuid not null references public.saved_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.application_events enable row level security;
drop policy if exists application_events_select_own on public.application_events;
create policy application_events_select_own on public.application_events
  for select using (auth.uid() = user_id);
create index if not exists idx_application_events_job on public.application_events(saved_job_id, created_at desc);

create or replace function public.record_application_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.application_events(saved_job_id, user_id, from_stage, to_stage)
    values (new.id, new.user_id, null, new.stage);
  elsif new.stage is distinct from old.stage then
    insert into public.application_events(saved_job_id, user_id, from_stage, to_stage)
    values (new.id, new.user_id, old.stage, new.stage);
  end if;
  return new;
end $$;
drop trigger if exists trg_record_application_event on public.saved_jobs;
create trigger trg_record_application_event
  after insert or update of stage on public.saved_jobs
  for each row execute function public.record_application_event();

-- --------------------------------------------------------------------------
-- 4. Opportunities: distinguish actual listings from source portals
-- --------------------------------------------------------------------------

alter table public.opportunities_cache
  add column if not exists record_kind text not null default 'opportunity',
  add column if not exists canonical_url text,
  add column if not exists source_listing_id text,
  add column if not exists requirements jsonb not null default '{}'::jsonb,
  add column if not exists last_checked_at timestamptz,
  add column if not exists expires_at timestamptz;

alter table public.opportunities_cache
  drop constraint if exists opportunities_cache_record_kind_check,
  drop constraint if exists opportunities_cache_requirements_object,
  drop constraint if exists opportunities_cache_safe_url;
alter table public.opportunities_cache add constraint opportunities_cache_record_kind_check
  check (record_kind in ('opportunity', 'source_portal')) not valid;
alter table public.opportunities_cache add constraint opportunities_cache_requirements_object
  check (jsonb_typeof(requirements) = 'object' and pg_column_size(requirements) <= 32768) not valid;
alter table public.opportunities_cache add constraint opportunities_cache_safe_url
  check (application_url ~* '^https?://') not valid;

-- The old baseline seed was a directory of boards, not individual vacancies.
-- Reclassifying it preserves URLs and history while preventing it from being
-- presented as a job, fellowship or grant in feeds, matches or Navigator.
update public.opportunities_cache
   set record_kind = 'source_portal', is_active = false
 where source_platform = 'registry'
   and description ilike 'Baseline entry:%';

update public.opportunities_cache
   set canonical_url = application_url
 where canonical_url is null;

create index if not exists idx_opportunities_catalog_active
  on public.opportunities_cache(record_kind, is_active, first_seen_at desc)
  where record_kind = 'opportunity' and is_active = true;
create index if not exists idx_opportunities_deadline_active
  on public.opportunities_cache(deadline)
  where is_active = true and deadline is not null;
create index if not exists idx_opportunities_canonical_url on public.opportunities_cache(canonical_url);
create unique index if not exists uq_opportunities_source_listing
  on public.opportunities_cache(source_platform, source_listing_id)
  where source_platform is not null and source_listing_id is not null;

alter table public.user_opportunity_matches
  add column if not exists requirement_summary jsonb not null default '{}'::jsonb,
  add column if not exists engine_version text not null default 'legacy';

-- --------------------------------------------------------------------------
-- 5. Navigator persistence and in-app notifications
-- --------------------------------------------------------------------------

create table if not exists public.navigator_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint navigator_title_length check (char_length(title) between 1 and 160)
);

create table if not exists public.navigator_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.navigator_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 20000),
  context jsonb not null default '{}'::jsonb,
  opportunities jsonb not null default '[]'::jsonb,
  model text,
  created_at timestamptz not null default now(),
  constraint navigator_message_context_object check (jsonb_typeof(context) = 'object'),
  constraint navigator_message_opportunities_array check (jsonb_typeof(opportunities) = 'array')
);

create index if not exists idx_navigator_conversations_user on public.navigator_conversations(user_id, updated_at desc);
create index if not exists idx_navigator_messages_conversation on public.navigator_messages(conversation_id, created_at);
alter table public.navigator_conversations enable row level security;
alter table public.navigator_messages enable row level security;

drop policy if exists navigator_conversations_own on public.navigator_conversations;
create policy navigator_conversations_own on public.navigator_conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists navigator_messages_own on public.navigator_messages;
create policy navigator_messages_own on public.navigator_messages
  for all using (
    auth.uid() = user_id and exists (
      select 1 from public.navigator_conversations c
       where c.id = conversation_id and c.user_id = auth.uid()
    )
  ) with check (
    auth.uid() = user_id and exists (
      select 1 from public.navigator_conversations c
       where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

drop trigger if exists trg_navigator_conversation_updated on public.navigator_conversations;
create trigger trg_navigator_conversation_updated
  before update on public.navigator_conversations
  for each row execute function public.touch_updated_at();

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null default 'system' check (type in ('system', 'application', 'opportunity', 'connection')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null default '' check (char_length(body) <= 2000),
  opportunity_url text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.notifications enable row level security;
drop policy if exists notifications_select_own on public.notifications;
drop policy if exists notifications_update_own on public.notifications;
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_select_own on public.notifications for select using (auth.uid() = user_id);
create policy notifications_update_own on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy notifications_delete_own on public.notifications for delete using (auth.uid() = user_id);
create index if not exists idx_notifications_user_unread on public.notifications(user_id, read_at, created_at desc);

-- Server-side inserts only. Users can read, mark read and remove their own.
revoke insert on table public.notifications from anon, authenticated;
revoke insert, update, delete on table public.application_events from anon, authenticated;
grant select on table public.application_events to authenticated;
grant select, insert, update, delete on public.navigator_conversations to authenticated;
grant select, insert, update, delete on public.navigator_messages to authenticated;
grant select, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.saved_jobs to authenticated;
grant select on public.application_events to service_role;
grant all on public.navigator_conversations, public.navigator_messages, public.notifications, public.application_events to service_role;

commit;

-- Optional operator audit after applying. These queries do not modify data:
-- select id, account_type, is_passport_public, passport_id from public.user_profiles
--   where account_type <> 'individual' and (is_passport_public or passport_id is not null);
-- select id, job_url from public.saved_jobs where not (job_url ~* '^https?://');
-- select application_url, canonical_url from public.opportunities_cache
--   where record_kind = 'opportunity' and canonical_url is not null
--   group by application_url, canonical_url;
