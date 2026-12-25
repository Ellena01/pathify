import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { safeLocalRedirect } from '@/lib/auth/redirects';

const MESSAGES: Record<string, string> = {
  auth_not_configured: 'Pathify’s authentication service is not configured. The deployment administrator must set the Supabase URL and public anon key.',
  auth_unavailable: 'We could not verify your session because the authentication service did not respond in time. Your saved session has not been removed.',
  auth_verification_failed: 'We could not safely verify your session. Please try again; no private information has been exposed.',
  profile_unavailable: 'Your account is signed in, but its profile could not be loaded. Please retry rather than signing in repeatedly.',
  auth_code_error: 'The confirmation link could not be used. It may have expired or already been used.',
};

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; next?: string }>;
}) {
  const params = await searchParams;
  const message = MESSAGES[params.code ?? ''] ?? 'Authentication could not be completed safely. Please try again.';
  const next = safeLocalRedirect(params.next) ?? '/dashboard';
  const retryHref = `/login?next=${encodeURIComponent(next)}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-5 py-12 text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900/50 p-7" role="alert">
        <AlertTriangle className="h-7 w-7 text-amber-300" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-semibold">Authentication needs attention</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">{message}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={retryHref} className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold hover:bg-violet-400">
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Sign in / retry
          </Link>
          <Link href="/" className="rounded-lg border border-white/10 px-4 py-2.5 text-sm text-zinc-300 hover:text-white">
            Return home
          </Link>
        </div>
      </div>
    </main>
  );
}
