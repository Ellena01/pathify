import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { withTimeout } from '@/lib/http';
import { isSameOriginAuthRequest } from '@/lib/auth/request-security';

export const runtime = 'nodejs';

function isPathifyAuthCookie(name: string): boolean {
  return /^sb-[A-Za-z0-9_-]+-auth-token(?:\.\d+)?(?:-code-verifier)?$/.test(name) ||
    name === 'supabase-auth-token';
}

function clearSessionCookies(request: NextRequest, response: NextResponse): void {
  const secure = request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  for (const { name } of request.cookies.getAll()) {
    if (!isPathifyAuthCookie(name)) continue;
    response.cookies.set(name, '', {
      path: '/',
      maxAge: 0,
      expires: new Date(0),
      sameSite: 'lax',
      secure,
    });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginAuthRequest(request)) {
    return NextResponse.json({ error: 'Cross-site sign-out requests are not allowed.' }, { status: 403 });
  }

  let scope: 'local' | 'global' = 'local';
  try {
    const text = await request.text();
    if (text.length > 1024) return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });
    if (text) {
      const body: unknown = JSON.parse(text);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid body');
      const requested = (body as Record<string, unknown>).scope;
      if (requested !== undefined && requested !== 'local' && requested !== 'global') {
        return NextResponse.json({ error: 'Sign-out scope must be local or global.' }, { status: 400 });
      }
      if (requested === 'global') scope = 'global';
    }
  } catch {
    return NextResponse.json({ error: 'Sign-out body must be valid JSON.' }, { status: 400 });
  }

  let revocationConfirmed = false;
  if (getSupabasePublicConfig()) {
    try {
      const supabase = await createClient();
      const result = await withTimeout(supabase.auth.signOut({ scope }), 4500, 'Supabase sign-out');
      // AuthSessionMissingError means there is no live server session to revoke.
      revocationConfirmed = !result.error || /session.*missing|auth session missing/i.test(result.error.message);
    } catch {
      revocationConfirmed = false;
    }
  }

  const response = NextResponse.json(
    {
      signedOut: true,
      scope,
      revocationConfirmed,
      ...(revocationConfirmed ? {} : { warning: 'Local session cookies were cleared, but remote revocation could not be confirmed.' }),
    },
    { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
  );
  clearSessionCookies(request, response);
  return response;
}
