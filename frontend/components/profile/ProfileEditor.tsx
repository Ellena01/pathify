'use client';

import { useState } from 'react';
import { Check, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { useUserStore } from '@/app/store';
import { useProfileAutosave } from '@/app/hooks/useAutosave';
import type { AchievementItem, CertificationItem, ExperienceItem, MilestoneItem, PassportMetadata, ProjectItem } from '@/app/types/passport';

const input = 'mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-violet-400/50';
const textarea = 'mt-1.5 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-violet-400/50';

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><h2 className="font-semibold text-white">{title}</h2>{description && <p className="mt-1 text-xs leading-relaxed text-zinc-400">{description}</p>}<div className="mt-4">{children}</div></section>;
}

export function ProfileEditor() {
  const user = useUserStore();
  const { saveImmediately, status, error } = useProfileAutosave();
  const [draft, setDraft] = useState(() => ({
    name: user.name, role: user.role, country: user.country, skills: [...user.skills], goals: [...user.goals],
    metadata: structuredClone(user.metadata ?? {}),
    alert_opt_in: Boolean((user as typeof user & { alert_opt_in?: boolean }).alert_opt_in),
    alert_threshold: Number((user as typeof user & { alert_threshold?: number }).alert_threshold ?? 70),
  }));
  const [newSkill, setNewSkill] = useState('');
  const [newGoal, setNewGoal] = useState('');
  const [saved, setSaved] = useState(false);
  const metadata = draft.metadata;
  const dirty = () => setSaved(false);
  const updateMetadata = (patch: Partial<PassportMetadata>) => { dirty(); setDraft((current) => ({ ...current, metadata: { ...current.metadata, ...patch } })); };
  const updateEducation = (key: keyof NonNullable<PassportMetadata['education']>, value: string) => updateMetadata({ education: { ...(metadata.education ?? {}), [key]: value } });
  const updatePreferences = (key: keyof NonNullable<PassportMetadata['preferences']>, value: string[]) => updateMetadata({ preferences: { ...(metadata.preferences ?? {}), [key]: value } });
  const addString = (kind: 'skills' | 'goals', value: string, clear: () => void) => { const item = value.trim(); if (!item || draft[kind].includes(item)) return; dirty(); setDraft((current) => ({ ...current, [kind]: [...current[kind], item] })); clear(); };
  const save = async () => {
    dirty();
    const ok = await saveImmediately({ name: draft.name, role: draft.role, country: draft.country, skills: draft.skills, goals: draft.goals, metadata: draft.metadata, alert_opt_in: draft.alert_opt_in, alert_threshold: draft.alert_threshold });
    if (ok) setSaved(true);
  };
  const id = () => crypto.randomUUID();

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <p className="max-w-2xl text-sm text-zinc-400">Changes are saved only when you choose Save profile. Your entries are self-reported, not verified credentials.</p>
      <button type="button" onClick={() => void save()} disabled={status === 'saving'} className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{status === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}{status === 'saving' ? 'Saving…' : saved ? 'Saved' : 'Save profile'}</button>
    </div>
    {error && <p role="alert" className="rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}

    <Section title="Identity" description="Your name, professional headline and country.">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-zinc-400">Full name<input className={input} value={draft.name} onChange={(e) => { dirty(); setDraft({ ...draft, name: e.target.value }); }} /></label>
        <label className="text-xs text-zinc-400">Professional headline<input className={input} value={draft.role} onChange={(e) => { dirty(); setDraft({ ...draft, role: e.target.value }); }} /></label>
        <label className="text-xs text-zinc-400">Country<select className={input} value={draft.country} onChange={(e) => { dirty(); setDraft({ ...draft, country: e.target.value }); }}><option value="">Not stated</option>{['Nigeria','Kenya','Ghana','Rwanda','South Africa','Ethiopia','Egypt','Morocco','Senegal','Uganda','Tanzania','Cameroon','Zambia','Zimbabwe','Global / Remote'].map((country) => <option key={country}>{country}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Professional bio<textarea rows={2} className={textarea} value={metadata.bio ?? ''} onChange={(e) => updateMetadata({ bio: e.target.value })} /></label>
      </div>
    </Section>

    <Section title="Skills and goals" description="These drive profile alignment and opportunity recommendations. They remain self-reported.">
      <div className="grid gap-5 sm:grid-cols-2">
        <div><p className="text-xs font-medium text-zinc-300">Skills</p><div className="mt-2 flex gap-2"><input aria-label="New skill" className={input} value={newSkill} onChange={(e) => setNewSkill(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addString('skills', newSkill, () => setNewSkill('')); } }} /><button type="button" aria-label="Add skill" onClick={() => addString('skills', newSkill, () => setNewSkill(''))} className="mt-1.5 rounded-lg border border-white/10 px-3 text-zinc-300"><Plus className="h-4 w-4" /></button></div><div className="mt-2 flex flex-wrap gap-2">{draft.skills.map((skill) => <button type="button" key={skill} onClick={() => { dirty(); setDraft({ ...draft, skills: draft.skills.filter((item) => item !== skill) }); }} className="rounded-full bg-violet-500/15 px-3 py-1 text-xs text-violet-200">{skill} ×</button>)}</div></div>
        <div><p className="text-xs font-medium text-zinc-300">Goals</p><div className="mt-2 flex gap-2"><input aria-label="New goal" className={input} value={newGoal} onChange={(e) => setNewGoal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addString('goals', newGoal, () => setNewGoal('')); } }} /><button type="button" aria-label="Add goal" onClick={() => addString('goals', newGoal, () => setNewGoal(''))} className="mt-1.5 rounded-lg border border-white/10 px-3 text-zinc-300"><Plus className="h-4 w-4" /></button></div><div className="mt-2 flex flex-wrap gap-2">{draft.goals.map((goal) => <button type="button" key={goal} onClick={() => { dirty(); setDraft({ ...draft, goals: draft.goals.filter((item) => item !== goal) }); }} className="rounded-full bg-white/[0.05] px-3 py-1 text-xs text-zinc-300">{goal} ×</button>)}</div></div>
      </div>
    </Section>

    <Section title="Education and eligibility inputs" description="Optional self-reported inputs used to compare stated requirements. Pathify does not independently verify these facts.">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-zinc-400">Institution<input className={input} value={metadata.education?.institution ?? ''} onChange={(e) => updateEducation('institution', e.target.value)} /></label>
        <label className="text-xs text-zinc-400">Program<input className={input} value={metadata.education?.program ?? ''} onChange={(e) => updateEducation('program', e.target.value)} /></label>
        <label className="text-xs text-zinc-400">Field of study<input className={input} value={metadata.education?.field ?? ''} onChange={(e) => updateEducation('field', e.target.value)} /></label>
        <label className="text-xs text-zinc-400">Education level<select className={input} value={metadata.education?.level ?? ''} onChange={(e) => updateEducation('level', e.target.value)}><option value="">Not stated</option>{['Secondary','Diploma','Bachelor','Master','Doctorate'].map((level) => <option key={level}>{level}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Graduation year or present<input className={input} value={metadata.education?.graduationYear ?? ''} onChange={(e) => updateEducation('graduationYear', e.target.value)} /></label>
        <label className="text-xs text-zinc-400">Academic level<input className={input} value={metadata.academic_level ?? ''} onChange={(e) => updateMetadata({ academic_level: e.target.value })} /></label>
        <label className="text-xs text-zinc-400">Nationality<input className={input} value={metadata.nationality ?? ''} onChange={(e) => updateMetadata({ nationality: e.target.value })} /></label>
        <label className="text-xs text-zinc-400">Residency<input className={input} value={metadata.residency ?? ''} onChange={(e) => updateMetadata({ residency: e.target.value })} /></label>
        <label className="text-xs text-zinc-400">Age (optional)<input type="number" min={13} max={120} className={input} value={metadata.age ?? ''} onChange={(e) => updateMetadata({ age: e.target.value ? Number(e.target.value) : null })} /></label>
        <label className="text-xs text-zinc-400">Experience level<select className={input} value={metadata.experience_level ?? ''} onChange={(e) => updateMetadata({ experience_level: e.target.value || undefined })}><option value="">Not stated</option>{['student','entry','junior','mid','senior','expert','lead'].map((level) => <option key={level}>{level}</option>)}</select></label>
        <label className="flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" checked={Boolean(metadata.funding_required)} onChange={(e) => updateMetadata({ funding_required: e.target.checked })} />I require funding support</label>
      </div>
    </Section>

    <Section title="Experience" description="Add real work history. Dates are validated by the server.">
      <div className="space-y-3">{(metadata.experience ?? []).map((item, index) => <div key={item.id} className="grid gap-3 rounded-xl border border-white/10 p-3 sm:grid-cols-2">
        <input aria-label={`Experience ${index + 1} title`} className={input} placeholder="Title" value={item.title} onChange={(e) => updateMetadata({ experience: (metadata.experience ?? []).map((row) => row.id === item.id ? { ...row, title: e.target.value } : row) })} />
        <input aria-label={`Experience ${index + 1} organization`} className={input} placeholder="Organization" value={item.company} onChange={(e) => updateMetadata({ experience: (metadata.experience ?? []).map((row) => row.id === item.id ? { ...row, company: e.target.value } : row) })} />
        <input aria-label={`Experience ${index + 1} start date`} type="date" className={input} value={item.startDate} onChange={(e) => updateMetadata({ experience: (metadata.experience ?? []).map((row) => row.id === item.id ? { ...row, startDate: e.target.value } : row) })} />
        <input aria-label={`Experience ${index + 1} end date`} type="date" disabled={item.current} className={input} value={item.endDate} onChange={(e) => updateMetadata({ experience: (metadata.experience ?? []).map((row) => row.id === item.id ? { ...row, endDate: e.target.value } : row) })} />
        <label className="flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" checked={item.current} onChange={(e) => updateMetadata({ experience: (metadata.experience ?? []).map((row) => row.id === item.id ? { ...row, current: e.target.checked } : row) })} />Current role</label>
        <button type="button" onClick={() => updateMetadata({ experience: (metadata.experience ?? []).filter((row) => row.id !== item.id) })} className="inline-flex items-center gap-1 text-xs text-rose-300"><Trash2 className="h-3 w-3" />Remove</button>
        <textarea aria-label={`Experience ${index + 1} description`} rows={2} className={`${textarea} sm:col-span-2`} placeholder="Description" value={item.description} onChange={(e) => updateMetadata({ experience: (metadata.experience ?? []).map((row) => row.id === item.id ? { ...row, description: e.target.value } : row) })} />
      </div>)}</div>
      <button type="button" onClick={() => { const item: ExperienceItem = { id: id(), title: '', company: '', startDate: '', endDate: '', current: false, description: '' }; updateMetadata({ experience: [...(metadata.experience ?? []), item] }); }} className="mt-3 inline-flex items-center gap-1 text-xs text-violet-300"><Plus className="h-3 w-3" />Add experience</button>
    </Section>

    <Section title="Projects, certifications, achievements and milestones" description="Only include accurate information you can support. Pathify labels these entries self-reported.">
      <div className="space-y-5">
        <EditableProjects items={metadata.projects ?? []} onChange={(items) => updateMetadata({ projects: items })} />
        <EditableCertifications items={metadata.certifications ?? []} onChange={(items) => updateMetadata({ certifications: items })} />
        <EditableAchievements items={metadata.achievements ?? []} onChange={(items) => updateMetadata({ achievements: items })} />
        <EditableMilestones items={metadata.milestones ?? []} onChange={(items) => updateMetadata({ milestones: items })} />
      </div>
    </Section>

    <Section title="Opportunity preferences and notifications" description="Preferences affect recommendations; alerts require the configured email service.">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-zinc-400">Preferred locations (comma separated)<input className={input} value={(metadata.preferences?.locations ?? []).join(', ')} onChange={(e) => updatePreferences('locations', e.target.value.split(',').map((item) => item.trim()).filter(Boolean))} /></label>
        <label className="text-xs text-zinc-400">Opportunity types (comma separated values)<input className={input} value={(metadata.preferences?.opportunityTypes ?? []).join(', ')} onChange={(e) => updatePreferences('opportunityTypes', e.target.value.split(',').map((item) => item.trim()).filter(Boolean))} /></label>
        <label className="flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" checked={draft.alert_opt_in} onChange={(e) => { dirty(); setDraft({ ...draft, alert_opt_in: e.target.checked }); }} />Email opportunity alerts</label>
        <label className="text-xs text-zinc-400">Minimum alert score: {draft.alert_threshold}<input type="range" min={0} max={100} step={5} value={draft.alert_threshold} onChange={(e) => { dirty(); setDraft({ ...draft, alert_threshold: Number(e.target.value) }); }} className="mt-3 w-full accent-violet-500" /></label>
      </div>
    </Section>
  </div>;
}

function EditableProjects({ items, onChange }: { items: ProjectItem[]; onChange: (items: ProjectItem[]) => void }) {
  const add = () => onChange([...items, { id: crypto.randomUUID(), name: '', description: '', url: '', skills: [] }]);
  return <div><div className="flex items-center justify-between"><h3 className="text-sm font-medium">Projects</h3><button type="button" onClick={add} className="text-xs text-violet-300">Add project</button></div><div className="mt-2 space-y-2">{items.map((item) => <div key={item.id} className="grid gap-2 rounded-lg border border-white/10 p-3 sm:grid-cols-2"><input aria-label="Project name" className={input} placeholder="Project name" value={item.name} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, name: e.target.value } : row))} /><input aria-label="Project URL" className={input} placeholder="https://…" value={item.url ?? ''} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, url: e.target.value } : row))} /><input aria-label="Project skills" className={input} placeholder="Skills, comma separated" value={item.skills.join(', ')} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, skills: e.target.value.split(',').map((value) => value.trim()).filter(Boolean) } : row))} /><button type="button" onClick={() => onChange(items.filter((row) => row.id !== item.id))} className="text-left text-xs text-rose-300">Remove</button><textarea aria-label="Project description" className={textarea} placeholder="Description" value={item.description} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, description: e.target.value } : row))} /></div>)}</div></div>;
}
function EditableCertifications({ items, onChange }: { items: CertificationItem[]; onChange: (items: CertificationItem[]) => void }) {
  return <div><div className="flex items-center justify-between"><h3 className="text-sm font-medium">Certifications</h3><button type="button" onClick={() => onChange([...items, { id: crypto.randomUUID(), name: '', issuer: '', year: '' }])} className="text-xs text-violet-300">Add certification</button></div><div className="mt-2 space-y-2">{items.map((item) => <div key={item.id} className="grid gap-2 rounded-lg border border-white/10 p-3 sm:grid-cols-3"><input aria-label="Certification name" className={input} placeholder="Name" value={item.name} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, name: e.target.value } : row))} /><input aria-label="Certification issuer" className={input} placeholder="Issuer" value={item.issuer} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, issuer: e.target.value } : row))} /><input aria-label="Certification year" className={input} placeholder="Year or present" value={item.year} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, year: e.target.value } : row))} /><button type="button" onClick={() => onChange(items.filter((row) => row.id !== item.id))} className="text-left text-xs text-rose-300">Remove</button></div>)}</div></div>;
}
function EditableAchievements({ items, onChange }: { items: AchievementItem[]; onChange: (items: AchievementItem[]) => void }) {
  return <div><div className="flex items-center justify-between"><h3 className="text-sm font-medium">Achievements</h3><button type="button" onClick={() => onChange([...items, { id: crypto.randomUUID(), title: '', organization: '', date: '', description: '' }])} className="text-xs text-violet-300">Add achievement</button></div><div className="mt-2 space-y-2">{items.map((item) => <div key={item.id} className="grid gap-2 rounded-lg border border-white/10 p-3 sm:grid-cols-2"><input aria-label="Achievement title" className={input} placeholder="Title" value={item.title} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, title: e.target.value } : row))} /><input aria-label="Achievement organization" className={input} placeholder="Organization" value={item.organization ?? ''} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, organization: e.target.value } : row))} /><input aria-label="Achievement date" className={input} type="date" value={item.date ?? ''} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, date: e.target.value } : row))} /><button type="button" onClick={() => onChange(items.filter((row) => row.id !== item.id))} className="text-left text-xs text-rose-300">Remove</button></div>)}</div></div>;
}
function EditableMilestones({ items, onChange }: { items: MilestoneItem[]; onChange: (items: MilestoneItem[]) => void }) {
  return <div><div className="flex items-center justify-between"><h3 className="text-sm font-medium">Milestones</h3><button type="button" onClick={() => onChange([...items, { id: crypto.randomUUID(), title: '', description: '', completed: false }])} className="text-xs text-violet-300">Add milestone</button></div><div className="mt-2 space-y-2">{items.map((item) => <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 p-3"><input aria-label="Milestone completed" type="checkbox" checked={item.completed} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, completed: e.target.checked, completedAt: e.target.checked ? new Date().toISOString() : undefined } : row))} /><input aria-label="Milestone title" className={`${input} flex-1`} placeholder="Milestone" value={item.title} onChange={(e) => onChange(items.map((row) => row.id === item.id ? { ...row, title: e.target.value } : row))} /><button type="button" onClick={() => onChange(items.filter((row) => row.id !== item.id))} className="text-xs text-rose-300">Remove</button></div>)}</div></div>;
}
