import { AlertTriangle } from 'lucide-react';
import { AuthErrorActions } from '@/components/auth/AuthErrorActions';
import { safeLocalRedirect } from '@/lib/auth/redirects';

function codeCanRetryDirectly(code: string): boolean {
  return code === 'auth_unavailable' || code === 'auth_verification_failed';
}

const MESSAGES: Record<string, string> = {
  auth_not_configured: 'Pathify’s authentication service is not configured. The deployment administrator must set the Supabase URL and public anon key.',
  auth_unavailable: 'We could not verify your session because the authentication service did not respond in time. Your saved session has not been removed.',
  auth_verification_failed: 'We could not safely verify your session. Please try again; no private information has been exposed.',
  profile_unavailable: 'Your account is signed in, but its profile could not be loaded. Please retry rather than signing in repeatedly.',
  auth_code_error: 'The confirmation link could not be used. It may have expired or already been used.',
  confirmation_failed: 'The confirmation or password-reset link could not be used. It may have expired, already been used, or been opened in a different browser.',
  confirmation_link_invalid: 'The authentication link is incomplete. Open the latest link from your email or request a new one.',
  session_verification_failed: 'Your sign-in could not be verified safely. No session was trusted; please try signing in again.',
  profile_missing: 'Your account exists, but its profile was not created. The Supabase signup trigger or database migrations need administrator attention.',
  confirmation_required: 'Confirm your email address using the link sent by Supabase before signing in.',
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; next?: string }>;
}) {
  const params = await searchParams;
  const message = MESSAGES[params.code ?? ''] ?? 'Authentication could not be completed safely. Please try again.';
  const next = safeLocalRedirect(params.next) ?? '/dashboard';
  const retryHref = codeCanRetryDirectly(params.code ?? '') ? next : `/login?next=${encodeURIComponent(next)}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-5 py-12 text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900/50 p-7" role="alert">
        <AlertTriangle className="h-7 w-7 text-amber-300" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-semibold">Authentication needs attention</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">{message}</p>
        <AuthErrorActions code={params.code ?? ''} next={next} retryHref={retryHref} />
      </div>
    </main>
  );
}
