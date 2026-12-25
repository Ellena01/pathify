'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Bookmark, CheckSquare, Compass, Loader2, RefreshCw } from 'lucide-react';
import { useUserStore } from '@/app/store';
import { usePrecomputedMatches, type MatchedOpportunity } from '@/app/hooks/usePrecomputedMatches';
import { OpportunityCard } from '@/components/opportunities/OpportunityCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { apiRequest } from '@/lib/client-api';
import type { TrackedOpportunity } from '@/lib/tracker';
import { matchedOpportunity } from '@/lib/match-card';

export default function PathifyDashboard() {
  const profile = useUserStore();
  const { matches, isLoading, isStale, error: matchError, runMatches, isRunning } = usePrecomputedMatches(60);
  const [tracker, setTracker] = useState<TrackedOpportunity[]>([]);
  const [trackerError, setTrackerError] = useState('');
  const [savingUrl, setSavingUrl] = useState('');
  const [notice, setNotice] = useState('');
  const loadTracker = useCallback(async () => { setTrackerError(''); try { const body = await apiRequest<{ items: TrackedOpportunity[] }>('/api/tracker'); setTracker(body.items ?? []); } catch (cause) { setTrackerError(cause instanceof Error ? cause.message : 'Your tracker could not be loaded.'); } }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { void loadTracker(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTracker]);
  const saved = useMemo(() => new Map(tracker.map((item) => [item.jobUrl, item])), [tracker]);
  const toggleSave = async (opportunity: MatchedOpportunity) => {
    if (savingUrl) return; const url = opportunity.application_url; setSavingUrl(url); setTrackerError(''); setNotice('');
    try {
      const current = saved.get(url);
      if (current) { await apiRequest(`/api/tracker?id=${encodeURIComponent(current.id)}`, { method: 'DELETE' }); setTracker((items) => items.filter((item) => item.id !== current.id)); setNotice('Removed from tracker.'); }
      else { const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ application_url: url, stage: 'wishlist' }) }); setTracker((items) => [body.item, ...items]); setNotice('Saved to tracker.'); }
    } catch (cause) { setTrackerError(cause instanceof Error ? cause.message : 'Tracker update failed.'); }
    finally { setSavingUrl(''); }
  };
  const strongCount = matches.filter((item) => (item.match?.score ?? 0) >= 60).length;
  return <PageHeader eyebrow="Workspace" title={profile.name ? `Welcome, ${profile.name}` : 'Dashboard'} subtitle="Review source-linked opportunities, profile alignment, and your application progress." actions={<Link href="/opportunities" className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm"><Compass className="h-4 w-4" />Full catalog</Link>}>
    <div className="grid gap-4 sm:grid-cols-3"><Link href="/passport" className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><Bookmark className="h-5 w-5 text-violet-400" /><p className="mt-3 text-sm text-zinc-400">Self-reported profile</p><p className="mt-1 font-semibold">{profile.skills.length} skills · {profile.goals.length} goals</p></Link><Link href="/opportunities" className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><Compass className="h-5 w-5 text-violet-400" /><p className="mt-3 text-sm text-zinc-400">Persisted matches</p><p className="mt-1 font-semibold">{matches.length} ranked · {strongCount} at 60%+</p></Link><Link href="/tracker" className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"><CheckSquare className="h-5 w-5 text-violet-400" /><p className="mt-3 text-sm text-zinc-400">Application tracker</p><p className="mt-1 font-semibold">{tracker.length} saved applications</p></Link></div>
    {trackerError && <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200"><span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />{trackerError}</span><button onClick={() => void loadTracker()} className="underline">Retry</button></div>}{notice && <p role="status" className="mt-4 text-sm text-emerald-300">{notice}</p>}
    <section className="mt-7"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">Your opportunity matches</h2><p className="mt-1 text-xs text-zinc-500">Profile alignment is not an eligibility guarantee. Review requirements at the original source.</p></div><button disabled={isRunning} onClick={() => void runMatches()} className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2 text-sm font-medium disabled:opacity-50">{isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{isRunning ? 'Matching…' : 'Run matches'}</button></div>
      {isLoading ? <div className="flex items-center gap-2 py-16 text-zinc-400"><Loader2 className="h-5 w-5 animate-spin" />Loading persisted matches…</div> : isStale || matchError ? <div role="alert" className="mt-5 rounded-xl border border-red-400/20 bg-red-400/10 p-5 text-sm text-red-200"><p>{isStale ? 'The matching database schema is not current. Apply the latest migrations.' : matchError}</p><button onClick={() => void runMatches()} className="mt-3 underline">Try again</button></div> : matches.length === 0 ? <div className="mt-5 rounded-2xl border border-dashed border-white/10 p-10 text-center"><h3 className="font-semibold">No persisted matches yet</h3><p className="mt-2 text-sm text-zinc-400">Run matching after adding self-reported skills, or browse the full catalog.</p><div className="mt-4 flex justify-center gap-4"><Link href="/passport" className="text-sm text-violet-300">Edit profile</Link><Link href="/opportunities" className="text-sm text-violet-300">Browse catalog</Link></div></div> : <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{matches.slice(0, 12).map((opportunity) => <OpportunityCard key={opportunity.application_url} opportunity={matchedOpportunity(opportunity)!} isSaved={saved.has(opportunity.application_url)} onSave={() => void toggleSave(opportunity)} saving={savingUrl === opportunity.application_url} />)}</div>}
    </section><div className="mt-7 flex flex-wrap gap-3"><Link href="/navigator" className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm">Ask Navigator<ArrowRight className="h-4 w-4" /></Link><Link href="/tracker" className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm">Manage tracker<ArrowRight className="h-4 w-4" /></Link></div>
  </PageHeader>;
}
