'use client';

import Link from 'next/link';
import { AlertCircle, ArrowRight, Bookmark, Building2, Calendar, CheckCircle2, MapPin } from 'lucide-react';
import type { Opportunity } from '@/lib/opportunities';
import { safeHref } from '@/lib/security';
import type { MatchPayload } from '@/app/hooks/usePrecomputedMatches';

export interface CardOpportunity extends Opportunity {
  match?: MatchPayload | null;
}

export function OpportunityCard({ opportunity, isSaved, onSave, saving = false }: {
  opportunity: CardOpportunity;
  isSaved: boolean;
  onSave: () => void;
  saving?: boolean;
}) {
  const opportunityPath = `/opportunities/${encodeURIComponent(opportunity.application_url)}`;
  const requirementsCount = Array.isArray(opportunity.skills_required) ? opportunity.skills_required.length : 0;
  const matched = opportunity.match?.matched ?? [];
  const gaps = opportunity.match?.gap ?? [];

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] transition-colors hover:border-violet-400/40 hover:bg-white/[0.06]">
      <div className="flex items-start gap-4 p-5">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-violet-300">{opportunity.opportunity_type.replace(/_/g, ' ')}</span>
            {opportunity.verification_status === 'high' ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300"><CheckCircle2 className="h-3 w-3" />Source reviewed</span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-300"><AlertCircle className="h-3 w-3" />Review before applying</span>
            )}
          </div>
          <Link href={opportunityPath}><h3 className="line-clamp-2 text-base font-semibold leading-snug text-white transition-colors group-hover:text-violet-300">{opportunity.title}</h3></Link>
          <p className="mt-1.5 flex items-center gap-1.5 truncate text-sm text-zinc-400"><Building2 className="h-3.5 w-3.5 shrink-0" />{opportunity.organization}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{opportunity.location || 'Location not stated'}</span>
            <span>{opportunity.work_mode === 'unknown' ? 'Work mode not stated' : opportunity.work_mode}</span>
            {opportunity.deadline ? <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />Due {opportunity.deadline}</span> : <span>Deadline not stated</span>}
          </div>
        </div>
        {opportunity.match && <div className="shrink-0 text-center" aria-label={`Profile alignment ${opportunity.match.score} percent, not an eligibility decision`}><span className="block text-lg font-semibold text-violet-300">{opportunity.match.score}%</span><span className="text-[10px] text-zinc-500">profile fit</span></div>}
      </div>
      <div className="flex-1 px-5 py-3">
        {requirementsCount ? (
          <div className="flex flex-wrap gap-1.5">
            {matched.slice(0, 3).map((skill) => <span key={`m-${skill}`} className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[11px] text-emerald-300">{skill}</span>)}
            {gaps.slice(0, 2).map((skill) => <span key={`g-${skill}`} className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-400">{skill}</span>)}
            {!opportunity.match && opportunity.skills_required.slice(0, 3).map((skill) => <span key={skill} className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-400">{skill}</span>)}
          </div>
        ) : <p className="text-xs text-zinc-500">Skill requirements are not provided. Review the original source.</p>}
        {opportunity.match?.explanation && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-400">{opportunity.match.explanation}</p>}
        {opportunity.amount && <p className="mt-2 text-xs font-medium text-zinc-300">{opportunity.amount}</p>}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] bg-black/10 px-5 py-3">
        <button type="button" disabled={saving} onClick={onSave} aria-pressed={isSaved} className={`inline-flex items-center gap-1.5 text-xs transition-colors disabled:opacity-50 ${isSaved ? 'text-violet-300' : 'text-zinc-400 hover:text-white'}`}><Bookmark className="h-4 w-4" fill={isSaved ? 'currentColor' : 'none'} />{saving ? 'Saving…' : isSaved ? 'Saved' : 'Save'}</button>
        <span className="truncate text-[11px] text-zinc-500">{opportunity.source_domain || 'Source domain unavailable'}</span>
        <Link href={opportunityPath} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-violet-300 hover:text-violet-200">Details<ArrowRight className="h-3.5 w-3.5" /></Link>
      </div>
      {opportunity.source_url && safeHref(opportunity.source_url, '') && <a href={safeHref(opportunity.source_url, '#')} target="_blank" rel="noopener noreferrer" className="border-t border-white/[0.04] px-5 py-2 text-[11px] text-zinc-500 hover:text-zinc-300">View original listing source</a>}
    </article>
  );
}
