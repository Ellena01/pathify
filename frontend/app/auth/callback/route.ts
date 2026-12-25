import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { withTimeout } from '@/lib/http';
import { safeLocalRedirect } from '@/lib/auth/redirects';
import { resolvePostAuthPath } from '@/lib/universe';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store, private' } as const;

function localRedirect(request: Request, path: string): NextResponse {
  // The origin supplied by Next is used only for the redirect response. The
  // target path is independently constrained to a single leading slash.
  const origin = new URL(request.url).origin;
  const safe = safeLocalRedirect(path) ?? '/login';
  return NextResponse.redirect(new URL(safe, origin), { status: 307, headers: NO_STORE });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const next = safeLocalRedirect(url.searchParams.get('next'));

  if (url.searchParams.get('error') || url.searchParams.get('error_code')) {
    return localRedirect(request, '/auth/error?code=confirmation_failed');
  }
  if (!code) return localRedirect(request, '/auth/error?code=confirmation_link_invalid');
  if (!getSupabasePublicConfig()) return localRedirect(request, '/auth/error?code=auth_not_configured');

  try {
    const supabase = await createClient();
    const exchanged = await withTimeout(supabase.auth.exchangeCodeForSession(code), 5000, 'Auth callback exchange').catch(() => null);
    if (!exchanged || exchanged.error) return localRedirect(request, '/auth/error?code=confirmation_failed');

    const userResult = await withTimeout(supabase.auth.getUser(), 5000, 'Auth callback user verification').catch(() => null);
    if (!userResult || userResult.error || !userResult.data.user) return localRedirect(request, '/auth/error?code=session_verification_failed');

    // Recovery links must return to the password form, regardless of universe.
    if (next === '/auth/reset-password') return localRedirect(request, next);

    const user = userResult.data.user;
    const profileResult = await withTimeout(
      supabase.from('user_profiles').select('account_type, onboarding_completed').eq('id', user.id).maybeSingle(),
      5000,
      'Auth callback profile lookup'
    ).catch(() => null);

    if (!profileResult || profileResult.error) return localRedirect(request, '/auth/error?code=profile_unavailable');
    if (!profileResult.data) return localRedirect(request, '/onboarding');
    const profile = profileResult.data;
    return localRedirect(request, resolvePostAuthPath({
      next,
      accountType: profile.account_type,
      onboardingCompleted: Boolean(profile.onboarding_completed),
    }));
  } catch {
    return localRedirect(request, '/auth/error?code=confirmation_failed');
  }
}
