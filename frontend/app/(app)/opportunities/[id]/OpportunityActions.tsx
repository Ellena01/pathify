'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark, ExternalLink, Loader2, TrendingUp } from 'lucide-react';
import { apiRequest } from '@/lib/client-api';
import { TRACKER_STAGES, STAGE_META, isTrackerStage, type TrackerStage, type TrackedOpportunity } from '@/lib/tracker';
import { safeHref } from '@/lib/security';

export interface OpportunityActionsProps {
  applicationUrl: string;
  sourceUrl?: string | null;
  title: string;
  organization: string;
  location: string | null;
  opportunityType: string;
  deadline: string | null;
  skillsRequired: string[];
  isSignedIn: boolean;
  initiallySaved: boolean;
  initialSavedId: string | null;
  initialStage: TrackerStage | null;
  sourceDomain: string | null;
}

export function OpportunityActions({ applicationUrl, sourceUrl, isSignedIn, initiallySaved, initialSavedId, initialStage, sourceDomain }: OpportunityActionsProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(initiallySaved);
  const [savedId, setSavedId] = useState<string | null>(initialSavedId);
  const [stage, setStage] = useState<TrackerStage>(initialStage ?? 'wishlist');
  const [error, setError] = useState('');
  const [isPending, startTransition] = useTransition();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [menuOpen]);

  const requireAuth = () => {
    if (!isSignedIn) { router.push(`/login?next=${encodeURIComponent(`/opportunities/${encodeURIComponent(applicationUrl)}`)}`); return false; }
    return true;
  };

  const toggleSave = () => {
    if (!requireAuth()) return;
    const previous = { saved, savedId, stage };
    const next = !saved;
    setSaved(next); setError('');
    startTransition(async () => {
      try {
        if (next) {
          const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ application_url: applicationUrl, stage: 'wishlist' }) });
          setSavedId(body.item.id); setStage(body.item.stage); setSaved(true);
        } else if (savedId) {
          await apiRequest(`/api/tracker?id=${encodeURIComponent(savedId)}`, { method: 'DELETE' });
          setSavedId(null); setSaved(false); setStage('wishlist');
        }
      } catch (cause) {
        setSaved(previous.saved); setSavedId(previous.savedId); setStage(previous.stage);
        setError(cause instanceof Error ? cause.message : 'Your tracker could not be updated.');
      }
    });
  };

  const moveStage = (next: TrackerStage) => {
    setMenuOpen(false);
    if (!requireAuth() || (next === stage && saved)) return;
    const previous = { saved, savedId, stage };
    setStage(next); setError('');
    startTransition(async () => {
      try {
        if (!saved || !savedId) {
          const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ application_url: applicationUrl, stage: next }) });
          setSavedId(body.item.id); setSaved(true);
        } else {
          const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: savedId, stage: next }) });
          setStage(body.item.stage);
        }
      } catch (cause) {
        setSaved(previous.saved); setSavedId(previous.savedId); setStage(previous.stage);
        setError(cause instanceof Error ? cause.message : 'The application stage could not be updated.');
      }
    });
  };

  return <div className="space-y-4">
    <div className="flex flex-col gap-3 sm:flex-row">
      <a href={safeHref(applicationUrl, '#')} target="_blank" rel="noopener noreferrer" className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-violet-500 px-6 py-3 text-sm font-semibold text-white hover:bg-violet-400">{sourceDomain ? `Apply on ${sourceDomain}` : 'Open application page'}<ExternalLink className="h-4 w-4" /></a>
      <button type="button" onClick={toggleSave} disabled={isPending} className={`inline-flex items-center justify-center gap-2 rounded-full border px-5 py-3 text-sm font-semibold disabled:opacity-50 ${saved ? 'border-violet-400/40 bg-violet-500/15 text-violet-200' : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:text-white'}`}>{isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bookmark className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} />}{saved ? 'Saved' : 'Save'}</button>
      <div className="relative" ref={menuRef}>
        <label htmlFor="application-stage" className="sr-only">Application stage</label>
        <select id="application-stage" value={stage} disabled={isPending} onChange={(event) => { if (isTrackerStage(event.target.value)) moveStage(event.target.value); }} className="h-full min-h-12 w-full appearance-none rounded-full border border-white/10 bg-white/[0.04] px-4 pr-10 text-sm text-zinc-200 outline-none focus:border-violet-400/50">{TRACKER_STAGES.map((candidate) => <option key={candidate} value={candidate} className="bg-zinc-950">{STAGE_META[candidate].label}</option>)}</select><TrendingUp className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
      </div>
    </div>
    {sourceUrl && safeHref(sourceUrl, '') && sourceUrl !== applicationUrl && <a href={safeHref(sourceUrl, '#')} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white">View original listing source<ExternalLink className="h-3 w-3" /></a>}
    {error && <p role="alert" className="rounded-lg border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
    {!isSignedIn && <p className="text-xs text-zinc-500">Sign in to save this opportunity and track your application.</p>}
  </div>;
}
