'use client';

import { createOptionalClient } from '@/utils/supabase/client';
import { isTimeoutError } from '@/lib/http';
import { authRedirectUrlFromOrigin } from '@/lib/site-url';

export type BrowserSupabaseClient = NonNullable<ReturnType<typeof createOptionalClient>>;

export function authRedirectUrl(path: '/auth/callback' | '/auth/reset-password', next?: string): string {
  return authRedirectUrlFromOrigin(window.location.origin, path, next);
}

export function friendlyAuthError(error: unknown, fallback: string): string {
  if (isTimeoutError(error)) return 'The authentication service took too long to respond. Please try again.';
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const lower = message.toLowerCase();
  if (lower.includes('signups not allowed') || lower.includes('signup disabled') || lower.includes('signup is disabled')) return 'Registration is disabled in Supabase Authentication settings. Enable new user signups for this project.';
  if (lower.includes('invalid api key') || lower.includes('invalid jwt') || lower.includes('no api key')) return 'The Supabase public key was rejected. Check NEXT_PUBLIC_SUPABASE_ANON_KEY and redeploy.';
  if (lower.includes('same password') || lower.includes('different from the old password')) return 'Choose a password different from your current password.';
  if (lower.includes('session missing') || lower.includes('session expired') || lower.includes('jwt expired')) return 'Your session has expired or is unavailable. Sign in again to continue.';
  if (lower.includes('invalid login') || lower.includes('invalid credentials')) return 'We could not sign you in. Check your email and password and try again.';
  if (lower.includes('email not confirmed')) return 'Confirm your email before signing in. You can request a new confirmation link below.';
  if (lower.includes('already registered')) return 'An account with this email already exists. Sign in or reset your password.';
  if (lower.includes('rate limit') || lower.includes('too many') || lower.includes('over_email')) return 'Too many attempts. Wait a few minutes before trying again.';
  if (lower.includes('fetch') || lower.includes('network')) return 'The authentication service could not be reached. Check your connection and try again.';
  if (lower.includes('weak') || lower.includes('password')) return 'Choose a stronger password and try again.';
  return fallback;
}

export async function browserAuthCall<T>(operation: () => PromiseLike<T>, fallback: string): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new Error(friendlyAuthError(error, fallback));
  }
}
