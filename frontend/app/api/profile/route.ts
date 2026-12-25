import { apiError, apiJson, databaseApiError, readJsonObject, requireApiUser } from '@/lib/api';
import { mergeMetadata, profileForClient, profilePatchSchema, profileValidationMessage } from '@/lib/profile-validation';
import { withTimeout } from '@/lib/http';
import { sanitizeExternalUrl } from '@/lib/security';

export const runtime = 'nodejs';

const PROFILE_COLUMNS = 'id, name, role, country, skills, goals, passport_id, passport_share_slug, is_passport_public, passport_issued_at, onboarding_completed, metadata, jurisdiction, is_admin, account_type, org_name, org_website, org_focus, org_skills, org_geo, alert_opt_in, alert_threshold';

export async function GET() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const result = await withTimeout(
    auth.supabase.from('user_profiles').select(PROFILE_COLUMNS).eq('id', auth.user.id).maybeSingle(),
    5000,
    'Profile read'
  ).catch(() => null);
  if (!result) return apiError('Your profile could not be loaded in time.', 503);
  if (result.error) return databaseApiError('Your profile is unavailable.', result.error);
  if (!result.data) return apiError('Your profile has not been created yet.', 404);

  return apiJson({ profile: profileForClient(result.data) });
}

export async function PATCH(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;

  const validated = profilePatchSchema.safeParse(parsed.body);
  if (!validated.success) return apiError('Please correct the highlighted profile fields.', 422, profileValidationMessage(validated.error));
  const patch = validated.data;

  const currentResult = await withTimeout(
    auth.supabase.from('user_profiles').select(PROFILE_COLUMNS).eq('id', auth.user.id).maybeSingle(),
    5000,
    'Profile update lookup'
  ).catch(() => null);
  if (!currentResult) return apiError('Your profile could not be checked in time.', 503);
  if (currentResult.error) return databaseApiError('Your profile is unavailable.', currentResult.error);
  if (!currentResult.data) return apiError('Your profile has not been created yet.', 404);
  const current = currentResult.data as Record<string, unknown>;

  if (patch.org_website) {
    const safe = sanitizeExternalUrl(patch.org_website);
    if (!safe) return apiError('Organization website must be a valid http(s) URL.', 422);
    patch.org_website = safe;
  }

  if (patch.is_passport_public === true) {
    if (current.account_type !== 'individual') return apiError('Only individual accounts can publish a Talent Passport.', 403);
    if (!current.onboarding_completed) return apiError('Complete onboarding before sharing your Passport.', 409);
    const hasName = typeof current.name === 'string' && current.name.trim().length > 0;
    const hasPublicFields = hasName || patch.name;
    if (!hasPublicFields) return apiError('Add your name before publishing your Passport.', 422);
  }

  if (patch.onboarding_completed) {
    const accountType = current.account_type;
    const name = patch.name ?? (typeof current.name === 'string' ? current.name : '');
    const role = patch.role ?? (typeof current.role === 'string' ? current.role : '');
    const country = patch.country ?? (typeof current.country === 'string' ? current.country : '');
    const skills = patch.skills ?? (Array.isArray(current.skills) ? current.skills : []);
    const goals = patch.goals ?? (Array.isArray(current.goals) ? current.goals : []);
    const orgName = patch.org_name ?? (typeof current.org_name === 'string' ? current.org_name : '');
    const orgFocus = patch.org_focus ?? (Array.isArray(current.org_focus) ? current.org_focus : []);
    const orgSkills = patch.org_skills ?? (Array.isArray(current.org_skills) ? current.org_skills : []);
    const orgGeo = patch.org_geo ?? (Array.isArray(current.org_geo) ? current.org_geo : []);
    const complete = accountType === 'individual'
      ? Boolean(name && role && country && skills.length > 0 && goals.length > 0)
      : Boolean(name && orgName && orgFocus.length > 0 && orgSkills.length > 0 && orgGeo.length > 0);
    if (!complete) return apiError('Complete the required profile fields before finishing onboarding.', 422);
  }

  const update: Record<string, unknown> = { ...patch };
  if (patch.metadata) update.metadata = mergeMetadata(current.metadata as Record<string, unknown> | null, patch.metadata);

  const result = await withTimeout(
    auth.supabase.from('user_profiles').update(update).eq('id', auth.user.id).select(PROFILE_COLUMNS).single(),
    5000,
    'Profile save'
  ).catch(() => null);
  if (!result) return apiError('Your profile could not be saved in time. Your edits have not been confirmed.', 503);
  if (result.error) return databaseApiError('Your profile changes were not saved.', result.error);

  return apiJson({ profile: profileForClient(result.data), saved: true });
}
