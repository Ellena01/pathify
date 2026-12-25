'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, ChevronLeft, ChevronRight, Filter, Loader2, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { OpportunityCard, type CardOpportunity } from '@/components/opportunities/OpportunityCard';
import { usePrecomputedMatches, type MatchedOpportunity } from '@/app/hooks/usePrecomputedMatches';
import { apiRequest } from '@/lib/client-api';
import { normalizeOpportunity, type CatalogResponse, type Opportunity } from '@/lib/opportunities';
import { TRACKER_STAGES, type TrackedOpportunity } from '@/lib/tracker';

const TYPE_OPTIONS = [
  ['', 'All types'], ['jobs_remote', 'Remote jobs'], ['jobs_hybrid', 'Hybrid jobs'], ['jobs_onsite', 'On-site jobs'],
  ['internships', 'Internships'], ['fellowships', 'Fellowships'], ['scholarships', 'Scholarships'], ['grants', 'Grants'],
  ['startup_funding', 'Startup funding'], ['hackathons', 'Hackathons'], ['conferences', 'Conferences'], ['events', 'Events'],
] as const;

function matchedOpportunity(row: MatchedOpportunity): CardOpportunity | null {
  const opportunity = normalizeOpportunity({
    ...row,
    id: row.application_url,
    record_kind: 'opportunity',
    is_active: true,
    first_seen_at: row.discovered_at,
    work_mode: row.opportunity_type === 'jobs_remote' ? 'remote' : row.opportunity_type === 'jobs_hybrid' ? 'hybrid' : row.opportunity_type === 'jobs_onsite' ? 'onsite' : 'unknown',
    requirements: row.requirements ?? {},
  });
  return opportunity ? { ...opportunity, match: row.match } : null;
}

