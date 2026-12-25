'use client';

import { useState } from 'react';
import Link from 'next/link';
import { LogOut, RefreshCw } from 'lucide-react';
import { signOutBrowser, signedOutLoginPath } from '@/lib/auth/sign-out';

export function AuthErrorActions({ code, next, retryHref }: { code: string; next: string; retryHref: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mustSignOut = code === 'profile_missing' || code === 'profile_unavailable';

  const signOutAndRetry = async () => {
    setBusy(true); setError('');
    try {
      const result = await signOutBrowser('local');
      window.location.assign(signedOutLoginPath(result));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-out could not be completed.');
      setBusy(false);
    }
  };

  return <>
    <div className="mt-6 flex flex-wrap gap-3">
      {mustSignOut ? (
        <button type="button" disabled={busy} onClick={() => void signOutAndRetry()} className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold hover:bg-violet-400 disabled:opacity-50">
          <LogOut className="h-4 w-4" aria-hidden="true" />{busy ? 'Signing out…' : 'Sign out and try again'}
        </button>
      ) : (
        <Link href={retryHref} className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold hover:bg-violet-400">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />{code === 'auth_unavailable' || code === 'auth_verification_failed' ? 'Retry securely' : 'Sign in / retry'}
        </Link>
      )}
      <Link href="/" className="rounded-lg border border-white/10 px-4 py-2.5 text-sm text-zinc-300 hover:text-white">Return home</Link>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
    <span className="sr-only">Next destination: {next}</span>
  </>;
}
