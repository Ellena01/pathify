'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useUserStore } from '@/app/store';
import type { CanonicalPassport } from '@/app/types/passport';
import { useUiStore, type AutosaveStatus } from '@/lib/ui-store';

export type { AutosaveStatus };

interface UseAutosaveOptions {
  debounceMs?: number;
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}

async function saveProfilePatch(updates: Partial<CanonicalPassport>): Promise<Partial<CanonicalPassport>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch('/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
      signal: controller.signal,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.profile) {
      throw new Error(typeof body.error === 'string' ? body.error : 'Your profile changes were not saved.');
    }
    return body.profile as Partial<CanonicalPassport>;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Your profile save timed out. Your edits have not been confirmed.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Debounced, validated profile persistence. Server responses are authoritative:
 * the UI never marks a failed save successful or retries by dropping fields.
 */
export function useProfileAutosave(options: UseAutosaveOptions = {}) {
  const { debounceMs = 1000, onSuccess, onError } = options;
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState('');
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingUpdatesRef = useRef<Partial<CanonicalPassport>>({});
  const savingRef = useRef(false);
  const setProfile = useUserStore((state) => state.setProfile);
  const setAutosaveStatus = useUiStore((state) => state.setAutosaveStatus);

  const performSave = useCallback(async (updates: Partial<CanonicalPassport>): Promise<boolean> => {
    if (savingRef.current) {
      pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...updates };
      return false;
    }
    savingRef.current = true;
    setStatus('saving');
    setAutosaveStatus('saving');
    setError('');
    try {
      const saved = await saveProfilePatch(updates);
      setProfile(saved);
      setStatus('saved');
      setAutosaveStatus('saved');
      setLastSavedAt(new Date());
      onSuccess?.();
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Your profile changes were not saved.';
      setError(message);
      setStatus('error');
      setAutosaveStatus('error');
      onError?.(new Error(message));
      return false;
    } finally {
      savingRef.current = false;
      if (Object.keys(pendingUpdatesRef.current).length > 0) {
        const pending = pendingUpdatesRef.current;
        pendingUpdatesRef.current = {};
        window.setTimeout(() => void performSave(pending), 0);
      }
    }
  }, [onError, onSuccess, setAutosaveStatus, setProfile]);

  const scheduleSave = useCallback((updates: Partial<CanonicalPassport>) => {
    setProfile(updates);
    pendingUpdatesRef.current = {
      ...pendingUpdatesRef.current,
      ...updates,
      metadata: updates.metadata
        ? { ...(pendingUpdatesRef.current.metadata ?? {}), ...updates.metadata }
        : pendingUpdatesRef.current.metadata,
    };
    setStatus('saving');
    setAutosaveStatus('saving');
    setError('');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const pending = pendingUpdatesRef.current;
      pendingUpdatesRef.current = {};
      void performSave(pending);
    }, debounceMs);
  }, [debounceMs, performSave, setAutosaveStatus, setProfile]);

  const flushPending = useCallback(async (extra?: Partial<CanonicalPassport>): Promise<boolean> => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const merged = { ...pendingUpdatesRef.current, ...(extra ?? {}) };
    pendingUpdatesRef.current = {};
    if (Object.keys(merged).length === 0) return true;
    return performSave(merged);
  }, [performSave]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      // There is no honest way to await a fetch during unmount. Leaving pending
      // edits unsaved is preferable to firing an unobserved write. Explicit
      // forms and onboarding call flushPending before navigation.
    };
  }, []);

  return {
    status,
    error,
    lastSavedAt,
    scheduleSave,
    saveImmediately: performSave,
    flushPending,
  };
}
