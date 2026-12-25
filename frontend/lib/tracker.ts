/** The single application-tracker domain model. */
export const TRACKER_STAGES = ['wishlist', 'applied', 'interviewing', 'offer', 'accepted', 'rejected', 'withdrawn'] as const;
export type TrackerStage = (typeof TRACKER_STAGES)[number];
const STAGE_SET = new Set<string>(TRACKER_STAGES);
export function isTrackerStage(value: unknown): value is TrackerStage { return typeof value === 'string' && STAGE_SET.has(value); }
export function coerceStage(value: unknown): TrackerStage { return isTrackerStage(value) ? value : 'wishlist'; }

export const TRACKER_PRIORITIES = ['low', 'normal', 'high'] as const;
export type TrackerPriority = (typeof TRACKER_PRIORITIES)[number];

export interface StageMeta { label: string; short: string; description: string; accent: string; dot: string; terminal: boolean; }
export const STAGE_META: Record<TrackerStage, StageMeta> = {
  wishlist: { label: 'Wishlist', short: 'Wish', description: 'Saved, not yet applied', accent: 'text-zinc-400 border-white/10 bg-white/[0.03]', dot: 'bg-zinc-500', terminal: false },
  applied: { label: 'Applied', short: 'Applied', description: 'Application submitted', accent: 'text-violet-300 border-violet-400/25 bg-violet-400/10', dot: 'bg-violet-400', terminal: false },
  interviewing: { label: 'Interviewing', short: 'Interview', description: 'In conversation with the team', accent: 'text-sky-300 border-sky-400/25 bg-sky-400/10', dot: 'bg-sky-400', terminal: false },
  offer: { label: 'Offer', short: 'Offer', description: 'Offer received', accent: 'text-amber-300 border-amber-400/25 bg-amber-400/10', dot: 'bg-amber-400', terminal: false },
  accepted: { label: 'Accepted', short: 'Accepted', description: 'Offer accepted', accent: 'text-emerald-300 border-emerald-400/25 bg-emerald-400/10', dot: 'bg-emerald-400', terminal: true },
  rejected: { label: 'Rejected', short: 'Rejected', description: 'Application declined', accent: 'text-rose-300 border-rose-400/25 bg-rose-400/10', dot: 'bg-rose-400', terminal: true },
  withdrawn: { label: 'Withdrawn', short: 'Withdrawn', description: 'You stepped back', accent: 'text-zinc-500 border-white/10 bg-white/[0.02]', dot: 'bg-zinc-600', terminal: true },
};
export const PIPELINE_STAGES: TrackerStage[] = ['wishlist', 'applied', 'interviewing', 'offer', 'accepted'];
export const CLOSED_STAGES: TrackerStage[] = ['rejected', 'withdrawn'];

export interface TrackedOpportunity {
  id: string;
  jobUrl: string;
  stage: TrackerStage;
  notes: string;
  createdAt: string | null;
  updatedAt: string | null;
  statusChangedAt: string | null;
  appliedAt: string | null;
  completedAt: string | null;
  deadline: string | null;
  nextAction: string | null;
  progress: number;
  priority: TrackerPriority;
  archivedAt: string | null;
  title: string;
  organization: string | null;
  location: string | null;
  opportunityType: string | null;
  matchScore: number | null;
  source: 'catalog' | 'user_entered';
}

export interface ApplicationEvent {
  id: string;
  savedJobId: string;
  fromStage: TrackerStage | null;
  toStage: TrackerStage;
  note: string | null;
  createdAt: string;
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseTrackedRow(row: Record<string, unknown>): TrackedOpportunity | null {
  const id = typeof row.id === 'string' ? row.id : '';
  const jobUrl = typeof row.job_url === 'string' ? row.job_url : '';
  if (!id || !jobUrl) return null;
  const data = row.job_data && typeof row.job_data === 'object' && !Array.isArray(row.job_data) ? row.job_data as Record<string, unknown> : {};
  const str = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;
  const priority = str(row.priority);
  return {
    id, jobUrl,
    stage: coerceStage(row.stage ?? data.stage),
    notes: typeof row.notes === 'string' ? row.notes : str(data.notes) ?? '',
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at) ?? str(row.created_at),
    statusChangedAt: str(row.status_changed_at),
    appliedAt: str(row.applied_at),
    completedAt: str(row.completed_at),
    deadline: isIsoDate(row.deadline) ? row.deadline : isIsoDate(data.deadline) ? data.deadline : null,
    nextAction: str(row.next_action),
    progress: typeof row.progress === 'number' ? Math.max(0, Math.min(100, row.progress)) : 0,
    priority: priority === 'low' || priority === 'high' ? priority : 'normal',
    archivedAt: str(row.archived_at),
    title: str(data.title) ?? 'Untitled application',
    organization: str(data.organization),
    location: str(data.location),
    opportunityType: str(data.opportunity_type),
    matchScore: typeof data.match_score === 'number' ? data.match_score : null,
    source: data.source === 'user_entered' ? 'user_entered' : 'catalog',
  };
}

export function parseApplicationEvent(row: Record<string, unknown>): ApplicationEvent | null {
  if (typeof row.id !== 'string' || typeof row.saved_job_id !== 'string' || !isTrackerStage(row.to_stage) || typeof row.created_at !== 'string') return null;
  return { id: row.id, savedJobId: row.saved_job_id, fromStage: isTrackerStage(row.from_stage) ? row.from_stage : null, toStage: row.to_stage, note: typeof row.note === 'string' ? row.note : null, createdAt: row.created_at };
}

export function daysUntil(deadline: string | null): number | null {
  if (!isIsoDate(deadline)) return null;
  const parsed = Date.parse(`${deadline}T00:00:00Z`);
  return Math.ceil((parsed - Date.now()) / 86_400_000);
}
export function deadlineUrgency(deadline: string | null): 'none' | 'passed' | 'urgent' | 'soon' | 'normal' {
  const days = daysUntil(deadline);
  if (days === null) return 'none';
  if (days < 0) return 'passed';
  if (days <= 3) return 'urgent';
  if (days <= 14) return 'soon';
  return 'normal';
}
