import { apiError, apiJson, databaseApiError, isUuid, readJsonObject, requireApiUser } from '@/lib/api';
import { withTimeout } from '@/lib/http';
import { sanitizeExternalUrl } from '@/lib/security';
import { isIsoDate, isTrackerStage, parseApplicationEvent, parseTrackedRow, TRACKER_PRIORITIES, type TrackerPriority } from '@/lib/tracker';

export const runtime = 'nodejs';
const COLUMNS = 'id, job_url, job_data, stage, notes, applied_at, deadline, next_action, progress, priority, completed_at, status_changed_at, archived_at, created_at, updated_at';

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const id = new URL(request.url).searchParams.get('id');
  if (id && !isUuid(id)) return apiError('Invalid application identifier.', 400);

  try {
    let query = auth.supabase.from('saved_jobs').select(COLUMNS).eq('user_id', auth.user.id).order('updated_at', { ascending: false });
    if (id) query = query.eq('id', id);
    const result = await withTimeout(query, 5000, 'Application tracker read').catch(() => null);
    if (!result) return apiError('Your application tracker took too long to load.', 503);
    if (result.error) return databaseApiError('Your application tracker is unavailable.', result.error);
    const items = (result.data ?? []).map((row) => parseTrackedRow(row as Record<string, unknown>)).filter((row) => row !== null);
    if (id && items.length === 0) return apiError('Application not found.', 404);

    let history = [] as ReturnType<typeof parseApplicationEvent>[];
    if (id && items[0]) {
      const events = await withTimeout(auth.supabase.from('application_events').select('id, saved_job_id, from_stage, to_stage, note, created_at').eq('saved_job_id', id).eq('user_id', auth.user.id).order('created_at', { ascending: true }), 5000, 'Application history read').catch(() => null);
      if (!events || events.error) return apiError('Application history is unavailable.', 503);
      history = (events.data ?? []).map((row) => parseApplicationEvent(row as Record<string, unknown>));
    }
    return apiJson({ items, count: items.length, ...(id ? { history } : {}) });
  } catch {
    return apiError('Your application tracker is temporarily unavailable.', 503);
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  if (typeof body.id === 'string') return updateApplication(body, auth.user.id, auth.supabase);
  return createApplication(body, auth.user.id, auth.supabase);
}

