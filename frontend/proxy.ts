import type { NextRequest } from 'next/server';
import { updateSession } from './utils/supabase/proxy';

/** Next.js 16 file convention (formerly middleware.ts). */
export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Positive matchers: no marketing asset, Next.js asset, API route, share
  // page, or OAuth callback can accidentally invoke session verification.
  matcher: [
    '/',
    '/login',
    '/signup',
    '/onboarding',
    '/dashboard/:path*',
    '/passport/:path*',
    '/tracker/:path*',
    '/pathways/:path*',
    '/navigator/:path*',
    '/opportunities/:path*',
    '/skills/:path*',
    '/connections/:path*',
    '/settings/:path*',
    '/admin/:path*',
    '/org',
    '/org/dashboard/:path*',
    '/org/talent/:path*',
    '/org/outreach/:path*',
    '/org/settings/:path*',
  ],
};
