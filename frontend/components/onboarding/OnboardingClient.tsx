'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Loader2, X } from 'lucide-react';
import { useUserStore } from '@/app/store';
import type { CanonicalPassport } from '@/app/types/passport';
import { apiRequest } from '@/lib/client-api';
import { homeFor, type AccountType } from '@/lib/universe';
import { ORG_FOCUS_AREAS, ORG_GEOS } from '@/lib/org-options';

const input = 'mt-1.5 h-11 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-violet-400/50';
const popularSkills = ['React', 'TypeScript', 'Next.js', 'Python', 'Node.js', 'PostgreSQL', 'Machine Learning', 'Data Analysis', 'DevOps', 'UI/UX Design', 'Figma', 'Product Management'];
const countries = ['Nigeria', 'Kenya', 'Ghana', 'Rwanda', 'South Africa', 'Ethiopia', 'Egypt', 'Morocco', 'Senegal', 'Uganda', 'Tanzania', 'Cameroon', 'Zambia', 'Zimbabwe', 'Global / Remote'];
const domains = ['Software Engineering', 'Frontend Development', 'Backend Development', 'Mobile Development', 'Data Science', 'Machine Learning', 'DevOps & Cloud', 'Cybersecurity', 'UI/UX Design', 'Product Management'];
const goals = ['Remote Job', 'Internship', 'Fellowship', 'Hackathon', 'Startup Funding', 'Scholarship', 'Open Source', 'Mentorship'];
const levels = ['student', 'entry', 'junior', 'mid', 'senior', 'expert', 'lead'];

function Chips({ values, selected, onToggle }: { values: readonly string[]; selected: string[]; onToggle: (value: string) => void }) {
  return <div className="mt-3 flex flex-wrap gap-2">{values.map((value) => <button type="button" key={value} onClick={() => onToggle(value)} aria-pressed={selected.includes(value)} className={`rounded-full border px-3 py-2 text-xs ${selected.includes(value) ? 'border-violet-400/50 bg-violet-500/20 text-white' : 'border-white/10 text-zinc-400'}`}>{value}</button>)}</div>;
}

