import { redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { withTimeout } from '@/lib/http';
import { homeFor, normalizeAccountType, universeOf, type AccountType, type Universe } from '@/lib/universe';
import { loginPathFor, safeLocalRedirect } from './redirects';
import { getServerSession, type ServerSupabaseClient } from './server-session';

export interface WorkspaceProfile {
  id: string;
  account_type: AccountType;
  onboarding_completed: boolean;
}

export interface WorkspaceContext {
  user: User;
  profile: WorkspaceProfile | null;
  client: ServerSupabaseClient;
}

async function requestUrlFromHeaders(fallback: string): Promise<URL> {
  const { headers } = await import('next/headers');
  const headerStore = await headers();
  const pathname = safeLocalRedirect(headerStore.get('x-pathify-path')) ?? fallback;
  // Only the path is used. Never construct a redirect origin from an inbound
  // Host/forwarded-host header, which would create an open-redirect vector.
  return new URL(pathname, 'http://localhost');
}

async function loadProfile(
  client: ServerSupabaseClient,
  userId: string,
  next: string
): Promise<WorkspaceProfile | null> {
  const { data, error } = await withTimeout(
    client.from('user_profiles')
      .select('id, account_type, onboarding_completed')
      .eq('id', userId)
      .maybeSingle(),
    5000,
    'Profile authorization lookup'
  ).catch(() => redirect(`/auth/error?code=profile_unavailable&next=${encodeURIComponent(next)}`));

  if (error) redirect(`/auth/error?code=profile_unavailable&next=${encodeURIComponent(next)}`);
  if (!data) return null;

  return {
    id: String(data.id),
    account_type: normalizeAccountType(data.account_type),
    onboarding_completed: Boolean(data.onboarding_completed),
  };
}

export async function requireWorkspace(
  expectedUniverse: Universe,
  fallbackPath: string
): Promise<WorkspaceContext> {
  const requestUrl = await requestUrlFromHeaders(fallbackPath);
  const next = `${requestUrl.pathname}${requestUrl.search}`;

  if (!getSupabasePublicConfig()) redirect(`/auth/error?code=auth_not_configured&next=${encodeURIComponent(next)}`);

  let client: ServerSupabaseClient;
  try {
    client = await createClient();
  } catch {
    redirect(`/auth/error?code=auth_not_configured&next=${encodeURIComponent(next)}`);
  }

  const session = await getServerSession(client);
  if (session.status === 'unauthenticated') redirect(loginPathFor(requestUrl, 'session_required'));
  if (session.status === 'unavailable') redirect(`/auth/error?code=${session.code}&next=${encodeURIComponent(next)}`);

  const profile = await loadProfile(client, session.user.id, next);
  if (!profile) redirect('/onboarding');

  const actualUniverse = universeOf(profile.account_type);
  if (actualUniverse !== expectedUniverse) redirect(homeFor(actualUniverse));
  if (!profile.onboarding_completed) redirect('/onboarding');

  return { user: session.user, profile, client };
}

export async function requireAuthenticatedPage(
  fallbackPath: string,
  options: { allowIncomplete?: boolean; allowMissingProfile?: boolean } = {}
): Promise<WorkspaceContext> {
  const requestUrl = await requestUrlFromHeaders(fallbackPath);
  const next = `${requestUrl.pathname}${requestUrl.search}`;

  if (!getSupabasePublicConfig()) redirect(`/auth/error?code=auth_not_configured&next=${encodeURIComponent(next)}`);

  let client: ServerSupabaseClient;
  try {
    client = await createClient();
  } catch {
    redirect(`/auth/error?code=auth_not_configured&next=${encodeURIComponent(next)}`);
  }

  const session = await getServerSession(client);
  if (session.status === 'unauthenticated') redirect(loginPathFor(requestUrl, 'session_required'));
  if (session.status === 'unavailable') redirect(`/auth/error?code=${session.code}&next=${encodeURIComponent(next)}`);

  const profile = await loadProfile(client, session.user.id, next);
  if (!profile && !options.allowMissingProfile) redirect('/onboarding');
  if (profile && !profile.onboarding_completed && !options.allowIncomplete) redirect('/onboarding');

  return { user: session.user, profile, client };
}
