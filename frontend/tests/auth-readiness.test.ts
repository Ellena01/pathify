import test from 'node:test';
import assert from 'node:assert/strict';
import { getAuthReadiness } from '../lib/auth/readiness';

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.c2ln`;
}

async function withSupabaseEnv<T>(callback: () => Promise<T>): Promise<T> {
  const previous = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    site: process.env.NEXT_PUBLIC_SITE_URL,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://abcdefghijklmnopqrst.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = jwt({ role: 'anon', ref: 'abcdefghijklmnopqrst' });
  process.env.NEXT_PUBLIC_SITE_URL = 'https://pathify-iq.vercel.app';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-placeholder';
  try { return await callback(); } finally {
    for (const [name, value] of Object.entries(previous)) {
      const key = name === 'url' ? 'NEXT_PUBLIC_SUPABASE_URL' : name === 'key' ? 'NEXT_PUBLIC_SUPABASE_ANON_KEY' : name === 'site' ? 'NEXT_PUBLIC_SITE_URL' : 'SUPABASE_SERVICE_ROLE_KEY';
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test('readiness identifies missing variables without making a network request', async () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let calls = 0;
  try {
    const report = await getAuthReadiness({ fetch: async () => { calls += 1; return new Response('{}'); } });
    assert.equal(report.ready, false);
    assert.equal(report.auth.status, 'not_configured');
    assert.equal(calls, 0);
    assert.ok(report.actions.some((action) => action.includes('NEXT_PUBLIC_SUPABASE_URL')));
  } finally {
    if (previousUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  }
});

test('readiness verifies Auth settings and all database prerequisites without exposing keys', async () => {
  await withSupabaseEnv(async () => {
    const seen: string[] = [];
    const report = await getAuthReadiness({
      fetch: async (input) => {
        const url = String(input);
        seen.push(url);
        if (url.endsWith('/auth/v1/settings')) {
          return Response.json({ disable_signup: false, mailer_autoconfirm: false, external: { email: true } });
        }
        return Response.json({
          profilesTable: true, signupTrigger: true, handleNewUserFunction: true,
          profilesRlsEnabled: true, selectPolicy: true, insertPolicy: true,
          updatePolicy: true, requiredProfileColumns: true,
        });
      },
    });
    assert.equal(report.ready, true);
    assert.equal(report.auth.status, 'ready');
    assert.equal(report.auth.signupEnabled, true);
    assert.equal(report.auth.emailConfirmationRequired, true);
    assert.equal(report.database.status, 'ready');
    assert.equal(seen.length, 2);
    assert.equal(JSON.stringify(report).includes(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!), false);
    assert.equal(JSON.stringify(report).includes('server-only-test-placeholder'), false);
  });
});

test('readiness distinguishes a rejected key and a missing database migration', async () => {
  await withSupabaseEnv(async () => {
    const rejected = await getAuthReadiness({ fetch: async () => new Response('{}', { status: 401 }) });
    assert.equal(rejected.auth.status, 'key_rejected');
    assert.equal(rejected.ready, false);

    const missingMigration = await getAuthReadiness({
      fetch: async (input) => String(input).endsWith('/auth/v1/settings')
        ? Response.json({ disable_signup: false, mailer_autoconfirm: true, external: { email: true } })
        : new Response('{}', { status: 404 }),
    });
    assert.equal(missingMigration.auth.status, 'ready');
    assert.equal(missingMigration.database.status, 'missing_migration');
    assert.ok(missingMigration.actions.some((action) => action.includes('20261225_auth_readiness.sql')));
  });
});
