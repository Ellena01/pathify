'use client';

import { createOptionalClient } from '@/utils/supabase/client';
import { useUserStore } from '@/app/store';
import { withTimeout } from '@/lib/http';

export type SignOutScope = 'local' | 'global';

export interface SignOutResult {
  localCleared: boolean;
  revocationConfirmed: boolean;
  warning: string | null;
}

function clearBrowserAuthCookies(): void {
  if (typeof document === 'undefined') return;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  for (const entry of document.cookie.split(';')) {
    const name = entry.split('=', 1)[0]?.trim();
    if (!name || !/^sb-[A-Za-z0-9_-]+-auth-token(?:\.\d+)?(?:-code-verifier)?$/.test(name)) continue;
    document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  }
}

export async function signOutBrowser(scope: SignOutScope = 'local'): Promise<SignOutResult> {
  let localCleared = false;
  let revocationConfirmed = false;
  let warning: string | null = null;

  try {
    const response = await withTimeout(fetch('/api/auth/signout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope }),
      credentials: 'same-origin',
      cache: 'no-store',
    }), 6500, 'Sign-out request');
    const body = await response.json().catch(() => null) as { revocationConfirmed?: boolean; error?: string } | null;
    if (!response.ok) throw new Error(body?.error || 'The sign-out request was rejected.');
    localCleared = true;
    revocationConfirmed = Boolean(body?.revocationConfirmed);
  } catch {
    warning = 'You are signed out on this device, but Pathify could not confirm revocation with the authentication service.';
  }

  const supabase = createOptionalClient();
  if (supabase) {
    try {
      const { error } = await withTimeout(supabase.auth.signOut({ scope }), 4000, 'Browser sign-out');
      if (!error) {
        localCleared = true;
        revocationConfirmed = true;
        warning = null;
      } else {
        if (!revocationConfirmed) warning = 'You are signed out on this device, but server-side session revocation could not be confirmed.';
      }
    } catch {
      warning = warning ?? 'You are signed out on this device, but server-side session revocation could not be confirmed.';
    }
  }

  clearBrowserAuthCookies();
  localCleared = true;
  if (!revocationConfirmed && !warning) {
    warning = 'You are signed out on this device, but server-side session revocation could not be confirmed.';
  }
  useUserStore.getState().reset();
  return { localCleared, revocationConfirmed, warning };
}

export function signedOutLoginPath(result: SignOutResult): string {
  const params = new URLSearchParams({ reason: 'signed_out' });
  if (result.warning) params.set('warning', 'revocation_unconfirmed');
  return `/login?${params.toString()}`;
}
