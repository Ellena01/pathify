-- Non-destructive authentication readiness diagnostic.
-- Returns booleans only: no user rows, identities, keys, or profile contents.

create or replace function public.auth_readiness()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  profiles_table boolean := to_regclass('public.user_profiles') is not null;
  handle_new_user_function boolean := to_regprocedure('public.handle_new_user()') is not null;
  signup_trigger boolean := false;
  profiles_rls_enabled boolean := false;
  select_policy boolean := false;
  insert_policy boolean := false;
  update_policy boolean := false;
  required_profile_columns boolean := false;
begin
  select exists (
    select 1
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'auth'
       and c.relname = 'users'
       and t.tgname = 'on_auth_user_created'
       and not t.tgisinternal
  ) into signup_trigger;

  select coalesce(c.relrowsecurity, false)
    into profiles_rls_enabled
    from pg_catalog.pg_class c
   where c.oid = to_regclass('public.user_profiles');

  select exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public'
       and tablename = 'user_profiles'
       and policyname = 'users_select_own_profile'
       and cmd = 'SELECT'
  ) into select_policy;

  select exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public'
       and tablename = 'user_profiles'
       and policyname = 'users_insert_own_profile'
       and cmd = 'INSERT'
  ) into insert_policy;

  select exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public'
       and tablename = 'user_profiles'
       and policyname = 'users_update_own_profile'
       and cmd = 'UPDATE'
  ) into update_policy;

  select count(distinct a.attname) = 8
    into required_profile_columns
    from pg_catalog.pg_attribute a
   where a.attrelid = to_regclass('public.user_profiles')
     and a.attname in (
       'id', 'name', 'role', 'country', 'account_type',
       'onboarding_completed', 'passport_id', 'metadata'
     )
     and not a.attisdropped;

  return jsonb_build_object(
    'profilesTable', profiles_table,
    'signupTrigger', signup_trigger,
    'handleNewUserFunction', handle_new_user_function,
    'profilesRlsEnabled', profiles_rls_enabled,
    'selectPolicy', select_policy,
    'insertPolicy', insert_policy,
    'updatePolicy', update_policy,
    'requiredProfileColumns', required_profile_columns
  );
end;
$$;

revoke all on function public.auth_readiness() from public;
grant execute on function public.auth_readiness() to anon, authenticated, service_role;
