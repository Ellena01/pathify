'use client';

import { createOptionalClient } from '@/utils/supabase/client';
import { isTimeoutError } from '@/lib/http';

export type BrowserSupabaseClient = NonNullable<ReturnType<typeof createOptionalClient>>;

export function authRedirectUrl(path: '/auth/callback' | '/auth/reset-password', next?: string): string {
  const url = new URL(path, window.location.origin);
  if (next) url.searchParams.set('next', next);
  return url.toString();
}

export function friendlyAuthError(error: unknown, fallback: string): string {
  if (isTimeoutError(error)) return 'The authentication service took too long to respond. Please try again.';
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const lower = message.toLowerCase();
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
