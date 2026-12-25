'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Loader2, Mail } from 'lucide-react';
import { useBrowserSupabase } from '@/lib/auth/use-browser-client';
import { authRedirectUrl, friendlyAuthError } from '@/lib/auth/browser';
import { AuthShell, AUTH_BUTTON, AUTH_INPUT, AUTH_LINK } from '@/components/auth/AuthShell';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { supabase, configurationMessage } = useBrowserSupabase();

  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setMessage('');
    if (!supabase) return setError(configurationMessage ?? 'Password reset is not configured for this deployment.');
    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirectUrl('/auth/callback', '/auth/reset-password') });
      if (resetError) throw resetError;
      setMessage('If an account exists for this email, a password-reset link will arrive shortly. The link expires according to your Supabase project policy.');
    } catch (cause) { setError(friendlyAuthError(cause, 'The reset email could not be requested.')); }
    finally { setLoading(false); }
  }

  return <AuthShell title="Reset your password" description="Enter your account email. We will send a reset link if an account exists; this response does not reveal whether an email is registered." footer={<Link href="/login" className={AUTH_LINK}>Back to sign in</Link>}>
    <form onSubmit={submit} className="mt-7 space-y-4">
      {!supabase && <p role="alert" className="rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">{configurationMessage}</p>}
      <div><label htmlFor="reset-email" className="block text-sm font-medium">Email address</label><input id="reset-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={AUTH_INPUT} /></div>
      {error && <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {message && <p role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm leading-relaxed text-emerald-200">{message}</p>}
      <button disabled={loading || !email.trim()} className={AUTH_BUTTON}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}{loading ? 'Requesting…' : 'Send reset link'}</button>
    </form>
  </AuthShell>;
}
