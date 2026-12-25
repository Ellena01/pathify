import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { withTimeout } from '@/lib/http';
import { apiError, databaseApiError } from '@/lib/api';
import { isTimeoutError } from '@/lib/http';
import {
  normalizeOpportunity,
  parseCatalogQuery,
  safeSearchPattern,
  type CatalogResponse,
} from '@/lib/opportunities';

export const runtime = 'nodejs';

const COLUMNS = 'application_url, source_url, canonical_url, title, organization, location, opportunity_type, work_mode, skills_required, verification_status, discovered_at, first_seen_at, deadline, amount, description, source_domain, source_platform, requirements, last_checked_at, is_active, record_kind';

export async function GET(request: Request) {
  const parsed = parseCatalogQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return apiError(parsed.error, 400);
  const query = parsed.value;
  if (!getSupabasePublicConfig()) {
    return apiError('The opportunity catalog is not configured. No opportunities are being substituted.', 503);
  }

  try {
    const supabase = await createClient();
    let requestQuery = supabase
      .from('opportunities_cache')
      .select(COLUMNS, { count: 'exact' })
      .eq('record_kind', 'opportunity')
      .eq('is_active', true)
      .neq('verification_status', 'rejected');

    if (!query.includeExpired) {
      const today = new Date().toISOString().slice(0, 10);
      requestQuery = requestQuery.or(`deadline.is.null,deadline.gte.${today}`);
    }
    if (query.q) {
      const pattern = safeSearchPattern(query.q);
      requestQuery = requestQuery.or(`title.ilike.${pattern},organization.ilike.${pattern},location.ilike.${pattern},description.ilike.${pattern}`);
    }
    if (query.type) requestQuery = requestQuery.eq('opportunity_type', query.type);
    if (query.location) requestQuery = requestQuery.ilike('location', safeSearchPattern(query.location));
    if (query.workMode) requestQuery = requestQuery.eq('work_mode', query.workMode);
    if (query.skill) requestQuery = requestQuery.contains('skills_required', [query.skill]);

    if (query.sort === 'deadline') {
      requestQuery = requestQuery.order('deadline', { ascending: true, nullsFirst: false }).order('first_seen_at', { ascending: false });
    } else if (query.sort === 'title') {
      requestQuery = requestQuery.order('title', { ascending: true });
    } else {
      requestQuery = requestQuery.order('first_seen_at', { ascending: false, nullsFirst: false }).order('discovered_at', { ascending: false });
    }

    const from = (query.page - 1) * query.pageSize;
    const result = await withTimeout(requestQuery.range(from, from + query.pageSize - 1), 6000, 'Opportunity catalog read').catch(() => null);
    if (!result) return apiError('The opportunity catalog took too long to respond. Please try again.', 503);
    if (result.error) return databaseApiError('The opportunity catalog is unavailable.', result.error);

    const items = (result.data ?? []).map((row) => normalizeOpportunity(row as Record<string, unknown>)).filter((row) => row !== null);
    const total = result.count ?? items.length;
    const response: CatalogResponse = {
      items,
      pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
      filters: query,
      source: 'supabase',
    };
    return NextResponse.json(response, { headers: { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' } });
  } catch (error) {
    if (isTimeoutError(error)) return apiError('The opportunity catalog timed out.', 503);
    console.error('[jobs] catalog read failed', error instanceof Error ? error.message : 'unknown error');
    return apiError('The opportunity catalog is temporarily unavailable. Please try again.', 503);
  }
}