export function OnboardingClient({ initialProfile }: { initialProfile: Partial<CanonicalPassport> }) {
  const router = useRouter();
  useState(() => { useUserStore.getState().hydrate(initialProfile); return true; });
  const isOrg = initialProfile.account_type === 'organization' || initialProfile.account_type === 'investor';
  const total = isOrg ? 4 : 5;
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [name, setName] = useState(initialProfile.name ?? '');
  const [role, setRole] = useState(initialProfile.role ?? '');
  const [country, setCountry] = useState(initialProfile.country ?? '');
  const [skills, setSkills] = useState<string[]>(initialProfile.skills ?? []);
  const [skillInput, setSkillInput] = useState('');
  const [experience, setExperience] = useState(initialProfile.metadata?.experience_level ?? '');
  const [selectedGoals, setSelectedGoals] = useState<string[]>(initialProfile.goals ?? []);
  const [orgName, setOrgName] = useState(initialProfile.org_name ?? '');
  const [orgWebsite, setOrgWebsite] = useState(initialProfile.org_website ?? '');
  const [orgFocus, setOrgFocus] = useState<string[]>(initialProfile.org_focus ?? []);
  const [orgSkills, setOrgSkills] = useState<string[]>(initialProfile.org_skills ?? []);
  const [orgGeo, setOrgGeo] = useState<string[]>(initialProfile.org_geo ?? []);
  const toggle = (value: string, list: string[], set: (values: string[]) => void) => set(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const addSkill = () => { const value = skillInput.trim(); if (value && !skills.includes(value) && skills.length < 100) setSkills([...skills, value]); setSkillInput(''); };
  const currentPatch = (): Record<string, unknown> => isOrg
    ? { ...(step === 1 ? { name, org_name: orgName, org_website: orgWebsite || null } : {}), ...(step === 2 ? { org_focus: orgFocus } : {}), ...(step === 3 ? { org_skills: orgSkills } : {}), ...(step === 4 ? { org_geo: orgGeo } : {}) }
    : { ...(step === 1 ? { name, role, country } : {}), ...(step === 2 ? { skills } : {}), ...(step === 3 ? { metadata: { experience_level: experience || undefined } } : {}), ...(step === 4 ? { goals: selectedGoals } : {}), ...(step === 5 ? { country } : {}) };
  const valid = isOrg
    ? step === 1 ? Boolean(name.trim() && orgName.trim()) : step === 2 ? orgFocus.length > 0 : step === 3 ? orgSkills.length > 0 : orgGeo.length > 0
    : step === 1 ? Boolean(name.trim() && role.trim() && country) : step === 2 ? skills.length > 0 : step === 3 ? Boolean(experience) : step === 4 ? selectedGoals.length > 0 : Boolean(country);
  const advance = async () => {
    if (!valid || busy) return; setBusy(true); setError(''); setWarning('');
    try {
      const finishing = step === total;
      const patch = { ...currentPatch(), ...(finishing ? { onboarding_completed: true } : {}) };
      const body = await apiRequest<{ profile: Partial<CanonicalPassport> }>('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      useUserStore.getState().hydrate(body.profile);
      if (!finishing) { setStep(step + 1); return; }
      const warnings: string[] = [];
      if (!isOrg) {
        try { await apiRequest('/api/passport'); } catch (cause) { warnings.push(cause instanceof Error ? `Passport: ${cause.message}` : 'Passport could not be issued.'); }
        try { await apiRequest('/api/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ limit: 30 }) }); } catch (cause) { warnings.push(cause instanceof Error ? `Initial matching: ${cause.message}` : 'Initial matching failed.'); }
      }
      if (warnings.length) { setWarning(`Onboarding was saved. ${warnings.join(' ')} You can retry from your workspace.`); setBusy(false); return; }
      router.replace(homeFor((initialProfile.account_type ?? 'individual') as AccountType)); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Your onboarding changes were not saved.'); }
    finally { setBusy(false); }
  };
  return <main className="min-h-screen bg-zinc-950 px-4 py-8 text-white"><div className="mx-auto max-w-2xl"><div className="flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-violet-400">{isOrg ? 'Organization setup' : 'Talent setup'}</p><h1 className="mt-2 text-3xl font-semibold">Complete your profile</h1></div><span className="text-xs text-zinc-500">Step {step} of {total}</span></div><div className="mt-5 h-1 rounded-full bg-white/10"><div className="h-1 rounded-full bg-violet-400" style={{ width: `${step / total * 100}%` }} /></div><section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-6">
    {isOrg && step === 1 && <div className="space-y-4"><h2 className="text-xl font-semibold">Organization identity</h2><label className="block text-xs text-zinc-400">Your name<input className={input} value={name} onChange={(e) => setName(e.target.value)} /></label><label className="block text-xs text-zinc-400">Organization or fund name<input className={input} value={orgName} onChange={(e) => setOrgName(e.target.value)} /></label><label className="block text-xs text-zinc-400">Website (optional)<input type="url" className={input} value={orgWebsite} onChange={(e) => setOrgWebsite(e.target.value)} placeholder="https://…" /></label></div>}
    {isOrg && step === 2 && <div><h2 className="text-xl font-semibold">Focus areas</h2><Chips values={ORG_FOCUS_AREAS} selected={orgFocus} onToggle={(value) => toggle(value, orgFocus, setOrgFocus)} /></div>}
    {isOrg && step === 3 && <div><h2 className="text-xl font-semibold">Skills you seek</h2><Chips values={popularSkills} selected={orgSkills} onToggle={(value) => toggle(value, orgSkills, setOrgSkills)} /></div>}
    {isOrg && step === 4 && <div><h2 className="text-xl font-semibold">Hiring geographies</h2><Chips values={ORG_GEOS} selected={orgGeo} onToggle={(value) => toggle(value, orgGeo, setOrgGeo)} /></div>}
    {!isOrg && step === 1 && <div className="space-y-4"><h2 className="text-xl font-semibold">Your identity</h2><label className="block text-xs text-zinc-400">Full name<input className={input} value={name} onChange={(e) => setName(e.target.value)} /></label><label className="block text-xs text-zinc-400">Professional headline<input className={input} value={role} onChange={(e) => setRole(e.target.value)} /></label><Chips values={domains} selected={role ? [role] : []} onToggle={setRole} /><label className="block text-xs text-zinc-400">Country<select className={input} value={country} onChange={(e) => setCountry(e.target.value)}><option value="">Choose a country</option>{countries.map((item) => <option key={item}>{item}</option>)}</select></label></div>}
    {!isOrg && step === 2 && <div><h2 className="text-xl font-semibold">Self-reported skills</h2><p className="mt-2 text-sm text-zinc-400">These are not verified credentials. Use skills you can support.</p><div className="mt-3 flex gap-2"><input aria-label="New skill" className={`${input} mt-0`} value={skillInput} onChange={(e) => setSkillInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} /><button type="button" onClick={addSkill} className="rounded-lg bg-violet-500 px-4 text-sm">Add</button></div><div className="mt-3 flex flex-wrap gap-2">{skills.map((skill) => <button type="button" key={skill} onClick={() => setSkills(skills.filter((item) => item !== skill))} className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-3 py-1 text-xs text-violet-200">{skill}<X className="h-3 w-3" /></button>)}</div><Chips values={popularSkills.filter((skill) => !skills.includes(skill))} selected={[]} onToggle={(skill) => setSkills([...skills, skill])} /></div>}
    {!isOrg && step === 3 && <div><h2 className="text-xl font-semibold">Experience level</h2><div className="mt-4 grid gap-2 sm:grid-cols-2">{levels.map((level) => <button type="button" key={level} onClick={() => setExperience(level)} className={`rounded-lg border p-3 text-left text-sm capitalize ${experience === level ? 'border-violet-400/50 bg-violet-500/15' : 'border-white/10 text-zinc-400'}`}>{level}</button>)}</div></div>}
    {!isOrg && step === 4 && <div><h2 className="text-xl font-semibold">Opportunity goals</h2><Chips values={goals} selected={selectedGoals} onToggle={(value) => toggle(value, selectedGoals, setSelectedGoals)} /></div>}
    {!isOrg && step === 5 && <div><h2 className="text-xl font-semibold">Confirm your country</h2><p className="mt-2 text-sm text-zinc-400">Country is required for matching. Remote suitability is assessed separately and is not automatically guaranteed.</p><select className={input} value={country} onChange={(e) => setCountry(e.target.value)}><option value="">Choose a country</option>{countries.map((item) => <option key={item}>{item}</option>)}</select><div className="mt-4 rounded-lg border border-white/10 p-4 text-sm text-zinc-300">{name} · {role} · {skills.length} skills · {selectedGoals.length} goals</div></div>}
    {error && <p role="alert" className="mt-4 rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}{warning && <div role="status" className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-sm text-amber-200"><p>{warning}</p><button onClick={() => { router.replace(homeFor((initialProfile.account_type ?? 'individual') as AccountType)); router.refresh(); }} className="mt-3 underline">Open workspace</button></div>}
    <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-4"><button type="button" disabled={step === 1 || busy} onClick={() => setStep(step - 1)} className="inline-flex items-center gap-1 text-sm text-zinc-400 disabled:opacity-30"><ArrowLeft className="h-4 w-4" />Back</button><button type="button" disabled={!valid || busy || Boolean(warning)} onClick={() => void advance()} className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2 text-sm font-medium disabled:opacity-40">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : step === total ? <Check className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}{busy ? 'Saving…' : step === total ? 'Complete onboarding' : 'Save and continue'}</button></div>
  </section></div></main>;
}
