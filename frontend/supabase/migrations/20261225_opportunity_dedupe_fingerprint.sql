-- Cross-source opportunity fingerprints. Existing rows are preserved and only
-- receive a fingerprint where enough title/organization evidence exists.
begin;

alter table public.opportunities_cache
  add column if not exists dedupe_fingerprint text,
  alter column location drop not null;

create index if not exists idx_opportunities_dedupe_fingerprint
  on public.opportunities_cache(dedupe_fingerprint)
  where record_kind = 'opportunity' and dedupe_fingerprint is not null;

commit;
