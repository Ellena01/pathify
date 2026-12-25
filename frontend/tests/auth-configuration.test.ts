import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectSupabasePublicConfig,
  supabaseConfigurationMessage,
} from '../utils/supabase/config';
import { inspectSiteUrl, authRedirectUrlFromOrigin } from '../lib/site-url';

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.c2ln`;
}

test('missing Supabase variables identify both exact variable names', () => {
  const result = inspectSupabasePublicConfig({ url: '', anonKey: '' });
  assert.equal(result.configured, false);
  assert.deepEqual(result.issues.map((issue) => issue.variable), [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  ]);
});

test('placeholder URL and key are rejected instead of becoming fetch failures', () => {
  const result = inspectSupabasePublicConfig({
    url: 'https://your-project-id.supabase.co',
    anonKey: 'eyJhbGciOi...your_supabase_anon_key',
  });
  assert.equal(result.configured, false);
  assert.deepEqual(result.issues.map((issue) => issue.code), ['placeholder_url', 'placeholder_anon_key']);
});

test('a service-role JWT is never accepted as the browser key', () => {
  const result = inspectSupabasePublicConfig({
    url: 'https://abcdefghijklmnopqrst.supabase.co',
    anonKey: jwt({ role: 'service_role', ref: 'abcdefghijklmnopqrst' }),
  });
  assert.equal(result.configured, false);
  assert.equal(result.issues[0].code, 'service_role_key');
});

test('a secret key is rejected from public configuration', () => {
  const result = inspectSupabasePublicConfig({
    url: 'https://abcdefghijklmnopqrst.supabase.co',
    anonKey: 'sb_secret_not-a-real-secret',
  });
  assert.equal(result.configured, false);
  assert.equal(result.issues[0].code, 'secret_key');
});

test('project URL and anon JWT must belong to the same Supabase project', () => {
  const result = inspectSupabasePublicConfig({
    url: 'https://abcdefghijklmnopqrst.supabase.co',
    anonKey: jwt({ role: 'anon', ref: 'zyxwvutsrqponmlkjihg' }),
  });
  assert.equal(result.configured, false);
  assert.equal(result.issues[0].code, 'project_key_mismatch');
});

test('valid legacy anon and publishable keys configure cleanly', () => {
  const legacy = inspectSupabasePublicConfig({
    url: 'https://abcdefghijklmnopqrst.supabase.co/',
    anonKey: jwt({ role: 'anon', ref: 'abcdefghijklmnopqrst' }),
  });
  assert.equal(legacy.configured, true);
  assert.equal(legacy.config?.url, 'https://abcdefghijklmnopqrst.supabase.co');
  assert.equal(legacy.anonKey.type, 'legacy_anon_jwt');

  const publishable = inspectSupabasePublicConfig({
    url: 'https://abcdefghijklmnopqrst.supabase.co',
    anonKey: 'sb_publishable_abcdefghijklmnopqrstuvwxyz',
  });
  assert.equal(publishable.configured, true);
  assert.equal(publishable.anonKey.type, 'publishable');
});

test('Supabase URL must be an origin, not an auth or REST endpoint', () => {
  const result = inspectSupabasePublicConfig({
    url: 'https://abcdefghijklmnopqrst.supabase.co/auth/v1',
    anonKey: jwt({ role: 'anon', ref: 'abcdefghijklmnopqrst' }),
  });
  assert.equal(result.configured, false);
  assert.equal(result.issues[0].code, 'url_has_path');
});

test('site URL validation rejects paths and placeholders', () => {
  assert.equal(inspectSiteUrl('').valid, false);
  assert.equal(inspectSiteUrl('https://pathify-iq.vercel.app/auth/callback').valid, false);
  assert.equal(inspectSiteUrl('https://example.com').valid, false);
  assert.equal(inspectSiteUrl('https://pathify-iq.vercel.app/').origin, 'https://pathify-iq.vercel.app');
});

test('auth callback stays on the active deployment origin and preserves next', () => {
  const url = authRedirectUrlFromOrigin('https://pathify-iq.vercel.app', '/auth/callback', '/onboarding');
  assert.equal(url, 'https://pathify-iq.vercel.app/auth/callback?next=%2Fonboarding');
});

test('configuration message gives an administrator action without containing a key', () => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const message = supabaseConfigurationMessage();
    assert.match(message ?? '', /NEXT_PUBLIC_SUPABASE_URL/);
    assert.match(message ?? '', /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
    assert.match(message ?? '', /redeploy/i);
  } finally {
    if (previousUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey !== undefined) process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  }
});
