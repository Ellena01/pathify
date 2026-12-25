export const PRODUCTION_SITE_URL = 'https://pathify-iq.vercel.app';

export interface SiteUrlInspection {
  configured: boolean;
  valid: boolean;
  present: boolean;
  origin: string | null;
  issue: string | null;
}

export function inspectSiteUrl(input?: string): SiteUrlInspection {
  const raw = input === undefined ? process.env.NEXT_PUBLIC_SITE_URL : input;
  const value = raw?.trim() ?? '';
  if (!value) {
    return {
      configured: false,
      valid: false,
      present: false,
      origin: null,
      issue: 'NEXT_PUBLIC_SITE_URL is missing. Set it to the canonical deployed application origin.',
    };
  }
  try {
    const url = new URL(value);
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
      throw new Error('invalid site URL');
    }
    if (hasPlaceholderHost(url.hostname)) throw new Error('placeholder site URL');
    return { configured: true, valid: true, present: true, origin: url.origin, issue: null };
  } catch {
    return {
      configured: true,
      valid: false,
      present: true,
      origin: null,
      issue: 'NEXT_PUBLIC_SITE_URL must be a valid HTTPS origin without a path, query, or fragment.',
    };
  }
}

function hasPlaceholderHost(host: string): boolean {
  return /your[-_]?project|example\.(com|org|net)|project[-_]?ref/i.test(host);
}

export function getConfiguredSiteOrigin(): string | null {
  return inspectSiteUrl().origin;
}

/** Production fallback is the deployment URL supplied by the application owner. */
export function getCanonicalSiteOrigin(): string {
  return getConfiguredSiteOrigin() ?? PRODUCTION_SITE_URL;
}

export function authRedirectUrlFromOrigin(
  currentOrigin: string,
  path: '/auth/callback' | '/auth/reset-password',
  next?: string
): string {
  const configured = getConfiguredSiteOrigin();
  // Use the configured canonical origin only when the current request is that
  // same deployment. Preview deployments must return to their own origin.
  let origin = currentOrigin;
  try {
    const current = new URL(currentOrigin);
    if (configured && current.origin === configured) origin = configured;
  } catch {
    throw new Error('The current application origin is invalid.');
  }
  const url = new URL(path, origin);
  if (next) url.searchParams.set('next', next);
  return url.toString();
}
