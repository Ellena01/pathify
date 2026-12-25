'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2 } from 'lucide-react';
import { createOptionalClient } from '@/utils/supabase/client';
import { resolvePostAuthPath } from '@/lib/universe';
import { friendlyAuthError } from '@/lib/auth/browser';
import { AuthShell, AUTH_BUTTON, AUTH_INPUT, AUTH_LINK } from '@/components/auth/AuthShell';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const supabase = createOptionalClient();

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null); setInfoMsg(null);
    if (!supabase) return setErrorMsg('Authentication is not configured for this deployment. Contact the administrator.');
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) { setErrorMsg(friendlyAuthError(error, 'Sign-in could not be completed. Please try again.')); return; }
      const profileResponse = await fetch('/api/profile', { cache: 'no-store' });
      const profileBody = await profileResponse.json().catch(() => ({}));
      if (profileResponse.status === 404) {
        window.location.assign('/onboarding');
        return;
      }
      if (!profileResponse.ok || !profileBody.profile) {
        window.location.assign('/auth/error?code=profile_unavailable');
        return;
      }
      const profile = profileBody.profile as { account_type?: string; onboarding_completed?: boolean };
      const rawNext = new URLSearchParams(window.location.search).get('next');
      window.location.assign(resolvePostAuthPath({ next: rawNext, accountType: profile.account_type, onboardingCompleted: profile.onboarding_completed }));
    } catch (error) {
      setErrorMsg(friendlyAuthError(error, 'Your sign-in could not be completed right now. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const resendConfirmation = async () => {
    if (!supabase || !email.trim()) { setErrorMsg('Enter your email address first.'); return; }
    setResending(true); setErrorMsg(null); setInfoMsg(null);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
      if (error) throw error;
      setInfoMsg('If this address has an unconfirmed account, a new confirmation link will arrive shortly.');
    } catch (error) { setErrorMsg(friendlyAuthError(error, 'The confirmation email could not be requested.')); }
    finally { setResending(false); }
  };

  return (
    <AuthShell title="Welcome back." description="Sign in to see your matches, saved opportunities, application tracker and Passport." footer={<>New to Pathify? <Link href="/signup" className={AUTH_LINK}>Create an account</Link></>}>
      <form onSubmit={handleLogin} className="mt-7 space-y-5">
        <div><label htmlFor="email" className="block text-sm font-medium">Email address</label><input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={AUTH_INPUT} placeholder="you@example.com" /></div>
        <div><div className="flex items-center justify-between"><label htmlFor="password" className="block text-sm font-medium">Password</label><Link href="/auth/forgot-password" className={`text-xs ${AUTH_LINK}`}>Forgot password?</Link></div><input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={AUTH_INPUT} placeholder="Your password" /></div>
        {errorMsg && <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm leading-relaxed text-red-300">{errorMsg}</p>}
        {infoMsg && <p role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm leading-relaxed text-emerald-300">{infoMsg}</p>}
        <button type="submit" disabled={loading} className={AUTH_BUTTON}>{loading ? <><Loader2 className="h-4 w-4 animate-spin" />Signing you in…</> : <>Log in<ArrowRight className="h-4 w-4" /></>}</button>
        <button type="button" onClick={() => void resendConfirmation()} disabled={resending || !email.trim()} className="w-full text-xs text-zinc-400 underline-offset-4 hover:text-zinc-200 hover:underline disabled:opacity-50">{resending ? 'Requesting confirmation…' : 'Resend confirmation email'}</button>
      </form>
    </AuthShell>
  );
}
