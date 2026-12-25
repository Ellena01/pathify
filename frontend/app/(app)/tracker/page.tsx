'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Archive, Calendar, ExternalLink, History, Loader2, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { apiRequest } from '@/lib/client-api';
import { STAGE_META, TRACKER_STAGES, daysUntil, type ApplicationEvent, type TrackedOpportunity, type TrackerStage } from '@/lib/tracker';
import { safeHref } from '@/lib/security';

interface DetailResponse { items: TrackedOpportunity[]; history?: ApplicationEvent[] }
interface Draft { title: string; organization: string; location: string; url: string; stage: TrackerStage; deadline: string; notes: string; next_action: string; priority: 'low' | 'normal' | 'high'; progress: number; applied_at: string }
const emptyDraft: Draft = { title: '', organization: '', location: '', url: '', stage: 'wishlist', deadline: '', notes: '', next_action: '', priority: 'normal', progress: 0, applied_at: '' };
const field = 'mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white outline-none focus:border-violet-400/50';

export default function TrackerPage() {
  const [items, setItems] = useState<TrackedOpportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<TrackerStage | 'all'>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [selected, setSelected] = useState<TrackedOpportunity | null>(null);
  const [history, setHistory] = useState<ApplicationEvent[]>([]);
  const [edit, setEdit] = useState<Draft>(emptyDraft);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const body = await apiRequest<{ items: TrackedOpportunity[] }>('/api/tracker'); setItems(body.items ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Your application tracker could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  const visible = useMemo(() => items.filter((item) => (showArchived ? Boolean(item.archivedAt) : !item.archivedAt) && (filter === 'all' || item.stage === filter)), [items, filter, showArchived]);
  const updateItem = (updated: TrackedOpportunity) => { setItems((old) => old.map((item) => item.id === updated.id ? updated : item)); setSelected((current) => current?.id === updated.id ? updated : current); };
  const changeStage = async (item: TrackedOpportunity, stage: TrackerStage) => {
    if (busy || stage === item.stage) return; setBusy(item.id); setError('');
    try { const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: item.id, stage }) }); updateItem(body.item); setNotice(`Moved to ${STAGE_META[stage].label}.`); if (selected?.id === item.id) void openDetail(item.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The application stage was not changed.'); }
    finally { setBusy(''); }
  };
  const addManual = async (event: React.FormEvent) => {
    event.preventDefault(); if (busy) return; setBusy('new'); setError('');
    try {
      const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manual: true, application_url: draft.url, title: draft.title, organization: draft.organization, location: draft.location, stage: draft.stage, deadline: draft.deadline || null, notes: draft.notes, next_action: draft.next_action, priority: draft.priority, progress: draft.progress, applied_at: draft.applied_at ? new Date(draft.applied_at).toISOString() : null }) });
      setItems((old) => [body.item, ...old]); setAdding(false); setDraft(emptyDraft); setNotice('Manual application saved.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The manual application was not saved.'); }
    finally { setBusy(''); }
  };
  const openDetail = async (id: string) => {
    setBusy(id); setError('');
    try {
      const body = await apiRequest<DetailResponse>(`/api/tracker?id=${encodeURIComponent(id)}`); const item = body.items[0]; if (!item) throw new Error('Application not found.');
      setSelected(item); setHistory(body.history ?? []); setEdit({ title: item.title, organization: item.organization ?? '', location: item.location ?? '', url: item.jobUrl, stage: item.stage, deadline: item.deadline ?? '', notes: item.notes, next_action: item.nextAction ?? '', priority: item.priority, progress: item.progress, applied_at: item.appliedAt?.slice(0, 10) ?? '' });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Application details could not be loaded.'); }
    finally { setBusy(''); }
  };
  const saveDetail = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selected || busy) return; setBusy(selected.id); setError('');
    try {
      const manual = selected.source === 'user_entered';
      const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selected.id, stage: edit.stage, deadline: edit.deadline || null, notes: edit.notes, next_action: edit.next_action, priority: edit.priority, progress: edit.progress, applied_at: edit.applied_at ? new Date(edit.applied_at).toISOString() : null, ...(manual ? { title: edit.title, organization: edit.organization, location: edit.location } : {}) }) });
      updateItem(body.item); setNotice('Application updated.'); await openDetail(selected.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Application changes were not saved.'); }
    finally { setBusy(''); }
  };
  const remove = async (item: TrackedOpportunity) => {
    if (busy || !window.confirm(`Remove “${item.title}” from your tracker? This also removes its history.`)) return;
    setBusy(item.id); setError('');
    try { await apiRequest(`/api/tracker?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' }); setItems((old) => old.filter((row) => row.id !== item.id)); if (selected?.id === item.id) setSelected(null); setNotice('Application removed.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The application was not removed.'); }
    finally { setBusy(''); }
  };
  const toggleArchive = async (item: TrackedOpportunity) => {
    setBusy(item.id); setError('');
    try { const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: item.id, archived: !item.archivedAt }) }); updateItem(body.item); setNotice(item.archivedAt ? 'Application restored.' : 'Application archived.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Archive state was not changed.'); }
    finally { setBusy(''); }
  };
  return <PageHeader eyebrow="Progress" title="Application Tracker" subtitle="Manage saved and manually entered applications. Every change is confirmed by the server.">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-1.5">{(['all', ...TRACKER_STAGES] as const).map((stage) => <button key={stage} onClick={() => setFilter(stage)} className={`rounded-full px-3 py-1.5 text-xs ${filter === stage ? 'bg-violet-500/20 text-violet-200' : 'bg-white/[0.04] text-zinc-400'}`}>{stage === 'all' ? 'All stages' : STAGE_META[stage].label}</button>)}</div><div className="flex gap-2"><button onClick={() => setShowArchived(!showArchived)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs"><Archive className="h-3 w-3" />{showArchived ? 'Show active' : 'Show archived'}</button><button onClick={() => { setAdding(!adding); setError(''); }} className="inline-flex items-center gap-1 rounded-lg bg-violet-500 px-3 py-2 text-xs font-medium"><Plus className="h-3 w-3" />Add application</button></div></div>
    {error && <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200"><span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />{error}</span><button onClick={() => void load()} className="inline-flex items-center gap-1 underline"><RefreshCw className="h-3 w-3" />Retry</button></div>}{notice && <p role="status" className="mb-4 text-sm text-emerald-300">{notice}</p>}
    {adding && <form onSubmit={(event) => void addManual(event)} className="mb-6 grid gap-4 rounded-2xl border border-violet-400/20 bg-white/[0.03] p-5 sm:grid-cols-2"><h2 className="font-semibold sm:col-span-2">Add a manual application</h2><label className="text-xs text-zinc-400">Title<input required maxLength={200} className={field} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label><label className="text-xs text-zinc-400">Organization<input maxLength={160} className={field} value={draft.organization} onChange={(e) => setDraft({ ...draft, organization: e.target.value })} /></label><label className="text-xs text-zinc-400">Application URL<input required type="url" className={field} value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://…" /></label><label className="text-xs text-zinc-400">Location<input maxLength={160} className={field} value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} /></label><label className="text-xs text-zinc-400">Stage<select className={field} value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value as TrackerStage })}>{TRACKER_STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_META[stage].label}</option>)}</select></label><label className="text-xs text-zinc-400">Deadline<input type="date" className={field} value={draft.deadline} onChange={(e) => setDraft({ ...draft, deadline: e.target.value })} /></label><label className="text-xs text-zinc-400 sm:col-span-2">Notes<textarea maxLength={4000} rows={3} className={`${field} h-auto py-2`} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label><div className="flex gap-2 sm:col-span-2"><button disabled={busy === 'new'} className="rounded-lg bg-violet-500 px-4 py-2 text-sm">{busy === 'new' ? 'Saving…' : 'Save application'}</button><button type="button" onClick={() => setAdding(false)} className="rounded-lg border border-white/10 px-4 py-2 text-sm">Cancel</button></div></form>}
    {loading ? <div className="flex items-center gap-2 py-20 text-zinc-400"><Loader2 className="h-5 w-5 animate-spin" />Loading tracker…</div> : visible.length === 0 ? <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center"><h2 className="font-semibold">{showArchived ? 'No archived applications' : 'No applications here'}</h2><p className="mt-2 text-sm text-zinc-400">Save a catalog opportunity or add an application manually.</p><Link href="/opportunities" className="mt-4 inline-block text-sm text-violet-300">Browse opportunities</Link></div> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visible.map((item) => { const days = daysUntil(item.deadline); return <article key={item.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate font-semibold">{item.title}</h2><p className="mt-1 truncate text-xs text-zinc-400">{item.organization || 'Organization not stated'}</p></div><span className={`rounded-full border px-2 py-1 text-[10px] ${STAGE_META[item.stage].accent}`}>{STAGE_META[item.stage].short}</span></div><div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-500">{item.deadline && <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{item.deadline}{days !== null && days < 0 ? ' · passed' : ''}</span>}<span>{item.source === 'user_entered' ? 'Manual entry' : 'Catalog entry'}</span><span>{item.priority} priority</span></div><label className="mt-4 block text-xs text-zinc-500">Stage<select disabled={Boolean(busy)} value={item.stage} onChange={(e) => void changeStage(item, e.target.value as TrackerStage)} className={field}>{TRACKER_STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_META[stage].label}</option>)}</select></label><div className="mt-4 flex flex-wrap items-center gap-3"><button disabled={Boolean(busy)} onClick={() => void openDetail(item.id)} className="inline-flex items-center gap-1 text-xs text-violet-300"><Pencil className="h-3 w-3" />Details & history</button><a target="_blank" rel="noopener noreferrer" href={safeHref(item.jobUrl, '#')} className="inline-flex items-center gap-1 text-xs text-zinc-300">Application<ExternalLink className="h-3 w-3" /></a><button disabled={Boolean(busy)} onClick={() => void toggleArchive(item)} className="inline-flex items-center gap-1 text-xs text-zinc-400"><Archive className="h-3 w-3" />{item.archivedAt ? 'Restore' : 'Archive'}</button><button disabled={Boolean(busy)} onClick={() => void remove(item)} className="inline-flex items-center gap-1 text-xs text-rose-300"><Trash2 className="h-3 w-3" />Remove</button>{busy === item.id && <Loader2 className="h-3 w-3 animate-spin" />}</div></article>; })}</div>}
    {selected && <div className="fixed inset-0 z-50 flex justify-end bg-black/70" role="presentation"><div role="dialog" aria-modal="true" aria-labelledby="tracker-detail-title" className="h-full w-full max-w-xl overflow-y-auto border-l border-white/10 bg-zinc-950 p-5"><div className="flex items-center justify-between"><h2 id="tracker-detail-title" className="text-xl font-semibold">Application details</h2><button onClick={() => setSelected(null)} className="rounded-lg border border-white/10 px-3 py-1 text-sm">Close</button></div><form onSubmit={(event) => void saveDetail(event)} className="mt-5 grid gap-4 sm:grid-cols-2">{selected.source === 'user_entered' && <><label className="text-xs text-zinc-400">Title<input required className={field} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label><label className="text-xs text-zinc-400">Organization<input className={field} value={edit.organization} onChange={(e) => setEdit({ ...edit, organization: e.target.value })} /></label><label className="text-xs text-zinc-400">Location<input className={field} value={edit.location} onChange={(e) => setEdit({ ...edit, location: e.target.value })} /></label></>}<label className="text-xs text-zinc-400">Stage<select className={field} value={edit.stage} onChange={(e) => setEdit({ ...edit, stage: e.target.value as TrackerStage })}>{TRACKER_STAGES.map((stage) => <option key={stage} value={stage}>{STAGE_META[stage].label}</option>)}</select></label><label className="text-xs text-zinc-400">Deadline<input type="date" className={field} value={edit.deadline} onChange={(e) => setEdit({ ...edit, deadline: e.target.value })} /></label><label className="text-xs text-zinc-400">Applied date<input type="date" className={field} value={edit.applied_at} onChange={(e) => setEdit({ ...edit, applied_at: e.target.value })} /></label><label className="text-xs text-zinc-400">Priority<select className={field} value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value as Draft['priority'] })}>{['low','normal','high'].map((priority) => <option key={priority}>{priority}</option>)}</select></label><label className="text-xs text-zinc-400">Progress (0–100)<input type="number" min={0} max={100} className={field} value={edit.progress} onChange={(e) => setEdit({ ...edit, progress: Number(e.target.value) })} /></label><label className="text-xs text-zinc-400 sm:col-span-2">Next action<input maxLength={500} className={field} value={edit.next_action} onChange={(e) => setEdit({ ...edit, next_action: e.target.value })} /></label><label className="text-xs text-zinc-400 sm:col-span-2">Notes<textarea rows={5} maxLength={4000} className={`${field} h-auto py-2`} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label><button disabled={busy === selected.id} className="w-fit rounded-lg bg-violet-500 px-4 py-2 text-sm">{busy === selected.id ? 'Saving…' : 'Save changes'}</button></form><section className="mt-8 border-t border-white/10 pt-5"><h3 className="flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-violet-400" />Stage history</h3>{history.length ? <ol className="mt-3 space-y-3">{history.map((event) => <li key={event.id} className="border-l border-white/10 pl-3 text-sm"><p>{event.fromStage ? `${STAGE_META[event.fromStage].label} → ` : ''}{STAGE_META[event.toStage].label}</p><p className="mt-1 text-xs text-zinc-500">{new Date(event.createdAt).toLocaleString()}{event.note ? ` · ${event.note}` : ''}</p></li>)}</ol> : <p className="mt-3 text-sm text-zinc-500">No stage events were returned.</p>}</section></div></div>}
  </PageHeader>;
}
