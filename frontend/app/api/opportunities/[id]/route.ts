import { apiError, apiJson, databaseApiError } from '@/lib/api';
import { withTimeout } from '@/lib/http';
import { normalizeOpportunity } from '@/lib/opportunities';
import { sanitizeExternalUrl } from '@/lib/security';
import { assessRequirements } from '@/lib/requirements';
import { buildEligibilitySubject, type ProfileRow } from '@/lib/profile-subject';
import { matchResultFromStored } from '@/lib/matching';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';

export const runtime = 'nodejs';
const COLUMNS = 'application_url, source_url, canonical_url, title, organization, location, opportunity_type, work_mode, skills_required, verification_status, discovered_at, first_seen_at, deadline, amount, description, source_domain, source_platform, requirements, last_checked_at, is_active, record_kind';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let applicationUrl: string | null;
  try { applicationUrl = sanitizeExternalUrl(decodeURIComponent(id)); } catch { applicationUrl = null; }
  if (!applicationUrl) return apiError('Invalid opportunity identifier.', 400);
  if (!getSupabasePublicConfig()) return apiError('The opportunity service is not configured. No substitute listing is available.', 503);

  try {
    const supabase = await createClient();
    const userResult = await withTimeout(supabase.auth.getUser(), 5000, 'Opportunity auth read').catch(() => null);
    if (!userResult) return apiError('Authentication could not be checked in time.', 503);
    if (userResult.error) return apiError('Authentication is temporarily unavailable.', 503);
    const user = userResult.data.user;

    const opportunityResult = await withTimeout(supabase.from('opportunities_cache').select(COLUMNS).eq('application_url', applicationUrl).eq('record_kind', 'opportunity').eq('is_active', true).neq('verification_status', 'rejected').maybeSingle(), 5000, 'Opportunity detail read').catch(() => null);
    if (!opportunityResult) return apiError('This opportunity took too long to load.', 503);
    if (opportunityResult.error) return databaseApiError('This opportunity is unavailable.', opportunityResult.error);
    if (!opportunityResult.data) return apiError('Opportunity not found or no longer active.', 404);
    const opportunity = normalizeOpportunity(opportunityResult.data as Record<string, unknown>);
    if (!opportunity) return apiError('This listing does not satisfy the current opportunity contract.', 503);

    const today = new Date().toISOString().slice(0, 10);
    if (opportunity.deadline && opportunity.deadline < today) return apiError('This opportunity has expired.', 410);

    let match = null;
    let tracker = { saved: false, id: null as string | null, stage: null as string | null };
    let eligibility = assessRequirements(opportunity, { skills: [], country: null, nationality: null, residency: null, age: null, educationLevel: null, fieldOfStudy: null, academicLevel: null, yearsExperience: null, fundingRequired: null });

    if (user) {
      const [profileResult, matchResult, trackerResult] = await Promise.all([
        withTimeout(supabase.from('user_profiles').select('name, country, role, skills, goals, metadata').eq('id', user.id).maybeSingle(), 5000, 'Eligibility profile read').catch(() => null),
        withTimeout(supabase.from('user_opportunity_matches').select('score, matched_skills, skill_gap, breakdown, explanation, requirement_summary').eq('user_id', user.id).eq('opportunity_url', applicationUrl).maybeSingle(), 5000, 'Opportunity match read').catch(() => null),
        withTimeout(supabase.from('saved_jobs').select('id, stage').eq('user_id', user.id).eq('job_url', applicationUrl).maybeSingle(), 5000, 'Opportunity saved-state read').catch(() => null),
      ]);
      if (!profileResult || !matchResult || !trackerResult) return apiError('Some opportunity details took too long to load.', 503);
      if (profileResult.error || matchResult.error || trackerResult.error) return apiError('Your saved or matched state is temporarily unavailable.', 503);
      if (profileResult.data) eligibility = assessRequirements(opportunity, buildEligibilitySubject(profileResult.data as ProfileRow));
      match = matchResult.data ? matchResultFromStored(matchResult.data as Record<string, unknown>) : null;
      if (trackerResult.data) tracker = { saved: true, id: trackerResult.data.id, stage: trackerResult.data.stage ?? 'wishlist' };
    }

    return apiJson({ opportunity, match: match ? { ...match, requirementAssessment: match.requirementAssessment ?? eligibility } : null, eligibility, matchSource: match ? 'persisted' : 'none', tracker, signedIn: Boolean(user) });
  } catch {
    return apiError('This opportunity is temporarily unavailable.', 503);
  }
}
