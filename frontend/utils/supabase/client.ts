import { createBrowserClient } from '@supabase/ssr';
import { getSupabasePublicConfig, requireSupabasePublicConfig } from './config';
import { createTimeoutFetch } from '@/lib/http';

export function createClient() {
  const { url, anonKey } = requireSupabasePublicConfig();
  return createBrowserClient(url, anonKey, {
    global: { fetch: createTimeoutFetch(8000) },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    cookieOptions: {
      sameSite: 'lax',
      secure: typeof window !== 'undefined' && window.location.protocol === 'https:',
    },
  });
}

/**
 * Public pages may be built and browsed without configured credentials.
 * They must render an honest unavailable state instead of throwing during SSR.
 */
export function createOptionalClient(): ReturnType<typeof createClient> | null {
  if (!getSupabasePublicConfig()) return null;
  return createClient();
}
