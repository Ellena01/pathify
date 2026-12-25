'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Loader2, LockKeyhole } from 'lucide-react';
import { useBrowserSupabase } from '@/lib/auth/use-browser-client';
import { friendlyAuthError } from '@/lib/auth/browser';
import { AuthShell, AUTH_BUTTON, AUTH_INPUT, AUTH_LINK } from '@/components/auth/AuthShell';

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const { supabase, configurationMessage } = useBrowserSupabase();

  useEffect(() => {
    let active = true;
    async function check() {
      if (!supabase) { setError(configurationMessage ?? 'Password reset is not configured for this deployment.'); setReady(true); return; }
      try {
        const { data, error: sessionError } = await supabase.auth.getUser();
        if (sessionError) throw sessionError;
        if (active) setHasSession(Boolean(data.user));
      } catch (cause) { if (active) setError(friendlyAuthError(cause, 'The reset session could not be verified.')); }
      finally { if (active) setReady(true); }
    }
    void check();
    return () => { active = false; };
  }, [supabase, configurationMessage]);

  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (!supabase) return;
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The passwords do not match.');
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      await supabase.auth.signOut({ scope: 'local' });
      setComplete(true);
    } catch (cause) { setError(friendlyAuthError(cause, 'Your password could not be updated.')); }
    finally { setLoading(false); }
  }

  if (!ready) return <AuthShell title="Checking your reset link" description="Verifying the secure reset session."><div className="mt-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-violet-400" /></div></AuthShell>;
  if (complete) return <AuthShell title="Password updated" description="Your new password is active. You can now sign in with it."><Link href="/login" className={`${AUTH_BUTTON} mt-7`}>Continue to sign in</Link></AuthShell>;
  if (!hasSession) return <AuthShell title="Reset link unavailable" description="Open the latest password-reset link from your email, or request a new one."><Link href="/auth/forgot-password" className={`${AUTH_BUTTON} mt-7`}>Request a new link</Link><p role="alert" className="mt-4 text-sm text-red-300">{error}</p></AuthShell>;

  return <AuthShell title="Choose a new password" description="Your reset link was verified. Set a password of at least 8 characters.">
    <form onSubmit={submit} className="mt-7 space-y-4">
      <div><label htmlFor="new-password" className="block text-sm font-medium">New password</label><input id="new-password" type="password" minLength={8} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={AUTH_INPUT} /></div>
      <div><label htmlFor="confirm-password" className="block text-sm font-medium">Confirm password</label><input id="confirm-password" type="password" minLength={8} required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={AUTH_INPUT} /></div>
      {error && <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      <button disabled={loading} className={AUTH_BUTTON}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}{loading ? 'Updating…' : 'Update password'}</button>
      <p className="text-center text-xs text-zinc-500">Wrong account? <Link href="/login" className={AUTH_LINK}>Return to sign in</Link></p>
    </form>
  </AuthShell>;
}