function OpportunitiesInner() {
  const searchParams = useSearchParams();
  const [scope, setScope] = useState<'catalog' | 'matches'>(searchParams.get('scope') === 'matches' ? 'matches' : 'catalog');
  const [searchInput, setSearchInput] = useState(searchParams.get('q') || '');
  const [query, setQuery] = useState(searchInput);
  const [type, setType] = useState(searchParams.get('type') || '');
  const [location, setLocation] = useState('');
  const [skill, setSkill] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [sort, setSort] = useState('newest');
  const [minMatch, setMinMatch] = useState(0);
  const [includeExpired, setIncludeExpired] = useState(false);
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [catalog, setCatalog] = useState<Opportunity[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [trackerError, setTrackerError] = useState('');
  const [savedByUrl, setSavedByUrl] = useState<Map<string, string>>(new Map());
  const [savingUrl, setSavingUrl] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const pageSize = 12;
  const { matches, matchByUrl, isLoading: loadingMatches, error: matchError, runMatches, isRunning } = usePrecomputedMatches(200);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(searchInput.trim()); setPage(1); }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadSaved = useCallback(async () => {
    try {
      const body = await apiRequest<{ items: TrackedOpportunity[] }>('/api/tracker');
      setSavedByUrl(new Map(body.items.map((item) => [item.jobUrl, item.id])));
      setTrackerError('');
    } catch (cause) { setTrackerError(cause instanceof Error ? cause.message : 'Saved applications could not be loaded.'); }
  }, []);

  useEffect(() => { void loadSaved(); }, [loadSaved]);

  useEffect(() => {
    if (scope !== 'catalog') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    async function load() {
      setLoading(true); setError('');
      try {
        const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort });
        if (query) params.set('q', query);
        if (type) params.set('type', type);
        if (location) params.set('location', location);
        if (skill) params.set('skill', skill);
        if (workMode) params.set('workMode', workMode);
        if (includeExpired) params.set('includeExpired', 'true');
        const response = await fetch(`/api/jobs?${params}`, { signal: controller.signal, cache: 'no-store' });
        const body = await response.json() as CatalogResponse & { error?: string };
        if (!response.ok) throw new Error(body.error || `Catalog request failed (${response.status}).`);
        if (!Array.isArray(body.items) || !body.pagination) throw new Error('The catalog returned an invalid response.');
        setCatalog(body.items); setTotal(body.pagination.total); setTotalPages(body.pagination.totalPages);
      } catch (cause) {
        if (!controller.signal.aborted || controller.signal.reason === undefined) {
          setError(cause instanceof Error ? cause.message : 'The opportunity catalog could not be loaded.');
          setCatalog([]); setTotal(0); setTotalPages(0);
        }
      } finally { window.clearTimeout(timer); setLoading(false); }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [scope, query, type, location, skill, workMode, sort, includeExpired, page, reloadKey]);

  const personalized = useMemo(() => matches.map(matchedOpportunity).filter((row): row is CardOpportunity => row !== null), [matches]);
  const filteredMatches = useMemo(() => personalized.filter((opportunity) => {
    if (query) {
      const haystack = `${opportunity.title} ${opportunity.organization} ${opportunity.location ?? ''} ${opportunity.skills_required.join(' ')}`.toLowerCase();
      if (!haystack.includes(query.toLowerCase())) return false;
    }
    if (type && opportunity.opportunity_type !== type) return false;
    if (location && !(opportunity.location ?? '').toLowerCase().includes(location.toLowerCase())) return false;
    if (workMode && opportunity.work_mode !== workMode) return false;
    if (skill && !opportunity.skills_required.some((item) => item.toLowerCase().includes(skill.toLowerCase()))) return false;
    if ((opportunity.match?.score ?? -1) < minMatch) return false;
    return true;
  }).sort((a, b) => {
    if (sort === 'deadline') {
      if (!a.deadline) return 1; if (!b.deadline) return -1;
      return a.deadline.localeCompare(b.deadline);
    }
    if (sort === 'title') return a.title.localeCompare(b.title);
    if (sort === 'newest') return String(b.first_seen_at ?? b.discovered_at ?? '').localeCompare(String(a.first_seen_at ?? a.discovered_at ?? ''));
    return (b.match?.score ?? -1) - (a.match?.score ?? -1);
  }), [personalized, query, type, location, workMode, skill, minMatch, sort]);

  const visibleCatalog: CardOpportunity[] = catalog.map((opportunity) => ({ ...opportunity, match: matchByUrl.get(opportunity.application_url) ?? null }));
  const matchPageItems = filteredMatches.slice((page - 1) * pageSize, page * pageSize);
  const displayed = scope === 'catalog' ? visibleCatalog : matchPageItems;
  const displayedTotal = scope === 'catalog' ? total : filteredMatches.length;
  const displayedPages = scope === 'catalog' ? totalPages : Math.ceil(filteredMatches.length / pageSize);
  const busy = scope === 'catalog' ? loading : loadingMatches;

  async function toggleSave(opportunity: CardOpportunity) {
    const url = opportunity.application_url;
    const existingId = savedByUrl.get(url);
    setSavingUrl(url); setTrackerError('');
    try {
      if (existingId) {
        await apiRequest(`/api/tracker?id=${encodeURIComponent(existingId)}`, { method: 'DELETE' });
        setSavedByUrl((current) => { const next = new Map(current); next.delete(url); return next; });
      } else {
        const body = await apiRequest<{ item: TrackedOpportunity }>('/api/tracker', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ application_url: url, stage: 'wishlist' }),
        });
        if (!body.item) throw new Error('The application was not returned by the server.');
        setSavedByUrl((current) => new Map(current).set(url, body.item.id));
      }
    } catch (cause) { setTrackerError(cause instanceof Error ? cause.message : 'The saved state could not be updated.'); }
    finally { setSavingUrl(null); }
  }

  function updateFilter(setter: (value: string) => void, value: string) { setter(value); setPage(1); }
  function resetFilters() { setSearchInput(''); setQuery(''); setType(''); setLocation(''); setSkill(''); setWorkMode(''); setMinMatch(0); setSort(scope === 'matches' ? 'match' : 'newest'); setIncludeExpired(false); setPage(1); }

  return <PageHeader title="Opportunities" subtitle="Browse source-backed listings or review explainable matches against your profile.">
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit rounded-xl border border-white/10 bg-white/[0.03] p-1">
          <button type="button" onClick={() => { setScope('catalog'); setSort('newest'); setPage(1); }} aria-pressed={scope === 'catalog'} className={`rounded-lg px-4 py-2 text-sm ${scope === 'catalog' ? 'bg-violet-500 text-white' : 'text-zinc-400 hover:text-white'}`}>Full catalog</button>
          <button type="button" onClick={() => { setScope('matches'); setSort('match'); setPage(1); }} aria-pressed={scope === 'matches'} className={`rounded-lg px-4 py-2 text-sm ${scope === 'matches' ? 'bg-violet-500 text-white' : 'text-zinc-400 hover:text-white'}`}>Your matches</button>
        </div>
        {scope === 'matches' && <button type="button" onClick={() => void runMatches()} disabled={isRunning} className="inline-flex items-center gap-2 self-start rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:border-violet-400/40 disabled:opacity-50">{isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}Recompute matches</button>}
      </div>

      <div className="relative"><Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" /><label htmlFor="opportunity-search" className="sr-only">Search opportunities</label><input id="opportunity-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search title, organization, description or location…" className="h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-11 pr-10 text-sm text-white outline-none focus:border-violet-400/50" />{searchInput && <button type="button" onClick={() => setSearchInput('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"><X className="h-4 w-4" /></button>}</div>

      <div className="flex flex-wrap items-center gap-2">
        <Filter className="h-4 w-4 text-zinc-500" />
        {TYPE_OPTIONS.slice(0, 6).map(([value, label]) => <button key={value} type="button" onClick={() => updateFilter(setType, value)} className={`rounded-full border px-3 py-1.5 text-xs ${type === value ? 'border-violet-400/50 bg-violet-500/15 text-violet-200' : 'border-white/10 text-zinc-400 hover:text-white'}`}>{label}</button>)}
        <button type="button" onClick={() => setShowFilters((value) => !value)} className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:text-white"><SlidersHorizontal className="h-3.5 w-3.5" />More filters</button>
      </div>

      {showFilters && <div className="grid gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-zinc-400">Type<select value={type} onChange={(e) => updateFilter(setType, e.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white">{TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Location<input value={location} onChange={(e) => updateFilter(setLocation, e.target.value)} placeholder="e.g. Nigeria" className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white" /></label>
        <label className="text-xs text-zinc-400">Skill<input value={skill} onChange={(e) => updateFilter(setSkill, e.target.value)} placeholder="e.g. Python" className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white" /></label>
        <label className="text-xs text-zinc-400">Work mode<select value={workMode} onChange={(e) => updateFilter(setWorkMode, e.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white"><option value="">Any mode</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option><option value="online">Online</option><option value="unknown">Not stated</option></select></label>
        <label className="text-xs text-zinc-400">Sort<select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }} className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-zinc-950 px-3 text-sm text-white">{scope === 'matches' && <option value="match">Best profile fit</option>}<option value="newest">Newest first</option><option value="deadline">Deadline first</option><option value="title">Title A–Z</option></select></label>
        {scope === 'matches' && <label className="text-xs text-zinc-400">Minimum profile fit: {minMatch}%<input type="range" min="0" max="100" step="5" value={minMatch} onChange={(e) => { setMinMatch(Number(e.target.value)); setPage(1); }} className="mt-3 w-full accent-violet-500" /></label>}
        <label className="flex items-center gap-2 self-end pb-2 text-xs text-zinc-400"><input type="checkbox" checked={includeExpired} onChange={(e) => { setIncludeExpired(e.target.checked); setPage(1); }} className="accent-violet-500" />Include expired deadlines</label>
        <button type="button" onClick={resetFilters} className="self-end pb-2 text-left text-xs text-violet-300 hover:text-violet-200">Reset all filters</button>
      </div>}

      {scope === 'matches' && <p className="text-xs leading-relaxed text-zinc-500">Profile fit is a deterministic alignment signal, not verified eligibility. Check the original source’s education, residency, age, academic and funding requirements before applying.</p>}
      {trackerError && <div role="alert" className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-sm text-amber-200">{trackerError}</div>}
      {scope === 'matches' && matchError && <div role="alert" className="rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{matchError}</div>}
      {scope === 'catalog' && error && <div role="alert" className="flex items-start justify-between gap-4 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-200"><span className="flex gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</span><button type="button" onClick={() => setReloadKey((value) => value + 1)} className="shrink-0 underline">Retry</button></div>}

      <div className="flex items-center justify-between text-xs text-zinc-500"><span>{busy ? 'Loading opportunities…' : `${displayedTotal} ${scope === 'catalog' ? 'active listings' : 'computed matches'}`}</span><span>{scope === 'catalog' ? 'Stored catalog' : 'Your persisted match run'}</span></div>
      {busy ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading opportunities">{Array.from({ length: 6 }).map((_, index) => <div key={index} className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.03]" />)}</div> : displayed.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{displayed.map((opportunity) => <OpportunityCard key={opportunity.application_url} opportunity={opportunity} isSaved={savedByUrl.has(opportunity.application_url)} saving={savingUrl === opportunity.application_url} onSave={() => void toggleSave(opportunity)} />)}</div> : <div className="rounded-2xl border border-dashed border-white/10 px-6 py-14 text-center"><h2 className="font-medium text-white">{error || matchError ? 'Data is unavailable' : 'No opportunities match these filters'}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-zinc-400">{error || matchError ? 'Pathify will not substitute unverified listings while the service is unavailable.' : scope === 'matches' ? 'Run matching after completing your skills and goals, or broaden the filters.' : 'Broaden the filters or return after the configured discovery pipeline has stored real listings.'}</p></div>}

      {displayedPages > 1 && <nav aria-label="Opportunity pages" className="flex items-center justify-between border-t border-white/10 pt-4"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 disabled:opacity-40"><ChevronLeft className="h-4 w-4" />Previous</button><span className="text-xs text-zinc-500">Page {page} of {displayedPages}</span><button type="button" disabled={page >= displayedPages} onClick={() => setPage((value) => value + 1)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 disabled:opacity-40">Next<ChevronRight className="h-4 w-4" /></button></nav>}
      <p className="text-xs text-zinc-600">Application stages: {TRACKER_STAGES.join(' → ')}</p>
    </div>
  </PageHeader>;
}

export default function OpportunitiesPage() {
  return <Suspense fallback={<div className="p-8 text-sm text-zinc-400">Loading opportunities…</div>}><OpportunitiesInner /></Suspense>;
}
