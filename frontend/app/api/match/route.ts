import { apiError, apiJson, databaseApiError, requireApiUser } from '@/lib/api';
import { withTimeout } from '@/lib/http';
import { buildEligibilitySubject, buildSubject, type ProfileRow } from '@/lib/profile-subject';
import { calculateMatch, matchResultFromStored, type MatchResult } from '@/lib/matching';
import { normalizeOpportunity, parseRequirements } from '@/lib/opportunities';
import { escapePostgrestFilterTerm } from '@/lib/security';
import { createClient } from '@/utils/supabase/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const CANDIDATE_TARGET = 120;
const PERSIST_LIMIT = 60;
const STEP_ROW_LIMIT = 150;
const NO_STORE = { 'Cache-Control': 'no-store, private' } as const;
const OPPORTUNITY_COLUMNS = 'application_url, source_url, canonical_url, title, organization, location, opportunity_type, work_mode, skills_required, verification_status, discovered_at, first_seen_at, deadline, amount, description, source_domain, source_platform, requirements, last_checked_at, is_active, record_kind';
const MATCH_COLUMNS = `opportunity_url, score, matched_skills, skill_gap, breakdown, explanation, requirement_summary, engine_version, computed_at, opportunities_cache(${OPPORTUNITY_COLUMNS})`;

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;
type Candidate = Record<string, unknown> & { application_url: string };
type StoredMatchRow = Record<string, unknown> & { opportunities_cache?: Record<string, unknown> | Record<string, unknown>[] };

async function authenticatedMatchContext() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth;
  return { ...auth, supabase: auth.supabase as unknown as SupabaseServerClient };
}

async function readProfile(supabase: SupabaseServerClient, userId: string) {
  const result = await withTimeout(
    supabase.from('user_profiles').select('name, country, role, skills, goals, metadata, onboarding_completed').eq('id', userId).maybeSingle(),
    5000,
    'Matching profile read'
  ).catch(() => null);
  if (!result) return { ok: false as const, response: apiError('Your profile took too long to load.', 503) };
  if (result.error) return { ok: false as const, response: databaseApiError('Your profile is unavailable for matching.', result.error) };
  if (!result.data) return { ok: false as const, response: apiError('Complete your profile before running matches.', 422) };
  return { ok: true as const, profile: result.data as ProfileRow & { onboarding_completed?: boolean } };
}

async function readStoredMatches(supabase: SupabaseServerClient, userId: string, limit: number, minScore: number) {
  const result = await withTimeout(
    supabase.from('user_opportunity_matches').select(MATCH_COLUMNS)
      .eq('user_id', userId).gte('score', minScore)
      .eq('opportunities_cache.record_kind', 'opportunity')
      .eq('opportunities_cache.is_active', true)
      .neq('opportunities_cache.verification_status', 'rejected')
      .order('score', { ascending: false }).limit(limit),
    6000,
    'Stored matches read'
  ).catch(() => null);
  if (!result) return { ok: false as const, response: apiError('Stored matches took too long to load.', 503) };
  if (result.error) return { ok: false as const, response: databaseApiError('Stored matches are unavailable.', result.error) };
  const matches = (result.data ?? []).flatMap((raw) => {
    const row = raw as unknown as StoredMatchRow;
    const embedded = Array.isArray(row.opportunities_cache) ? row.opportunities_cache[0] : row.opportunities_cache;
    if (!embedded) return [];
    const opportunity = normalizeOpportunity(embedded);
    const match = matchResultFromStored(row as unknown as Parameters<typeof matchResultFromStored>[0]);
    if (!opportunity || !match || opportunity.record_kind !== 'opportunity' || !opportunity.is_active) return [];
    if (opportunity.deadline && opportunity.deadline < new Date().toISOString().slice(0, 10)) return [];
    return [{ ...opportunity, match: { score: match.score, matched: match.matched, gap: match.gap, breakdown: match.breakdown, explanation: match.explanation, requirementAssessment: match.requirementAssessment } }];
  });
  return { ok: true as const, matches };
}

async function fetchCandidates(supabase: SupabaseServerClient, profile: ProfileRow & { onboarding_completed?: boolean }) {
  const subject = buildSubject(profile);
  const skills = subject.skills ?? [];
  const locationTerms = [profile.country, ...(subject.preferredLocations ?? [])].filter((term): term is string => typeof term === 'string' && term.trim().length > 0).slice(0, 4);
  const filters: Array<{ kind: 'skill' | 'location' | 'recent'; value?: string }> = [
    ...skills.slice(0, 5).map((value) => ({ kind: 'skill' as const, value })),
    ...locationTerms.map((value) => ({ kind: 'location' as const, value })),
    { kind: 'recent' as const },
  ];
  const collected = new Map<string, Candidate>();
  const executed: string[] = [];
  for (const filter of filters) {
    if (collected.size >= CANDIDATE_TARGET) break;
    let query = supabase.from('opportunities_cache').select(OPPORTUNITY_COLUMNS)
      .eq('record_kind', 'opportunity').eq('is_active', true).neq('verification_status', 'rejected')
      .or(`deadline.is.null,deadline.gte.${new Date().toISOString().slice(0, 10)}`)
      .order('first_seen_at', { ascending: false }).limit(STEP_ROW_LIMIT);
    if (filter.kind === 'skill') query = query.contains('skills_required', [filter.value]);
    if (filter.kind === 'location') query = query.ilike('location', `%${escapePostgrestFilterTerm(filter.value)}%`);
    const result = await withTimeout(query, 6000, `Match ${filter.kind} candidates`).catch(() => null);
    if (!result) return { ok: false as const, response: apiError('Opportunity candidate retrieval timed out.', 503) };
    if (result.error) return { ok: false as const, response: databaseApiError('Opportunity candidates are unavailable.', result.error) };
    for (const raw of result.data ?? []) {
      const row = raw as Candidate;
      if (typeof row.application_url === 'string') collected.set(row.application_url, row);
    }
    executed.push(filter.kind === 'recent' ? 'recent active catalog' : `${filter.kind}: ${filter.value}`);
  }
  return { ok: true as const, rows: [...collected.values()], executed };
}