async function createApplication(body: Record<string, unknown>, userId: string, supabase: Awaited<ReturnType<typeof requireApiUser>> extends infer T ? T extends { ok: true; supabase: infer S } ? S : never : never) {
  const applicationUrl = sanitizeExternalUrl(body.application_url);
  if (!applicationUrl) return apiError('A valid http(s) application_url is required.', 400);
  const stage = body.stage ?? 'wishlist';
  if (!isTrackerStage(stage)) return apiError('Invalid application stage.', 400);
  const manual = body.manual === true;

  let jobData: Record<string, unknown>;
  let deadline: string | null = null;
  if (manual) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length < 1 || title.length > 200) return apiError('A manual application requires a title of 1–200 characters.', 400);
    jobData = {
      title,
      organization: typeof body.organization === 'string' ? body.organization.trim().slice(0, 160) : null,
      location: typeof body.location === 'string' ? body.location.trim().slice(0, 160) : null,
      opportunity_type: null,
      source: 'user_entered',
    };
  } else {
    const found = await withTimeout(supabase.from('opportunities_cache').select('application_url, title, organization, location, opportunity_type, deadline, match_score').eq('application_url', applicationUrl).eq('record_kind', 'opportunity').eq('is_active', true).neq('verification_status', 'rejected').maybeSingle(), 5000, 'Opportunity save lookup').catch(() => null);
    if (!found || found.error) return apiError('The opportunity could not be verified for saving.', 503);
    if (!found.data) return apiError('This opportunity is not in the active catalog. Save it as a manual application instead.', 404);
    const opportunity = found.data;
    jobData = {
      title: opportunity.title,
      organization: opportunity.organization,
      location: opportunity.location,
      opportunity_type: opportunity.opportunity_type,
      deadline: isIsoDate(opportunity.deadline) ? opportunity.deadline : null,
      source: 'catalog',
    };
    deadline = isIsoDate(opportunity.deadline) ? opportunity.deadline : null;
  }

  if (body.deadline !== undefined) {
    if (body.deadline !== null && !isIsoDate(body.deadline)) return apiError('Deadline must be a real calendar date in YYYY-MM-DD format.', 400);
    deadline = body.deadline as string | null;
  }
  const appliedAt = parseOptionalTimestamp(body.applied_at, 'applied_at');
  if (!appliedAt.ok) return appliedAt.response;
  const progress = parseProgress(body.progress);
  if (!progress.ok) return progress.response;
  const priority = parsePriority(body.priority);
  if (!priority.ok) return priority.response;
  const notes = parseNotes(body.notes);
  if (!notes.ok) return notes.response;

  const result = await withTimeout(supabase.from('saved_jobs').insert({
    user_id: userId,
    job_url: applicationUrl,
    job_data: jobData,
    stage,
    notes: notes.value,
    applied_at: appliedAt.value,
    deadline,
    progress: progress.value,
    priority: priority.value,
    next_action: parseNextAction(body.next_action),
  }).select(COLUMNS).single(), 5000, 'Application save').catch(() => null);
  if (!result) return apiError('Saving this application timed out.', 503);
  if (result.error) {
    if (result.error.code === '23505') {
      const existing = await withTimeout(supabase.from('saved_jobs').select(COLUMNS).eq('user_id', userId).eq('job_url', applicationUrl).maybeSingle(), 5000, 'Existing application lookup').catch(() => null);
      if (existing?.data) return apiJson({ item: parseTrackedRow(existing.data as Record<string, unknown>), existing: true });
    }
    return databaseApiError('This application could not be saved.', result.error);
  }
  return apiJson({ item: parseTrackedRow(result.data as Record<string, unknown>), existing: false }, 201);
}

async function updateApplication(body: Record<string, unknown>, userId: string, supabase: Extract<Awaited<ReturnType<typeof requireApiUser>>, { ok: true }>['supabase']) {
  if (!isUuid(body.id)) return apiError('Invalid application identifier.', 400);
  const update: Record<string, unknown> = {};
  if (body.stage !== undefined) {
    if (!isTrackerStage(body.stage)) return apiError('Invalid application stage.', 400);
    update.stage = body.stage;
  }
  if (body.notes !== undefined) {
    const notes = parseNotes(body.notes);
    if (!notes.ok) return notes.response;
    update.notes = notes.value;
  }
  if (body.applied_at !== undefined) {
    const appliedAt = parseOptionalTimestamp(body.applied_at, 'applied_at');
    if (!appliedAt.ok) return appliedAt.response;
    update.applied_at = appliedAt.value;
  }
  if (body.deadline !== undefined) {
    if (body.deadline !== null && !isIsoDate(body.deadline)) return apiError('Deadline must be a real calendar date in YYYY-MM-DD format.', 400);
    update.deadline = body.deadline;
  }
  if (body.progress !== undefined) {
    const progress = parseProgress(body.progress);
    if (!progress.ok) return progress.response;
    update.progress = progress.value;
  }
  if (body.priority !== undefined) {
    const priority = parsePriority(body.priority);
    if (!priority.ok) return priority.response;
    update.priority = priority.value;
  }
  if (body.next_action !== undefined) update.next_action = parseNextAction(body.next_action);
  if (body.title !== undefined || body.organization !== undefined || body.location !== undefined) {
    const existing = await withTimeout(supabase.from('saved_jobs').select('job_data').eq('id', body.id).eq('user_id', userId).maybeSingle(), 5000, 'Manual application lookup').catch(() => null);
    if (!existing || existing.error) return apiError('This application could not be checked.', 503);
    if (!existing.data) return apiError('Application not found.', 404);
    const currentData = existing.data.job_data && typeof existing.data.job_data === 'object' && !Array.isArray(existing.data.job_data) ? existing.data.job_data as Record<string, unknown> : {};
    if (currentData.source !== 'user_entered') return apiError('Catalog application details come from the source listing and cannot be edited manually.', 409);
    const title = body.title !== undefined ? (typeof body.title === 'string' ? body.title.trim() : '') : String(currentData.title ?? '');
    if (!title || title.length > 200) return apiError('A manual application requires a title of 1–200 characters.', 400);
    const optional = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) || null : null;
    update.job_data = { ...currentData, title, ...(body.organization !== undefined ? { organization: optional(body.organization, 160) } : {}), ...(body.location !== undefined ? { location: optional(body.location, 160) } : {}) };
  }
  if (body.archived !== undefined) {
    if (typeof body.archived !== 'boolean') return apiError('archived must be a boolean.', 400);
    update.archived_at = body.archived ? new Date().toISOString() : null;
  }
  if (Object.keys(update).length === 0) return apiError('No valid application fields were supplied.', 400);

  const result = await withTimeout(supabase.from('saved_jobs').update(update).eq('id', body.id).eq('user_id', userId).select(COLUMNS).maybeSingle(), 5000, 'Application update').catch(() => null);
  if (!result) return apiError('Updating this application timed out.', 503);
  if (result.error) return databaseApiError('This application could not be updated.', result.error);
  if (!result.data) return apiError('Application not found.', 404);
  return apiJson({ item: parseTrackedRow(result.data as Record<string, unknown>) });
}

