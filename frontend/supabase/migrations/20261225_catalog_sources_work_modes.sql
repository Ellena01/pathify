-- Distinguish the listing source from its application destination and retain
-- work mode as structured data. Existing URLs and listings are not removed.
begin;

alter table public.opportunities_cache
  add column if not exists source_url text,
  add column if not exists work_mode text not null default 'unknown';

alter table public.opportunities_cache
  drop constraint if exists opportunities_cache_source_url_check,
  drop constraint if exists opportunities_cache_work_mode_check;
alter table public.opportunities_cache add constraint opportunities_cache_source_url_check
  check (source_url is null or source_url ~* '^https?://') not valid;
alter table public.opportunities_cache add constraint opportunities_cache_work_mode_check
  check (work_mode in ('remote', 'hybrid', 'onsite', 'online', 'unknown')) not valid;

update public.opportunities_cache
   set work_mode = case opportunity_type
     when 'jobs_remote' then 'remote'
     when 'jobs_hybrid' then 'hybrid'
     when 'jobs_onsite' then 'onsite'
     when 'events' then 'online'
     else 'unknown'
   end
 where work_mode = 'unknown';

create index if not exists idx_opportunities_work_mode on public.opportunities_cache(work_mode) where is_active = true;

commit;