function scoreCandidate(row: Candidate, profile: ProfileRow): MatchResult {
  const subject = buildSubject(profile);
  const eligibility = buildEligibilitySubject(profile);
  const result = calculateMatch(row as unknown as Parameters<typeof calculateMatch>[0], subject);
  const opportunity = normalizeOpportunity(row);
  if (!opportunity) throw new Error('Opportunity does not satisfy the current contract.');
  if (!result.requirementAssessment) {
    // Older database rows can have no requirements object. Preserve the explicit
    // unknown assessment rather than infer eligibility from a high score.
    result.requirementAssessment = calculateMatch({ ...row, requirements: parseRequirements(row.requirements) }, { ...subject, ...eligibility }).requirementAssessment;
  }
  return result;
}

export async function GET(request: Request) {
  const context = await authenticatedMatchContext();
  if (!context.ok) return context.response;
  const params = new URL(request.url).searchParams;
  const limit = Number(params.get('limit') ?? 60);
  const minScore = Number(params.get('minScore') ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > PERSIST_LIMIT) return apiError('limit must be an integer from 1 to 60.', 400);
  if (!Number.isInteger(minScore) || minScore < 0 || minScore > 100) return apiError('minScore must be an integer from 0 to 100.', 400);
  const stored = await readStoredMatches(context.supabase, context.user.id, limit, minScore);
  if (!stored.ok) return stored.response;
  return apiJson({ matches: stored.matches, count: stored.matches.length, source: 'persisted', engineVersion: 'requirements-v2' });
}

export async function POST() {
  const context = await authenticatedMatchContext();
  if (!context.ok) return context.response;
  const profileRead = await readProfile(context.supabase, context.user.id);
  if (!profileRead.ok) return profileRead.response;
  const profile = profileRead.profile;
  if (!profile.onboarding_completed) return apiError('Complete onboarding before running matches.', 422);
  if (!Array.isArray(profile.skills) || profile.skills.filter((skill) => typeof skill === 'string' && skill.trim()).length === 0) {
    return apiError('Add at least one skill to your profile before matching. Pathify will not invent a profile or an eligibility result.', 422);
  }

  const candidates = await fetchCandidates(context.supabase, profile);
  if (!candidates.ok) return candidates.response;
  if (candidates.rows.length === 0) {
    const cleared = await withTimeout(context.supabase.rpc('replace_own_matches', { payload: [] }), 5000, 'Clear stale matches').catch(() => null);
    if (!cleared || cleared.error) return apiError('The active catalog is empty, but stale recommendations could not be cleared.', 503);
    return apiJson({ matched: 0, candidates: 0, results: [], message: 'No active opportunity listings are available. No substitute listings were used.' });
  }

  const scored = candidates.rows.flatMap((row) => {
    try { return [{ row, result: scoreCandidate(row, profile) }]; }
    catch { return []; }
  });
  if (scored.length === 0) return apiError('No catalog candidate could be evaluated against the current schema.', 503);

  const requirementPenalty = (result: MatchResult) => result.requirementAssessment?.decision === 'requirements_not_met' ? 1 : 0;
  const ordered = scored.sort((a, b) => requirementPenalty(a.result) - requirementPenalty(b.result) || b.result.score - a.result.score).slice(0, PERSIST_LIMIT);
  const payload = ordered.map(({ row, result }) => ({
    opportunity_url: row.application_url,
    score: result.score,
    matched_skills: result.matched,
    skill_gap: result.gap,
    breakdown: result.breakdown,
    explanation: result.explanation,
    requirement_summary: result.requirementAssessment ?? {},
  }));
  const persisted = await withTimeout(context.supabase.rpc('replace_own_matches', { payload }), 8000, 'Match persistence').catch(() => null);
  if (!persisted) return apiError('Matches were computed but could not be saved in time.', 503);
  if (persisted.error) return databaseApiError('Matches were computed but could not be saved. Apply the latest migration and try again.', persisted.error);

  return apiJson({
    matched: ordered.length,
    candidates: candidates.rows.length,
    plan: candidates.executed,
    scoringFailures: candidates.rows.length - scored.length,
    persisted: true,
    engineVersion: 'requirements-v2',
    results: ordered.map(({ row, result }) => ({
      ...normalizeOpportunity(row),
      match: { score: result.score, matched: result.matched, gap: result.gap, breakdown: result.breakdown, explanation: result.explanation, requirementAssessment: result.requirementAssessment },
    })),
  });
}
