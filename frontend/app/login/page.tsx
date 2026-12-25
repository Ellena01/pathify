'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2 } from 'lucide-react';
import { resolvePostAuthPath } from '@/lib/universe';
import { friendlyAuthError, authRedirectUrl } from '@/lib/auth/browser';
import { useBrowserSupabase } from '@/lib/auth/use-browser-client';
import { AuthShell, AUTH_BUTTON, AUTH_INPUT, AUTH_LINK } from '@/components/auth/AuthShell';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const { supabase, configurationMessage } = useBrowserSupabase();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('warning') === 'revocation_unconfirmed') setInfoMsg('You are signed out on this device. The authentication service could not confirm remote session revocation.');
      else if (params.get('reason') === 'signed_out') setInfoMsg('You have been signed out securely.');
      else if (params.get('error') === 'session_required') setInfoMsg('Sign in to continue to your dashboard.');
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null); setInfoMsg(null);
    if (!supabase) return setErrorMsg(configurationMessage);
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) { setErrorMsg(friendlyAuthError(error, 'Sign-in could not be completed. Please try again.')); return; }
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      let profileResponse: Response;
      try {
        profileResponse = await fetch('/api/profile', { cache: 'no-store', signal: controller.signal });
      } finally { window.clearTimeout(timeout); }
      const profileBody = await profileResponse.json().catch(() => ({}));
      if (profileResponse.status === 404) {
        window.location.assign('/auth/error?code=profile_missing');
        return;
      }
      if (profileResponse.status === 401) {
        setErrorMsg('Sign-in succeeded, but the session could not be saved. Check that cookies are enabled and try again.');
        return;
      }
      if (!profileResponse.ok || !profileBody.profile) {
        const detail = typeof profileBody.error === 'string' ? ` ${profileBody.error}` : '';
        setErrorMsg(`Your account is signed in, but the profile could not be loaded.${detail}`);
        return;
      }
      const profile = profileBody.profile as { account_type?: string; onboarding_completed?: boolean };
      const rawNext = new URLSearchParams(window.location.search).get('next');
      window.location.assign(resolvePostAuthPath({ next: rawNext, accountType: profile.account_type, onboardingCompleted: profile.onboarding_completed }));
    } catch (error) {
      setErrorMsg(friendlyAuthError(error, 'Your sign-in could not be completed right now. Please try again.'));
    } finally { setLoading(false); }
  };

  const resendConfirmation = async () => {
    if (!supabase) return setErrorMsg(configurationMessage);
    if (!email.trim()) return setErrorMsg('Enter your email address first.');
    setResending(true); setErrorMsg(null); setInfoMsg(null);
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: authRedirectUrl('/auth/callback', '/onboarding') } });
      if (error) throw error;
      setInfoMsg('If this address has an unconfirmed account, a new confirmation link will arrive shortly.');
    } catch (error) { setErrorMsg(friendlyAuthError(error, 'The confirmation email could not be requested.')); }
    finally { setResending(false); }
  };

  return (
    <AuthShell title="Welcome back." description="Sign in to see your matches, saved opportunities, application tracker and Passport." footer={<>New to Pathify? <Link href="/signup" className={AUTH_LINK}>Create an account</Link></>}>
      <form onSubmit={handleLogin} className="mt-7 space-y-5">
        {!supabase && <p role="alert" className="rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">{configurationMessage}</p>}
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
