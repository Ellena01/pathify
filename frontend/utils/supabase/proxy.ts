import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { getSupabasePublicConfig } from './config';
import { createTimeoutFetch, isTransientNetworkError, withTimeout } from '@/lib/http';
import { safeLocalRedirect, safePostAuthRedirect, loginPathFor } from '@/lib/auth/redirects';

export const AUTH_REQUEST_TIMEOUT_MS = 1800;

const PUBLIC_EXACT_PATHS = new Set(['/', '/login', '/signup', '/org']);
const PUBLIC_BYPASS_PREFIXES = ['/p/', '/auth/', '/api/'];
const INDIVIDUAL_PREFIXES = [
  '/dashboard', '/passport', '/tracker', '/pathways', '/navigator',
  '/opportunities', '/skills', '/connections', '/settings', '/admin',
];

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_EXACT_PATHS.has(pathname) ||
    PUBLIC_BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isProtectedPath(pathname: string): boolean {
  if (pathname === '/onboarding') return true;
  if (INDIVIDUAL_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) return true;
  return pathname.startsWith('/org/') && pathname !== '/org';
}

function expectedAuthCookiePrefix(supabaseUrl: string): string | null {
  try {
    const url = new URL(supabaseUrl);
    const projectRef = url.hostname.split('.')[0];
    return projectRef ? `sb-${projectRef}-auth-token` : null;
  } catch {
    return null;
  }
}

/** Presence is only a fast-path hint; the token itself is always verified. */
export function hasAuthCookie(request: NextRequest, supabaseUrl?: string): boolean {
  const expectedPrefix = supabaseUrl ? expectedAuthCookiePrefix(supabaseUrl) : null;
  return request.cookies.getAll().some(({ name, value }) => {
    if (!value) return false;
    if (expectedPrefix) {
      return name === expectedPrefix || new RegExp(`^${expectedPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.\\d+$`).test(name);
    }
    return /^sb-[A-Za-z0-9_-]+-auth-token(?:\.\d+)?$/.test(name);
  });
}

function isRefreshablePublicPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/login' || pathname === '/signup' || pathname === '/org';
}

interface PendingCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

interface SessionState {
  cookies: Map<string, PendingCookie>;
  headers: Map<string, string>;
  response: NextResponse;
  request: NextRequest;
}

function applySessionState(response: NextResponse, state: SessionState): NextResponse {
  for (const { name, value, options } of state.cookies.values()) {
    response.cookies.set(name, value, options);
  }
  for (const [name, value] of state.headers) response.headers.set(name, value);
  response.headers.set('Cache-Control', 'private, no-store, max-age=0');
  return response;
}

function redirectWithState(url: URL, state: SessionState): NextResponse {
  return applySessionState(NextResponse.redirect(url), state);
}

function clearAuthCookies(state: SessionState, supabaseUrl: string): void {
  const prefix = expectedAuthCookiePrefix(supabaseUrl);
  for (const { name } of state.request.cookies.getAll()) {
    if (!prefix || (name !== prefix && !name.startsWith(`${prefix}.`))) continue;
    state.request.cookies.delete(name);
    state.cookies.set(name, {
      name,
      value: '',
      options: { path: '/', maxAge: 0 },
    });
  }
}

