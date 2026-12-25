'use client';

import { useState } from 'react';
import { LockKeyhole, LogOut, ShieldCheck } from 'lucide-react';
import { createOptionalClient } from '@/utils/supabase/client';
import { signOutBrowser, signedOutLoginPath } from '@/lib/auth/sign-out';
import { friendlyAuthError } from '@/lib/auth/browser';
import { ProfileEditor } from '@/components/profile/ProfileEditor';

export default function SettingsPage() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityMessage, setSecurityMessage] = useState('');
  const [securityError, setSecurityError] = useState('');
  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault(); setSecurityMessage(''); setSecurityError('');
    if (password.length < 8) { setSecurityError('Use a password with at least 8 characters.'); return; }
    if (password !== confirm) { setSecurityError('The passwords do not match.'); return; }
    setSecurityBusy(true);
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      // Supabase browser methods do not accept an AbortSignal. A local bounded
      // wrapper stops waiting honestly and never claims success on a timeout.
      const supabase = createOptionalClient();
      if (!supabase) throw new Error('Authentication is not configured for this deployment.');
      const result = await Promise.race([supabase.auth.updateUser({ password }), new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('The password update timed out and has not been confirmed.'))))]);
      if (result.error) throw result.error;
      setPassword(''); setConfirm(''); setSecurityMessage('Your password was updated.');
    } catch (cause) { setSecurityError(friendlyAuthError(cause, 'Your password could not be updated.')); }
    finally { clearTimeout(timeout); setSecurityBusy(false); }
  };
  const signOut = async () => {
    setSecurityBusy(true); setSecurityError('');
    try {
      const result = await signOutBrowser('global');
      window.location.assign(signedOutLoginPath(result));
    } catch (cause) { setSecurityError(friendlyAuthError(cause, 'Sign out could not be completed.')); setSecurityBusy(false); }
  };
  return <div className="mx-auto max-w-5xl space-y-8 pb-16">
    <header><p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-400">Account settings</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Profile and security</h1><p className="mt-2 text-sm text-zinc-400">Manage the information used for matching and the security of your account.</p></header>
    <ProfileEditor />
    <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-violet-400" /><h2 className="font-semibold">Account security</h2></div>
      <form onSubmit={(event) => void changePassword(event)} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-zinc-400">New password<input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white" /></label>
        <label className="text-xs text-zinc-400">Confirm new password<input type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white" /></label>
        <button disabled={securityBusy} className="inline-flex w-fit items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm disabled:opacity-50"><LockKeyhole className="h-4 w-4" />Update password</button>
      </form>
      <div className="mt-5 flex flex-wrap items-center gap-3"><button type="button" disabled={securityBusy} onClick={() => void signOut()} className="inline-flex items-center gap-2 rounded-lg border border-rose-400/20 px-4 py-2 text-sm text-rose-200 disabled:opacity-50"><LogOut className="h-4 w-4" />Sign out all sessions</button></div>
      {securityError && <p role="alert" className="mt-3 text-sm text-red-300">{securityError}</p>}{securityMessage && <p role="status" className="mt-3 text-sm text-emerald-300">{securityMessage}</p>}
      <p className="mt-4 text-xs text-zinc-500">Email changes and account deletion require a verified support workflow; they are intentionally not presented as unsafe one-click actions.</p>
    </section>
  </div>;
}
