import { OPPORTUNITY_TYPES, normalizeOpportunity, type Opportunity } from './opportunities';
import { calculateMatch, type MatchResult, type MatchSubject } from './matching';
import { buildSubject, type ProfileRow } from './profile-subject';
import { canonicalizeSkillList } from './taxonomy';

export interface NavigatorInput { message: string; conversationId: string | null; }
export interface NavigatorOpportunity extends Opportunity { match_score: number; matched_skills: string[]; skill_gap: string[]; breakdown: MatchResult['breakdown']; explanation: string; requirementAssessment: MatchResult['requirementAssessment']; }
export interface NavigatorReply { conversationId: string; message: { id: string; role: 'assistant'; content: string; model: string; created_at: string }; opportunities: NavigatorOpportunity[]; mode: 'gemini' | 'catalog-search'; warning?: string; }

export function parseNavigatorInput(body: Record<string, unknown>): { ok: true; value: NavigatorInput } | { ok: false; error: string } {
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 2000) return { ok: false, error: 'Enter a message between 1 and 2000 characters.' };
  const conversationId = typeof body.conversationId === 'string' && body.conversationId.trim() ? body.conversationId.trim() : null;
  if (conversationId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)) return { ok: false, error: 'Invalid conversation identifier.' };
  return { ok: true, value: { message, conversationId } };
}

const TYPE_TERMS: Array<[string, RegExp]> = [
  ['internships', /internship|internships|\bintern\b/i], ['hackathons', /hackathons?/i],
  ['fellowships', /fellowships?/i], ['scholarships', /scholarships?|bursar/i],
  ['grants', /\bgrants?\b|funding/i], ['conferences', /conferences?|summit/i],
  ['events', /events?|meetups?/i], ['startup_funding', /startup funding|seed funding/i],
  ['jobs_remote', /remote jobs?|work from home/i], ['jobs_hybrid', /hybrid jobs?/i],
  ['jobs_onsite', /on[- ]?site jobs?/i],
];

export function catalogFiltersFromMessage(message: string): { type?: string; location?: string; query?: string } {
  const type = TYPE_TERMS.find(([, pattern]) => pattern.test(message))?.[0];
  const locations = ['Nigeria', 'Lagos', 'Abuja', 'Kenya', 'Nairobi', 'Ghana', 'Accra', 'Africa', 'Rwanda', 'South Africa', 'Remote'];
  const location = locations.find((item) => new RegExp(`\\b${item.replace(' ', '\\s+')}\\b`, 'i').test(message));
  const skillTerms = ['React', 'TypeScript', 'Python', 'Machine Learning', 'Data Science', 'UI/UX', 'Figma', 'Node.js', 'PostgreSQL', 'AWS'];
  const query = skillTerms.find((item) => new RegExp(item.replace('/', '\\/'), 'i').test(message));
  return { ...(type ? { type } : {}), ...(location ? { location } : {}), ...(query ? { query } : {}) };
}

export function rankNavigatorOpportunities(rows: Record<string, unknown>[], profile: ProfileRow, message: string): NavigatorOpportunity[] {
  const subject = buildSubject(profile);
  const filters = catalogFiltersFromMessage(message);
  return rows.map(normalizeOpportunity).filter((item): item is Opportunity => item !== null)
    .filter((item) => !filters.type || item.opportunity_type === filters.type)
    .filter((item) => !filters.location || filters.location === 'Remote' ? item.work_mode === 'remote' || /remote/i.test(item.location ?? '') : `${item.location ?? ''} ${item.description ?? ''}`.toLowerCase().includes(filters.location.toLowerCase()))
    .filter((item) => !filters.query || `${item.title} ${item.description ?? ''} ${item.skills_required.join(' ')}`.toLowerCase().includes(filters.query.toLowerCase()))
    .map((opportunity) => { const result = calculateMatch(opportunity as unknown as Record<string, unknown>, subject); return { ...opportunity, match_score: result.score, matched_skills: result.matched, skill_gap: result.gap, breakdown: result.breakdown, explanation: result.explanation, requirementAssessment: result.requirementAssessment }; })
    .sort((a, b) => b.match_score - a.match_score || a.title.localeCompare(b.title)).slice(0, 10);
}

export function subjectFromProfile(profile: ProfileRow): MatchSubject {
  const subject = buildSubject(profile);
  return { ...subject, skills: canonicalizeSkillList(subject.skills) };
}

export function catalogExplanation(count: number, aiConfigured: boolean): string {
  if (!aiConfigured) return count ? `AI Navigator is not configured, so I used deterministic catalog search. I found ${count} listing${count === 1 ? '' : 's'} ranked against your self-reported profile. This is profile alignment, not an eligibility guarantee.` : 'AI Navigator is not configured, so I used deterministic catalog search. No active listings matched this request. Try broader keywords or browse the full catalog.';
  return count ? `Gemini could not complete this request, so deterministic catalog search found ${count} listing${count === 1 ? '' : 's'} ranked against your self-reported profile. This is profile alignment, not an eligibility guarantee.` : 'Gemini could not complete this request, and deterministic catalog search found no matching active listings. Try broader keywords or browse the full catalog.';
}
