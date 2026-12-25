import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFile } from 'node:fs/promises';

const migrations = [
  'schema.sql',
  'migrations/20260924_fix_rls_and_security.sql',
  'migrations/20260924_passport_org_alerts_navigator.sql',
  'migrations/20260926_extended_passport_onboarding.sql',
  'migrations/20260926_hardening_passport_v2.sql',
  'migrations/20260927_sync_ingest_columns.sql',
  'migrations/20260928_two_universes_connections.sql',
  'migrations/20261225_security_application_navigator.sql',
  'migrations/20261225_catalog_sources_work_modes.sql',
  'migrations/20261225_match_persistence_rpc.sql',
  'migrations/20261225_opportunity_dedupe_fingerprint.sql',
  'migrations/20261225_auth_readiness.sql',
];

export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

export async function createTestDatabase() {
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create or replace function auth.role() returns text language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
    $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant select on auth.users to service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  for (const migration of migrations) {
    await db.exec(await readFile(new URL(`../supabase/${migration}`, import.meta.url), 'utf8'));
  }

  async function asUser<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', 'authenticated', false)`, [userId]);
    await db.exec('set role authenticated');
    try { return await operation(); }
    finally { await db.exec('reset role'); }
  }

  async function asAnon<T>(operation: () => Promise<T>): Promise<T> {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'anon', false)`);
    await db.exec('set role anon');
    try { return await operation(); }
    finally { await db.exec('reset role'); }
  }

  async function createUser(id: string, email: string, metadata: Record<string, unknown> = {}) {
    await db.query('insert into auth.users(id, email, raw_user_meta_data) values ($1, $2, $3)', [id, email, JSON.stringify(metadata)]);
  }

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) {
    return await db.query(text, params) as { rows: T[]; affectedRows: number; rowCount: number };
  }

  return { db, query, asUser, asAnon, createUser, close: () => db.close() };
}
