import { NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/lib/server-auth';
import { withTimeout } from '@/lib/http';
import { createAdminClient } from '@/utils/supabase/admin';
import { dedupeBatch, buildSearchQueries, DEFAULT_QUERIES, MAX_RECORDS, type QueryInput } from './normalize';

export const runtime = 'nodejs';
export const maxDuration = 300;
export { DEFAULT_QUERIES, MAX_RECORDS };

const APIFY_API = 'https://api.apify.com/v2';
const DATASET_ID_PATTERN = /^[a-zA-Z0-9]{6,80}$/;

async function apifyFetch(url: string, token: string, init: RequestInit = {}) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await withTimeout(fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
        cache: 'no-store',
      }), attempt === 0 ? 20000 : 30000, 'Apify request');
      if (response.ok) return response;
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`Apify status ${response.status}`);
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
        continue;
      }
      throw new Error(`Apify status ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Apify request failed');
}

async function readOptionalQueryInput(request: Request): Promise<{ ok: true; value: QueryInput } | { ok: false; response: Response }> {
  const raw = await request.text();
  if (!raw.trim()) return { ok: true, value: {} };
  if (raw.length > 16384) return { ok: false, response: NextResponse.json({ error: 'Sync request body is too large.' }, { status: 400 }) };
  try {
    const body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('object required');
    const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').map((item) => item.slice(0, 80)).slice(0, 20) : undefined;
    return { ok: true, value: { categories: strings(body.categories), locations: strings(body.locations), opportunityTypes: strings(body.opportunityTypes), extra: strings(body.queries) } };
  } catch {
    return { ok: false, response: NextResponse.json({ error: 'Sync body must be a JSON object with bounded query arrays.' }, { status: 400 }) };
  }
}

export async function POST(request: Request) {
  const authorization = authorizeCronRequest(request, { allowServiceRole: true });
  if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: authorization.status });
  const token = process.env.APIFY_TOKEN;
  const configuredDataset = process.env.APIFY_DATASET_ID;
  if (!token || !configuredDataset || !DATASET_ID_PATTERN.test(configuredDataset)) return NextResponse.json({ error: 'Apify dataset ingestion is not configured. APIFY_TOKEN and a valid APIFY_DATASET_ID are required.' }, { status: 503 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: 'Supabase service-role ingestion is not configured.' }, { status: 503 });

  const url = new URL(request.url);
  const trigger = url.searchParams.get('trigger');
  if (trigger === 'actor') {
    const actorId = process.env.APIFY_ACTOR_ID;
    if (!actorId) return NextResponse.json({ error: 'APIFY_ACTOR_ID is required to start a discovery run.' }, { status: 503 });
    const input = await readOptionalQueryInput(request);
    if (!input.ok) return input.response;
    const maxItems = Number(url.searchParams.get('maxItems') ?? MAX_RECORDS);
    if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > MAX_RECORDS) return NextResponse.json({ error: `maxItems must be between 1 and ${MAX_RECORDS}.` }, { status: 400 });
    try {
      const response = await apifyFetch(`${APIFY_API}/acts/${encodeURIComponent(actorId)}/runs`, token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ queries: buildSearchQueries(input.value), maxItems }) });
      const body = await response.json() as { data?: { id?: unknown; defaultDatasetId?: unknown; status?: unknown } };
      const runId = body.data?.id;
      const datasetId = body.data?.defaultDatasetId;
      if (typeof runId !== 'string' || typeof datasetId !== 'string' || !DATASET_ID_PATTERN.test(datasetId)) return NextResponse.json({ error: 'Apify accepted the request but did not return a usable run and dataset identifier.' }, { status: 502 });
      return NextResponse.json({ status: typeof body.data?.status === 'string' ? body.data.status : 'RUNNING', runId, datasetId, message: 'The new actor run has started. Ingest its returned dataset after the run completes; no existing dataset was claimed as newly synced.' }, { status: 202 });
    } catch (error) {
      console.error('[sync] actor start failed', error instanceof Error ? error.message : 'unknown error');
      return NextResponse.json({ error: 'The Apify actor run could not be started.' }, { status: 502 });
    }
  }

  const requestedDataset = url.searchParams.get('datasetId');
  if (requestedDataset && !DATASET_ID_PATTERN.test(requestedDataset)) return NextResponse.json({ error: 'Invalid datasetId.' }, { status: 400 });
  const datasetId = requestedDataset || configuredDataset;
  try {
    const response = await apifyFetch(`${APIFY_API}/datasets/${datasetId}/items?clean=true`, token);
    const data: unknown = await response.json();
    if (!Array.isArray(data)) return NextResponse.json({ error: 'The Apify dataset response was not an array.' }, { status: 502 });
    if (data.length === 0) return NextResponse.json({ synced: 0, received: 0, rejected: 0, duplicates: { exact: 0, fuzzy: 0 }, message: 'The dataset is valid but contains no items.' });

    const { rows, rejected, duplicates } = dedupeBatch(data as Record<string, unknown>[]);
    if (rows.length === 0) return NextResponse.json({ synced: 0, received: Math.min(data.length, MAX_RECORDS), rejected, duplicates, message: 'No records satisfied the opportunity contract.' });

    // Preserve first discovery and resolve canonical/strong-fingerprint matches
    // against existing rows before writing. No schema-dropping retry is allowed.
    const canonicalUrls = rows.map((row) => String(row.canonical_url)).slice(0, 200);
    const fingerprints = rows.map((row) => row.dedupe_fingerprint).filter((value): value is string => typeof value === 'string').slice(0, 200);
    const existingResult = await withTimeout(admin.from('opportunities_cache').select('application_url, canonical_url, dedupe_fingerprint, first_seen_at, discovered_at, source_platform, source_listing_id').or(`canonical_url.in.(${canonicalUrls.map((value) => JSON.stringify(value)).join(',')}),dedupe_fingerprint.in.(${fingerprints.map((value) => JSON.stringify(value)).join(',')})`), 8000, 'Existing opportunity dedupe read').catch(() => null);
    if (!existingResult) return NextResponse.json({ error: 'Existing opportunities could not be checked for duplicates in time.' }, { status: 503 });
    if (existingResult.error) return NextResponse.json({ error: 'The opportunity schema is unavailable or out of date. Apply all current migrations before syncing.' }, { status: 503 });

    const existing = existingResult.data ?? [];
    const byCanonical = new Map<string, Record<string, unknown>>();
    const byFingerprint = new Map<string, Record<string, unknown>>();
    for (const raw of existing) {
      const row = raw as Record<string, unknown>;
      if (typeof row.canonical_url === 'string') byCanonical.set(row.canonical_url, row);
      if (typeof row.dedupe_fingerprint === 'string') byFingerprint.set(row.dedupe_fingerprint, row);
    }
    const prepared = rows.map((row) => {
      const prior = byCanonical.get(String(row.canonical_url)) ?? (typeof row.dedupe_fingerprint === 'string' ? byFingerprint.get(row.dedupe_fingerprint) : undefined);
      return prior ? { ...row, application_url: prior.application_url, first_seen_at: prior.first_seen_at ?? row.first_seen_at, discovered_at: prior.discovered_at ?? row.discovered_at } : row;
    });
    const upsert = await withTimeout(admin.from('opportunities_cache').upsert(prepared, { onConflict: 'application_url' }), 15000, 'Opportunity upsert').catch(() => null);
    if (!upsert) return NextResponse.json({ error: 'Opportunity persistence timed out.' }, { status: 503 });
    if (upsert.error) return NextResponse.json({ error: 'Opportunity persistence failed. Check the database migration level and service-role permissions.' }, { status: 503 });

    const today = new Date().toISOString().slice(0, 10);
    const expired = await withTimeout(admin.from('opportunities_cache').update({ is_active: false, last_checked_at: new Date().toISOString() }).eq('record_kind', 'opportunity').eq('is_active', true).lt('deadline', today), 8000, 'Expire opportunities').catch(() => null);
    if (!expired || expired.error) return NextResponse.json({ synced: prepared.length, received: Math.min(data.length, MAX_RECORDS), rejected, duplicates, warning: 'Listings were stored, but expired listings could not be deactivated.' }, { status: 207 });
    return NextResponse.json({ synced: prepared.length, received: Math.min(data.length, MAX_RECORDS), rejected, duplicates, datasetId, expiredDeactivated: expired.count ?? null });
  } catch (error) {
    console.error('[sync] ingestion failed', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Apify or opportunity persistence is temporarily unavailable.' }, { status: 502 });
  }
}

export async function GET() {
  return NextResponse.json({ error: 'Use POST with Authorization: Bearer <CRON_SECRET>. Actor runs require ?trigger=actor.' }, { status: 405, headers: { Allow: 'POST' } });
}