function unavailableResponse(request: NextRequest, code: string): NextResponse {
  const acceptsHtml = request.headers.get('accept')?.includes('text/html');
  const message = 'Authentication is temporarily unavailable. Your session has not been changed. Please try again.';
  const headers = {
    'Cache-Control': 'private, no-store, max-age=0',
    'Retry-After': '3',
  };

  if (acceptsHtml) {
    const retryUrl = `${request.nextUrl.pathname}${request.nextUrl.search}`
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return new NextResponse(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pathify — authentication unavailable</title></head><body style="margin:0;background:#09090b;color:#fafafa;font-family:system-ui,sans-serif"><main style="max-width:36rem;margin:15vh auto;padding:1.5rem"><h1 style="font-size:1.5rem">We could not verify your session</h1><p style="color:#a1a1aa;line-height:1.6">${message}</p><a href="${retryUrl}" style="color:#a78bfa">Try again</a></main></body></html>`,
      { status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }

  return NextResponse.json({ error: message, code }, { status: 503, headers });
}

function protectedRedirect(request: NextRequest, state: SessionState): NextResponse {
  const target = new URL(loginPathFor(request.nextUrl), request.url);
  return redirectWithState(target, state);
}

/**
 * Next.js 16 Proxy performs only an optimistic session check. Authoritative
 * user, universe and onboarding checks live in the server route layouts and
 * every API handler independently authorises its request.
 */
export async function updateSession(
  request: NextRequest,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {}
): Promise<NextResponse> {
  const started = Date.now();
  const response = await runSessionUpdate(request, options);
  response.headers.set('Server-Timing', `supabase-proxy;dur=${Date.now() - started}`);
  return response;
}

async function runSessionUpdate(
  request: NextRequest,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {}
): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const started = Date.now();
  // Server layouts use this only as a local redirect target. Always overwrite
  // an inbound value so it cannot be used to inject an external destination.
  request.headers.set('x-pathify-path', `${pathname}${search}`);
  let response = NextResponse.next({ request });
  const state: SessionState = { request, response, cookies: new Map(), headers: new Map() };
  state.response = response;

  const publicBypass = PUBLIC_BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (publicBypass || (!isPublicPath(pathname) && !isProtectedPath(pathname))) {
    return response;
  }

  const publicPath = isPublicPath(pathname);
  const config = getSupabasePublicConfig();
  const authCookiePresent = hasAuthCookie(request, config?.url);

  // Anonymous visitors of public pages never initialise Supabase and never
  // wait for an external service, even when auth configuration is missing.
  if (publicPath && !authCookiePresent) return response;

  // A protected route with no session cookie can redirect without reading env,
  // constructing a client, or contacting Supabase. The login page itself can
  // display a missing-configuration error without a redirect loop.
  if (!authCookiePresent) return protectedRedirect(request, state);

  if (!config) {
    if (publicPath) return response;
    return unavailableResponse(request, 'auth_not_configured');
  }

  const timeoutMs = options.timeoutMs ?? AUTH_REQUEST_TIMEOUT_MS;
  let settled = false;

  try {
    const supabase = createServerClient(config.url, config.anonKey, {
      global: {
        fetch: createTimeoutFetch(timeoutMs, options.fetch ?? fetch),
      },
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      cookieOptions: {
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https',
      },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          for (const cookie of cookiesToSet) {
            state.cookies.set(cookie.name, {
              name: cookie.name,
              value: cookie.value,
              options: cookie.options,
            });
          }
          for (const [name, value] of Object.entries(headers ?? {})) state.headers.set(name, value);
          response = NextResponse.next({ request });
          state.response = response;
          applySessionState(response, state);
        },
      },
    });

    const claimsResult = await withTimeout(
      supabase.auth.getClaims(),
      timeoutMs + 150,
      'Supabase session verification'
    );
    settled = true;

    const claims = claimsResult.data?.claims;
    const hasValidSubject = typeof claims?.sub === 'string' && claims.sub.length > 0;
    const error = claimsResult.error;

    if (error && isTransientNetworkError(error)) {
      if (publicPath) return applySessionState(response, state);
      return unavailableResponse(request, 'auth_unavailable');
    }

    if (!hasValidSubject || error) {
      // Only a definitive invalid/expired session is cleared. A network
      // failure above must never log a valid user out or create a redirect loop.
      clearAuthCookies(state, config.url);
      if (publicPath) return applySessionState(response, state);
      return protectedRedirect(request, state);
    }

    if (publicPath && isRefreshablePublicPath(pathname)) {
      const rawNext = request.nextUrl.searchParams.get('next');
      const safeNext = safePostAuthRedirect(rawNext);
      const next = safeLocalRedirect(safeNext) ?? '/dashboard';
      const target = new URL(next, request.url);
      return redirectWithState(target, state);
    }

    return applySessionState(response, state);
  } catch (error) {
    const transient = !settled || isTransientNetworkError(error);
    if (!transient) {
      // An unexpected verification error is not evidence of a signed-out user.
      // Fail closed for protected pages; public pages remain available.
      if (publicPath) return applySessionState(response, state);
      return unavailableResponse(request, 'auth_verification_failed');
    }
    if (publicPath) return applySessionState(response, state);
    return unavailableResponse(request, 'auth_unavailable');
  } finally {
    const duration = Date.now() - started;
    if (duration >= 1000) {
      console.warn(`[pathify:proxy] slow session verification (${duration}ms)`);
    }
  }
}
