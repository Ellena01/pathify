import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { PathifyDatabase } from './admin';
import { createTimeoutFetch } from '@/lib/http';
import { requireSupabasePublicConfig } from './config';

/** Request timeout for server-side Supabase Auth and PostgREST operations. */
export const SUPABASE_SERVER_TIMEOUT_MS = 5000;

/**
 * Request-scoped Supabase client, authenticated as the signed-in user.
 *
 * Server-only. Never import this into a client component — use `./client`,
 * which holds the anon key and relies on RLS.
 */
export async function createClient() {
  const cookieStore = await cookies();
  const { url, anonKey } = requireSupabasePublicConfig();

  return createServerClient<PathifyDatabase>(url, anonKey, {
    global: {
      fetch: createTimeoutFetch(SUPABASE_SERVER_TIMEOUT_MS),
    },
    cookieOptions: {
      sameSite: 'lax',
      secure: Boolean(process.env.VERCEL) || process.env.NEXT_PUBLIC_SITE_URL?.startsWith('https://') === true,
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server Components cannot always write cookies. Proxy performs the
          // refresh before rendering; Route Handlers can persist the updates.
        }
      },
    },
  });
}