export async function DELETE(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const jobUrl = sanitizeExternalUrl(url.searchParams.get('url'));
  if (!id && !jobUrl) return apiError('Supply an application id or opportunity URL.', 400);
  if (id && !isUuid(id)) return apiError('Invalid application identifier.', 400);
  let query = auth.supabase.from('saved_jobs').delete({ count: 'exact' }).eq('user_id', auth.user.id);
  query = id ? query.eq('id', id) : query.eq('job_url', jobUrl!);
  const result = await withTimeout(query, 5000, 'Application removal').catch(() => null);
  if (!result) return apiError('Removing this application timed out.', 503);
  if (result.error) return databaseApiError('This application could not be removed.', result.error);
  if (!result.count) return apiError('Application not found.', 404);
  return apiJson({ removed: result.count });
}

function parseOptionalTimestamp(value: unknown, field: string): { ok: true; value: string | null } | { ok: false; response: Response } {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value)) || new Date(value).toISOString() === 'Invalid Date') return { ok: false, response: apiError(`${field} must be a valid ISO date/time.`, 400) };
  return { ok: true, value: new Date(value).toISOString() };
}
function parseNotes(value: unknown): { ok: true; value: string } | { ok: false; response: Response } {
  if (value === undefined) return { ok: true, value: '' };
  if (typeof value !== 'string' || value.length > 4000) return { ok: false, response: apiError('Notes must be text of at most 4000 characters.', 400) };
  return { ok: true, value: value.trim() };
}
function parseProgress(value: unknown): { ok: true; value: number } | { ok: false; response: Response } {
  if (value === undefined) return { ok: true, value: 0 };
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) return { ok: false, response: apiError('Progress must be an integer from 0 to 100.', 400) };
  return { ok: true, value };
}
function parsePriority(value: unknown): { ok: true; value: TrackerPriority } | { ok: false; response: Response } {
  if (value === undefined) return { ok: true, value: 'normal' };
  if (typeof value !== 'string' || !(TRACKER_PRIORITIES as readonly string[]).includes(value)) return { ok: false, response: apiError('Priority must be low, normal or high.', 400) };
  return { ok: true, value: value as TrackerPriority };
}
function parseNextAction(value: unknown): string | null {
  return typeof value === 'string' ? value.trim().slice(0, 500) || null : null;
}
