import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { getServerSession, type ServerSupabaseClient } from '@/lib/auth/server-session';

export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, private' } as const;
export const MAX_JSON_BODY_BYTES = 32 * 1024;

export function apiJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export function apiError(error: string, status: number, detail?: unknown): NextResponse {
  // Details are deliberately limited to safe, actionable server-side context.
  const safeDetail = typeof detail === 'string' ? detail.slice(0, 500) : undefined;
  return apiJson({ error, ...(safeDetail ? { detail: safeDetail } : {}) }, status);
}

export async function readJsonObject(request: Request): Promise<
  { ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }
> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) {
    return { ok: false, response: apiError('Request body is too large.', 413) };
  }
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_JSON_BODY_BYTES) {
      return { ok: false, response: apiError('Request body is too large.', 413) };
    }
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, response: apiError('A JSON object is required.', 400) };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: apiError('Request body must be valid JSON.', 400) };
  }
}

export async function requireApiUser(): Promise<
  { ok: true; user: User; supabase: ServerSupabaseClient } | { ok: false; response: NextResponse }
> {
  if (!getSupabasePublicConfig()) {
    return { ok: false, response: apiError('Authentication is not configured for this deployment.', 503) };
  }
  let supabase: ServerSupabaseClient;
  try {
    supabase = await createClient();
  } catch {
    return { ok: false, response: apiError('Authentication is not configured for this deployment.', 503) };
  }
  const session = await getServerSession(supabase);
  if (session.status === 'unauthenticated') {
    return { ok: false, response: apiError('Sign in to continue.', 401) };
  }
  if (session.status === 'unavailable') {
    return { ok: false, response: apiError('The authentication service is temporarily unavailable.', 503, session.code) };
  }
  return { ok: true, user: session.user, supabase };
}

export function databaseApiError(message: string, error: { message?: string; code?: string } | null): NextResponse {
  const missingSchema = error?.code === '42P01' || error?.code === '42703' || /does not exist|schema cache/i.test(error?.message ?? '');
  if (missingSchema) return apiError(message, 503, 'The database schema is not current. Apply the documented migrations.');
  return apiError(message, 503);
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function boundedString(value: unknown, max: number): string | null {
  return typeof value === 'string' ? value.trim().slice(0, max) : null;
}

export function stringList(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > maxLength) return null;
    const trimmed = item.trim();
    if (trimmed && !result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}
