import { createBrowserClient } from '@supabase/ssr';
import { getSupabasePublicConfig, requireSupabasePublicConfig } from './config';

export function createClient() {
  const { url, anonKey } = requireSupabasePublicConfig();
  return createBrowserClient(url, anonKey);
}

/**
 * Public pages may be built and browsed without configured credentials.
 * They must render an honest unavailable state instead of throwing during SSR.
 */
export function createOptionalClient(): ReturnType<typeof createClient> | null {
  if (!getSupabasePublicConfig()) return null;
  return createClient();
}
