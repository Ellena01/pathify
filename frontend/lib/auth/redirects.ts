const CONTROL_CHARS = new RegExp('[\\u0000-\\u001F\\u007F]');
const MAX_REDIRECT_LENGTH = 1024;

/**
 * Accept only local, single-leading-slash redirect targets. Authentication
 * redirects are never constructed from Host or forwarded-host headers.
 */
export function safeLocalRedirect(raw: string | null | undefined): string | null {
  if (!raw || raw.length > MAX_REDIRECT_LENGTH) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (CONTROL_CHARS.test(raw)) return null;
  return raw;
}

export function safePostAuthRedirect(raw: string | null | undefined, fallback = '/dashboard'): string {
  const target = safeLocalRedirect(raw);
  if (!target) return fallback;
  const pathname = target.split(/[?#]/, 1)[0];
  // Returning to an authentication entry route can create an infinite loop.
  if (pathname === '/login' || pathname === '/signup' || pathname.startsWith('/auth/')) return fallback;
  return target;
}

export function loginPathFor(requestUrl: URL, error?: string): string {
  const login = new URL('/login', requestUrl.origin);
  login.searchParams.set('next', `${requestUrl.pathname}${requestUrl.search}`);
  if (error) login.searchParams.set('error', error);
  return `${login.pathname}${login.search}`;
}
