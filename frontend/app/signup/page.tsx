'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Loader2, User } from 'lucide-react';
import { useBrowserSupabase } from '@/lib/auth/use-browser-client';
import { authRedirectUrl, friendlyAuthError } from '@/lib/auth/browser';
import { AuthShell, AUTH_BUTTON, AUTH_INPUT, AUTH_LINK } from '@/components/auth/AuthShell';

const COUNTRIES = ['Nigeria','Kenya','Ghana','Rwanda','South Africa','Ethiopia','Egypt','Morocco','Senegal','Uganda','Tanzania','Cameroon','Zambia','Zimbabwe','Botswana','Benin','Global / Remote'];
type Role = 'individual' | 'organization';

export default function SignupPage() {
  const [step, setStep] = useState<1 | 2>(1);
  const [role, setRole] = useState<Role | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState('Nigeria');
  const [loading, setLoading] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { supabase, configurationMessage } = useBrowserSupabase();

  const handleSignup = async (event: FormEvent) => {
    event.preventDefault(); setErrorMsg(null); setInfoMsg(null);
    if (!role) { setErrorMsg('Choose an account type first.'); setStep(1); return; }
    if (name.trim().length < 2) return setErrorMsg(role === 'organization' ? 'Enter your organization name.' : 'Enter your full name.');
    if (password.length < 8) return setErrorMsg('Use at least 8 characters for your password.');
    if (!supabase) return setErrorMsg(configurationMessage);
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: {
          data: { name: name.trim(), country, account_type: role, ...(role === 'organization' ? { org_name: name.trim() } : {}) },
          emailRedirectTo: authRedirectUrl('/auth/callback', '/onboarding'),
        },
      });
      if (error) { setErrorMsg(friendlyAuthError(error, 'Registration could not be completed. Please try again.')); return; }
      if (data.session) { window.location.assign('/onboarding'); return; }
      setInfoMsg('If email confirmation is required for this project, check your inbox for the confirmation link. If confirmation is disabled, you can sign in now.');
    } catch (error) { setErrorMsg(friendlyAuthError(error, 'Registration could not be completed right now.')); }
    finally { setLoading(false); }
  };

  return (
    <AuthShell title={step === 1 ? 'Who is this account for?' : role === 'organization' ? 'Create your organization account' : 'Create your account'} description={step === 1 ? 'Choose your workspace. Individual accounts receive a private-first Passport; organizations manage consented talent discovery and outreach.' : 'Your profile is stored in your own private Supabase record.'} footer={<>Already have an account? <Link href="/login" className={AUTH_LINK}>Log in</Link></>}>
      {!supabase && <p role="alert" className="mt-5 rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">{configurationMessage}</p>}
      <div className="mt-5 h-1 overflow-hidden rounded-full bg-white/10" aria-label={`Step ${step} of 2`}><div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: step === 1 ? '50%' : '100%' }} /></div>
      {step === 1 ? (
        <div className="mt-6 space-y-3">
          {([{ id: 'individual' as const, title: 'Individual', body: 'Discover opportunities, track applications and build your Passport.', icon: User }, { id: 'organization' as const, title: 'Organization', body: 'Find consented talent and manage connections and outreach.', icon: Building2 }]).map((option) => (
            <button key={option.id} type="button" onClick={() => setRole(option.id)} aria-pressed={role === option.id} className={`flex w-full items-start gap-4 rounded-xl border p-4 text-left transition-colors ${role === option.id ? 'border-violet-500/50 bg-violet-500/10' : 'border-white/10 bg-zinc-950/40 hover:border-violet-500/40'}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 text-violet-300"><option.icon className="h-5 w-5" /></span>
              <span><span className="block font-medium">{option.title}</span><span className="mt-1 block text-sm leading-relaxed text-zinc-400">{option.body}</span></span>
            </button>
          ))}
          <button type="button" disabled={!role} onClick={() => setStep(2)} className={`${AUTH_BUTTON} mt-2`}>Continue<ArrowRight className="h-4 w-4" /></button>
        </div>
      ) : (
        <form onSubmit={handleSignup} className="mt-6 space-y-4">
          <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white"><ArrowLeft className="h-4 w-4" />Back</button>
          <div><label htmlFor="name" className="block text-sm font-medium">{role === 'organization' ? 'Organization name' : 'Full name'}</label><input id="name" required minLength={2} maxLength={160} autoComplete={role === 'organization' ? 'organization' : 'name'} value={name} onChange={(e) => setName(e.target.value)} className={AUTH_INPUT} /></div>
          <div><label htmlFor="country" className="block text-sm font-medium">Country</label><select id="country" value={country} onChange={(e) => setCountry(e.target.value)} className={AUTH_INPUT}>{COUNTRIES.map((item) => <option key={item} className="bg-zinc-950">{item}</option>)}</select></div>
          <div><label htmlFor="email" className="block text-sm font-medium">Email address</label><input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={AUTH_INPUT} /></div>
          <div><label htmlFor="password" className="block text-sm font-medium">Password</label><input id="password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={AUTH_INPUT} /><p className="mt-1.5 text-xs text-zinc-500">Use at least 8 characters. Confirmation depends on the Supabase project settings.</p></div>
          {errorMsg && <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{errorMsg}</p>}
          {infoMsg && <div role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm leading-relaxed text-emerald-200"><CheckCircle2 className="mb-1 h-5 w-5" />{infoMsg}<Link href="/login" className={`mt-2 block ${AUTH_LINK}`}>Go to sign in</Link></div>}
          <button type="submit" disabled={loading || Boolean(infoMsg)} className={AUTH_BUTTON}>{loading ? <><Loader2 className="h-4 w-4 animate-spin" />Creating account…</> : <>Create account<ArrowRight className="h-4 w-4" /></>}</button>
        </form>
      )}
    </AuthShell>
  );
}
