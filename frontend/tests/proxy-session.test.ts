import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import nextConfig from '../next.config';
import { config } from '../proxy';
import { hasAuthCookie, isProtectedPath, updateSession } from '../utils/supabase/proxy';
import { safeLocalRedirect, safePostAuthRedirect } from '../lib/auth/redirects';

const SUPABASE_URL = 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY = 'local-test-anon-key';

function jwtFor(subject: string, expiresInSeconds = 3600): string {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: subject, aud: 'authenticated', role: 'authenticated', exp: now + expiresInSeconds })}.c2ln`;
}

function authCookie(subject = 'user-1', expiresInSeconds = 3600): string {
  const session = {
    access_token: jwtFor(subject, expiresInSeconds),
    refresh_token: 'local-refresh-token',
    expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
    user: { id: subject, aud: 'authenticated', role: 'authenticated' },
  };
  return `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
}

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(`https://pathify.test${path}`, {
    headers: { ...(cookie ? { cookie } : {}), accept: 'text/html' },
  });
}

async function withEnv<T>(callback: () => Promise<T>): Promise<T> {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
  try {
    return await callback();
  } finally {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  }
}

test('public routes return without any Supabase network operation', async () => {
  await withEnv(async () => {
    let calls = 0;
    const delayedFetch: typeof fetch = async () => {
      calls += 1;
      return await new Promise<Response>(() => {});
    };
    for (const path of ['/', '/org', '/p/sample', '/auth/callback', '/api/jobs']) {
      const response = await updateSession(request(path), { fetch: delayedFetch, timeoutMs: 20 });
      assert.equal(response.status, 200, path);
    }
    assert.equal(calls, 0);
  });
});

test('anonymous protected routes redirect locally without a Supabase request', async () => {
  await withEnv(async () => {
    let calls = 0;
    const response = await updateSession(request('/tracker?status=applied'), {
      fetch: async () => { calls += 1; return new Response('{}'); },
    });
    assert.equal(response.status, 307);
    const location = new URL(response.headers.get('location')!);
    assert.equal(location.pathname, '/login');
    assert.equal(location.searchParams.get('next'), '/tracker?status=applied');
    assert.equal(calls, 0);
  });
});

test('a stalled Supabase Auth endpoint becomes a bounded 503, not a 504', async () => {
  await withEnv(async () => {
    const started = Date.now();
    const stalledFetch: typeof fetch = async (_input, init) => await new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    const response = await updateSession(request('/dashboard', authCookie()), {
      fetch: stalledFetch,
      timeoutMs: 80,
    });
    const elapsed = Date.now() - started;
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('retry-after'), '3');
    assert.ok(elapsed < 600, `session verification took ${elapsed}ms`);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  });
});

test('a valid signed-in request continues without a profile database query', async () => {
  await withEnv(async () => {
    const urls: string[] = [];
    const authFetch: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      assert.ok(url.includes('/auth/v1/user'), `unexpected request ${url}`);
      return Response.json({ id: 'user-1', aud: 'authenticated', role: 'authenticated' });
    };
    const response = await updateSession(request('/dashboard', authCookie()), { fetch: authFetch });
    assert.equal(response.status, 200);
    assert.equal(urls.length, 1);
    assert.ok(urls.every((url) => !url.includes('/rest/v1/')));
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  });
});

test('post-login targets cannot return to login or leave the origin', () => {
  assert.equal(safeLocalRedirect('//evil.example'), null);
  assert.equal(safeLocalRedirect('/\\evil.example'), null);
  assert.equal(safePostAuthRedirect('/login?next=/login'), '/dashboard');
  assert.equal(safePostAuthRedirect('/auth/callback'), '/dashboard');
  assert.equal(safePostAuthRedirect('/tracker?status=saved'), '/tracker?status=saved');
});

test('auth cookie detection ignores empty cookies and code verifiers', () => {
  const empty = request('/dashboard', 'sb-127-auth-token=');
  assert.equal(hasAuthCookie(empty, SUPABASE_URL), false);
  const verifier = request('/login', 'sb-127-auth-token-code-verifier=abc');
  assert.equal(hasAuthCookie(verifier, SUPABASE_URL), false);
  const session = request('/dashboard', authCookie());
  assert.equal(hasAuthCookie(session, SUPABASE_URL), true);
});

test('proxy matchers exclude assets, API routes and public share pages', () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({
    config,
    nextConfig,
    url: `https://pathify.test${url}`,
  });
  assert.equal(matches('/dashboard'), true);
  assert.equal(matches('/tracker/1'), true);
  assert.equal(matches('/org/dashboard'), true);
  assert.equal(matches('/favicon.ico'), false);
  assert.equal(matches('/_next/static/chunk.js'), false);
  assert.equal(matches('/api/jobs'), false);
  assert.equal(matches('/p/public-passport'), false);
  assert.equal(matches('/auth/callback'), false);
});

test('protected route classification covers both workspaces and onboarding', () => {
  for (const path of ['/dashboard', '/opportunities/abc', '/admin', '/onboarding', '/org/talent']) {
    assert.equal(isProtectedPath(path), true, path);
  }
  for (const path of ['/', '/org', '/login', '/p/example', '/api/jobs']) {
    assert.equal(isProtectedPath(path), false, path);
  }
});
