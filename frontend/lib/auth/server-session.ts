import type { User } from '@supabase/supabase-js';
import type { createClient } from '@/utils/supabase/server';
import { isTransientNetworkError, withTimeout } from '@/lib/http';

export type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type ServerSessionResult =
  | { status: 'authenticated'; user: User; client: ServerSupabaseClient }
  | { status: 'unauthenticated' }
  | { status: 'unavailable'; code: 'auth_not_configured' | 'auth_unavailable' };

/**
 * Authoritative server-side identity verification. Unlike getSession(), this
 * validates the access token with Supabase Auth and never trusts unverified
 * cookie contents for access control.
 */
export async function getServerSession(
  client: ServerSupabaseClient,
  timeoutMs = 5000
): Promise<ServerSessionResult> {
  try {
    const { data, error } = await withTimeout(
      client.auth.getUser(),
      timeoutMs,
      'Supabase user verification'
    );

    if (error) {
      if (isTransientNetworkError(error)) return { status: 'unavailable', code: 'auth_unavailable' };
      return { status: 'unauthenticated' };
    }

    if (!data.user) return { status: 'unauthenticated' };
    return { status: 'authenticated', user: data.user, client };
  } catch (error) {
    if (isTransientNetworkError(error)) return { status: 'unavailable', code: 'auth_unavailable' };
    // Auth SDK errors are returned above; unexpected transport errors also
    // require a fail-closed response rather than a login redirect loop.
    return { status: 'unavailable', code: 'auth_unavailable' };
  }
}
