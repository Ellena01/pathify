import type { MatchedOpportunity } from '@/app/hooks/usePrecomputedMatches';
import type { CardOpportunity } from '@/components/opportunities/OpportunityCard';
import { normalizeOpportunity } from '@/lib/opportunities';

export function matchedOpportunity(row: MatchedOpportunity): CardOpportunity | null {
  const opportunity = normalizeOpportunity({
    ...row, id: row.application_url, record_kind: 'opportunity', is_active: true,
    first_seen_at: row.discovered_at,
    work_mode: row.opportunity_type === 'jobs_remote' ? 'remote' : row.opportunity_type === 'jobs_hybrid' ? 'hybrid' : row.opportunity_type === 'jobs_onsite' ? 'onsite' : 'unknown',
    requirements: row.requirements ?? {},
  });
  return opportunity ? { ...opportunity, match: row.match } : null;
}
