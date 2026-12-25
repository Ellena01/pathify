import { apiError, apiJson, databaseApiError, readJsonObject, requireApiUser } from '@/lib/api';
import { profileForClient } from '@/lib/profile-validation';
import { withTimeout } from '@/lib/http';

export const runtime = 'nodejs';

const PASSPORT_COLUMNS = 'id, name, role, country, skills, goals, passport_id, passport_share_slug, is_passport_public, passport_issued_at, onboarding_completed, metadata, jurisdiction, account_type';

export async function GET() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const result = await withTimeout(
    auth.supabase.from('user_profiles').select(PASSPORT_COLUMNS).eq('id', auth.user.id).maybeSingle(),
    5000,
    'Passport read'
  ).catch(() => null);
  if (!result) return apiError('Your Passport could not be loaded in time.', 503);
  if (result.error) return databaseApiError('Your Passport is unavailable.', result.error);
  if (!result.data) return apiError('Your profile has not been created yet.', 404);

  let row = result.data as Record<string, unknown>;
  if (!row.passport_id && row.account_type === 'individual') {
    const issued = await withTimeout(auth.supabase.rpc('reissue_own_passport'), 5000, 'Passport issue').catch(() => null);
    if (!issued || issued.error) {
      return apiError('Your Passport identifier could not be issued.', 503, 'Apply the latest Supabase migrations and try again.');
    }
    const issuedRow = Array.isArray(issued.data) ? issued.data[0] : issued.data;
    if (!issuedRow?.passport_id) return apiError('Your Passport identifier was not returned by the database.', 503);
    row = { ...row, passport_id: issuedRow.passport_id, passport_issued_at: issuedRow.passport_issued_at };
  }

  return apiJson({ passport: profileForClient(row) });
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;
  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;
  const action = parsed.body.action;

  if (action === 'regenerate_passport') {
    const result = await withTimeout(auth.supabase.rpc('reissue_own_passport'), 5000, 'Passport reissue').catch(() => null);
    if (!result) return apiError('Passport reissue timed out.', 503);
    if (result.error) {
      const forbidden = result.error.code === '42501';
      return apiError(forbidden ? 'Passports are issued to individual accounts only.' : 'Your Passport could not be reissued.', forbidden ? 403 : 503);
    }
    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    return apiJson({ passport: row });
  }

  if (action === 'toggle_public') {
    if (typeof parsed.body.is_public !== 'boolean') return apiError('is_public must be a boolean.', 400);
    const result = await withTimeout(
      auth.supabase.rpc('set_own_passport_public', { next_public: parsed.body.is_public }),
      5000,
      'Passport sharing update'
    ).catch(() => null);
    if (!result) return apiError('Passport sharing update timed out.', 503);
    if (result.error) {
      const forbidden = result.error.code === '42501';
      return apiError(forbidden ? 'Only completed individual profiles can publish a Passport.' : 'Passport sharing could not be updated.', forbidden ? 403 : 503);
    }
    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    return apiJson({ passport: row });
  }

  if (action === 'regenerate_slug') {
    const result = await withTimeout(
      auth.supabase.rpc('generate_share_slug', { uid: auth.user.id }),
      5000,
      'Share link rotation'
    ).catch(() => null);
    if (!result) return apiError('Share link rotation timed out.', 503);
    if (result.error) return apiError('Your share link could not be rotated.', 503);
    if (typeof result.data !== 'string' || !result.data) return apiError('The database did not return a share link.', 503);
    return apiJson({ passport_share_slug: result.data });
  }

  return apiError('Unknown Passport action.', 400);
}
