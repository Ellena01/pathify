import type { NextRequest } from 'next/server';
import { getConfiguredSiteOrigin } from '@/lib/site-url';

export function isSameOriginAuthRequest(request: NextRequest): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) return false;

  const origin = request.headers.get('origin');
  if (!origin) return fetchSite === 'same-origin' || fetchSite === 'none';

  let parsedOrigin: URL;
  try { parsedOrigin = new URL(origin); } catch { return false; }
  if (!['http:', 'https:'].includes(parsedOrigin.protocol) || parsedOrigin.username || parsedOrigin.password) return false;

  const allowed = new Set<string>();
  try { allowed.add(new URL(request.url).origin); } catch { /* checked below */ }
  const configured = getConfiguredSiteOrigin();
  if (configured) allowed.add(configured);
  const host = request.headers.get('host');
  if (host && !/[\s/\\]/.test(host)) {
    try { allowed.add(new URL(`${parsedOrigin.protocol}//${host}`).origin); } catch { /* invalid host */ }
  }
  return allowed.has(parsedOrigin.origin);
}
