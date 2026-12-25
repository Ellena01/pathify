import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AlertCircle, ArrowLeft, Building2, Calendar, CheckCircle2, MapPin, Tag } from 'lucide-react';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { withTimeout } from '@/lib/http';
import { sanitizeExternalUrl, safeHref } from '@/lib/security';
import { normalizeOpportunity } from '@/lib/opportunities';
import { assessRequirements } from '@/lib/requirements';
import { buildEligibilitySubject, type ProfileRow } from '@/lib/profile-subject';
import { matchResultFromStored } from '@/lib/matching';
import { coerceStage } from '@/lib/tracker';
import { OpportunityActions } from './OpportunityActions';
import { RequirementsPanel } from '@/components/opportunities/RequirementsPanel';

export const dynamic = 'force-dynamic';
const COLUMNS = 'application_url, source_url, canonical_url, title, organization, location, opportunity_type, work_mode, skills_required, verification_status, discovered_at, first_seen_at, deadline, amount, description, source_domain, source_platform, requirements, last_checked_at, is_active, record_kind';

export default async function OpportunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let applicationUrl: string | null = null;
  try { applicationUrl = sanitizeExternalUrl(decodeURIComponent(id)); } catch { /* handled below */ }
  if (!applicationUrl) notFound();
  if (!getSupabasePublicConfig()) redirect('/auth/error?code=opportunity_not_configured');

  const supabase = await createClient();
  const auth = await withTimeout(supabase.auth.getUser(), 5000, 'Opportunity page auth').catch(() => null);
  if (!auth || auth.error) redirect('/auth/error?code=opportunity_service_unavailable');
  const user = auth.data.user;
  const result = await withTimeout(supabase.from('opportunities_cache').select(COLUMNS).eq('application_url', applicationUrl).eq('record_kind', 'opportunity').eq('is_active', true).neq('verification_status', 'rejected').maybeSingle(), 5000, 'Opportunity page read').catch(() => null);
  if (!result || result.error) redirect('/auth/error?code=opportunity_service_unavailable');
  if (!result.data) notFound();
  const opp = normalizeOpportunity(result.data as Record<string, unknown>);
  if (!opp || (opp.deadline && opp.deadline < new Date().toISOString().slice(0, 10))) notFound();

  let profile: ProfileRow | null = null;
  let match = null;
  let tracker: { id: string; stage: string | null } | null = null;
  if (user) {
    const [profileResult, matchResult, trackerResult] = await Promise.all([
      withTimeout(supabase.from('user_profiles').select('name, country, role, skills, goals, metadata').eq('id', user.id).maybeSingle(), 5000, 'Eligibility profile').catch(() => null),
      withTimeout(supabase.from('user_opportunity_matches').select('score, matched_skills, skill_gap, breakdown, explanation, requirement_summary').eq('user_id', user.id).eq('opportunity_url', applicationUrl).maybeSingle(), 5000, 'Stored match').catch(() => null),
      withTimeout(supabase.from('saved_jobs').select('id, stage').eq('user_id', user.id).eq('job_url', applicationUrl).maybeSingle(), 5000, 'Saved application').catch(() => null),
    ]);
    if (!profileResult || !matchResult || !trackerResult || profileResult.error || matchResult.error || trackerResult.error) redirect('/auth/error?code=opportunity_personalization_unavailable');
    profile = profileResult.data as ProfileRow | null;
    match = matchResult.data ? matchResultFromStored(matchResult.data as Record<string, unknown>) : null;
    tracker = trackerResult.data;
  }
  const subject = profile ? buildEligibilitySubject(profile) : { skills: [], country: null, nationality: null, residency: null, age: null, educationLevel: null, fieldOfStudy: null, academicLevel: null, yearsExperience: null, fundingRequired: null };
  const requirements = match?.requirementAssessment ?? assessRequirements(opp, subject);

  return <div className="mx-auto max-w-4xl space-y-6">
    <nav aria-label="Breadcrumb" className="flex items-center gap-2 pt-2 text-xs text-zinc-400"><Link href="/opportunities" className="inline-flex items-center gap-1 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" />Back to opportunities</Link></nav>
    <article className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04]">
      <div className="p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-violet-400/20 bg-violet-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-violet-300">{opp.opportunity_type.replace(/_/g, ' ')}</span>
          {opp.verification_status === 'high' ? <span className="inline-flex items-center gap-1 text-xs text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5" />Source reviewed; verify requirements</span> : <span className="inline-flex items-center gap-1 text-xs text-amber-300"><AlertCircle className="h-3.5 w-3.5" />Review source before applying</span>}
        </div>
        <h1 className="mt-4 text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl">{opp.title}</h1>
        <p className="mt-2 flex items-center gap-2 text-base text-zinc-400"><Building2 className="h-4 w-4" />{opp.organization}</p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-zinc-400">
          <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{opp.location || 'Location not stated'}</span>
          <span>{opp.work_mode === 'unknown' ? 'Work mode not stated' : opp.work_mode}</span>
          {opp.deadline ? <span className="inline-flex items-center gap-1.5"><Calendar className="h-4 w-4" />Deadline {opp.deadline}</span> : <span>Deadline not stated</span>}
          {opp.amount && <span className="inline-flex items-center gap-1.5"><Tag className="h-4 w-4" />{opp.amount}</span>}
        </div>
        <div className="mt-6"><OpportunityActions applicationUrl={opp.application_url} sourceUrl={opp.source_url} title={opp.title} organization={opp.organization} location={opp.location} opportunityType={opp.opportunity_type} deadline={opp.deadline} skillsRequired={opp.skills_required} isSignedIn={Boolean(user)} initiallySaved={Boolean(tracker)} initialSavedId={tracker?.id ?? null} initialStage={tracker ? coerceStage(tracker.stage) : null} sourceDomain={opp.source_domain} /></div>
      </div>
      <div className="grid gap-3 border-t border-white/[0.06] bg-black/10 px-6 py-4 text-xs text-zinc-400 sm:grid-cols-2 sm:px-8">
        <span>Application destination: <a href={safeHref(opp.application_url, '#')} target="_blank" rel="noopener noreferrer" className="text-violet-300 hover:underline">{opp.source_domain || new URL(opp.application_url).hostname}</a></span>
        <span>Listing provenance: {opp.source_platform || 'Not recorded'}{opp.last_checked_at ? ` · last checked ${new Date(opp.last_checked_at).toLocaleDateString()}` : ''}</span>
      </div>
    </article>

    {opp.description && <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"><h2 className="font-semibold text-white">Description from the stored source</h2><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-zinc-300">{opp.description}</p><p className="mt-4 text-xs text-zinc-500">Pathify stores a bounded source summary. Confirm full and current terms on the original application page.</p></section>}
    {match && <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6"><h2 className="font-semibold text-white">Profile alignment: {match.score}%</h2><p className="mt-2 text-sm leading-relaxed text-zinc-400">{match.explanation}</p><div className="mt-4 grid gap-3 sm:grid-cols-4">{Object.entries(match.breakdown).map(([key, value]) => <div key={key} className="rounded-lg bg-white/[0.03] p-3"><span className="block text-xs capitalize text-zinc-500">{key}</span><span className="mt-1 block font-semibold text-zinc-200">{value}</span></div>)}</div>{match.gap.length > 0 && <p className="mt-4 text-xs text-zinc-400">Skills not listed in your profile: {match.gap.join(', ')}</p>}</section>}
    {!match && <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-sm text-zinc-400">{user ? 'No persisted alignment score exists for this listing. Run matching from the opportunity catalog to compute one.' : 'Sign in and complete your profile to compute an alignment score. No score is invented for anonymous visitors.'}</div>}
    <RequirementsPanel assessment={requirements} />
  </div>;
}
