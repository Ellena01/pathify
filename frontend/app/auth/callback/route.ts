import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { createTimeoutFetch, isTransientNetworkError, withTimeout } from '@/lib/http';
import { safePostAuthRedirect } from '@/lib/auth/redirects';
import { resolvePostAuthPath } from '@/lib/universe';
import { getConfiguredSiteOrigin, PRODUCTION_SITE_URL } from '@/lib/site-url';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store, private, max-age=0' } as const;

type PendingCookie = { name: string; value: string; options: CookieOptions };

function responseOrigin(request: NextRequest): string {
  const requestOrigin = request.nextUrl.origin;
  const configured = getConfiguredSiteOrigin();
  if (configured && (requestOrigin === configured || process.env.VERCEL_ENV === 'production')) return configured;
  if (process.env.VERCEL_ENV === 'production') return PRODUCTION_SITE_URL;
  const url = new URL(requestOrigin);
  if (url.hostname === '0.0.0.0') return `http://localhost${url.port ? `:${url.port}` : ''}`;
  return requestOrigin;
}

function localRedirect(request: NextRequest, path: string, cookies: PendingCookie[]): NextResponse {
  const safe = path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\') ? path : '/login';
  const response = NextResponse.redirect(new URL(safe, responseOrigin(request)), { status: 307, headers: NO_STORE });
  for (const cookie of cookies) response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}

function errorRedirect(request: NextRequest, code: string, cookies: PendingCookie[] = []): NextResponse {
  return localRedirect(request, `/auth/error?code=${encodeURIComponent(code)}`, cookies);
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const requestedNext = url.searchParams.get('next');
  const recovery = requestedNext === '/auth/reset-password';
  const next = recovery ? requestedNext : safePostAuthRedirect(requestedNext);
  const pendingCookies: PendingCookie[] = [];

  if (url.searchParams.get('error') || url.searchParams.get('error_code')) {
    return errorRedirect(request, 'confirmation_failed', pendingCookies);
  }
  if (!code) return errorRedirect(request, 'confirmation_link_invalid', pendingCookies);
  const config = getSupabasePublicConfig();
  if (!config) return errorRedirect(request, 'auth_not_configured', pendingCookies);

  const secure = request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  const supabase = createServerClient(config.url, config.anonKey, {
    global: { fetch: createTimeoutFetch(5000) },
    auth: { autoRefreshToken: false, detectSessionInUrl: false },
    cookieOptions: { sameSite: 'lax', secure },
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          pendingCookies.push(cookie);
          request.cookies.set(cookie.name, cookie.value);
        }
      },
    },
  });

  try {
    const exchanged = await withTimeout(
      supabase.auth.exchangeCodeForSession(code),
      5000,
      'Auth callback exchange'
    );
    if (exchanged.error) {
      return errorRedirect(request, isTransientNetworkError(exchanged.error) ? 'auth_unavailable' : 'confirmation_failed', pendingCookies);
    }

    const userResult = await withTimeout(supabase.auth.getUser(), 5000, 'Auth callback user verification');
    if (userResult.error || !userResult.data.user) {
      return errorRedirect(request, isTransientNetworkError(userResult.error) ? 'auth_unavailable' : 'session_verification_failed', pendingCookies);
    }

    if (recovery) return localRedirect(request, '/auth/reset-password', pendingCookies);

    const user = userResult.data.user;
    const profileResult = await withTimeout(
      supabase.from('user_profiles').select('account_type, onboarding_completed').eq('id', user.id).maybeSingle(),
      5000,
      'Auth callback profile lookup'
    );
    if (profileResult.error) {
      return errorRedirect(request, isTransientNetworkError(profileResult.error) ? 'auth_unavailable' : 'profile_unavailable', pendingCookies);
    }
    if (!profileResult.data) return errorRedirect(request, 'profile_missing', pendingCookies);

    return localRedirect(request, resolvePostAuthPath({
      next,
      accountType: profileResult.data.account_type,
      onboardingCompleted: Boolean(profileResult.data.onboarding_completed),
    }), pendingCookies);
  } catch (error) {
    return errorRedirect(request, isTransientNetworkError(error) ? 'auth_unavailable' : 'confirmation_failed', pendingCookies);
  }
}
