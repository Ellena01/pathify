import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST as signOut } from '../app/api/auth/signout/route';
import { GET as authCallback } from '../app/auth/callback/route';
import { GET as authStatus } from '../app/api/auth/status/route';

const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

test('sign-out rejects cross-site requests', async () => {
  const request = new NextRequest('https://pathify-iq.vercel.app/api/auth/signout', {
    method: 'POST',
    headers: {
      origin: 'https://evil.example',
      'content-type': 'application/json',
      'sec-fetch-site': 'cross-site',
    },
    body: JSON.stringify({ scope: 'global' }),
  });
  const response = await signOut(request);
  assert.equal(response.status, 403);
});

test('same-origin sign-out clears local cookies even when Supabase is not configured', async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const request = new NextRequest('https://pathify-iq.vercel.app/api/auth/signout', {
      method: 'POST',
      headers: {
        origin: 'https://pathify-iq.vercel.app',
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        cookie: 'sb-oldproject-auth-token=old-token; theme=dark',
      },
      body: JSON.stringify({ scope: 'local' }),
    });
    const response = await signOut(request);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).signedOut, true);
    const cookies = response.headers.get('set-cookie') ?? '';
    assert.match(cookies, /sb-oldproject-auth-token=/);
    assert.match(cookies, /Max-Age=0/i);
    assert.doesNotMatch(cookies, /theme=/);
  } finally {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  }
});

test('auth callback reports missing configuration before attempting a network exchange', async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const request = new NextRequest('https://pathify-iq.vercel.app/auth/callback?code=diagnostic-code&next=%2Fdashboard');
    const response = await authCallback(request);
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get('location')!).searchParams.get('code'), 'auth_not_configured');
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  } finally {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  }
});

test('auth callback rejects an incomplete confirmation link', async () => {
  const response = await authCallback(new NextRequest('https://pathify-iq.vercel.app/auth/callback'));
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get('location')!).searchParams.get('code'), 'confirmation_link_invalid');
});

test('auth status is uncached and reports non-secret configuration state', async () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  try {
    const response = await authStatus();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    const body = await response.json();
    assert.equal(body.service, 'pathify-auth');
    assert.equal(body.auth.status, 'not_configured');
    assert.ok(body.actions.some((action: string) => action.includes('NEXT_PUBLIC_SUPABASE_URL')));
  } finally {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  }
});
