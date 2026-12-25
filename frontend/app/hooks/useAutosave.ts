'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useUserStore } from '@/app/store';
import type { CanonicalPassport } from '@/app/types/passport';
import { useUiStore, type AutosaveStatus } from '@/lib/ui-store';

export type { AutosaveStatus };

interface UseAutosaveOptions { debounceMs?: number; onSuccess?: () => void; onError?: (error: Error) => void; }
type ProfilePatch = Partial<CanonicalPassport>;

function mergePatches(base: ProfilePatch, next: ProfilePatch): ProfilePatch {
  return { ...base, ...next, ...(base.metadata || next.metadata ? { metadata: { ...(base.metadata ?? {}), ...(next.metadata ?? {}) } } : {}) };
}

async function saveProfilePatch(updates: ProfilePatch): Promise<ProfilePatch> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updates), signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.profile) throw new Error(typeof body.error === 'string' ? body.error : 'Your profile changes were not saved.');
    return body.profile as ProfilePatch;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Your profile save timed out. Your edits have not been confirmed.');
    if (error instanceof TypeError) throw new Error('The profile service could not be reached. Your edits are still on this page.');
    throw error;
  } finally { clearTimeout(timer); }
}

/** Debounced persistence with serialized requests and retained failed patches. */
export function useProfileAutosave(options: UseAutosaveOptions = {}) {
  const { debounceMs = 1000, onSuccess, onError } = options;
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingUpdatesRef = useRef<ProfilePatch>({});
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const setProfile = useUserStore((state) => state.setProfile);
  const setAutosaveStatus = useUiStore((state) => state.setAutosaveStatus);

  const performSave = useCallback(async (updates: ProfilePatch): Promise<boolean> => {
    if (inFlightRef.current) { pendingUpdatesRef.current = mergePatches(pendingUpdatesRef.current, updates); return false; }
    inFlightRef.current = true;
    setStatus('saving'); setAutosaveStatus('saving'); setError('');
    try {
      const saved = await saveProfilePatch(updates);
      // Do not overwrite edits made while this request was in flight.
      const hasPending = Object.keys(pendingUpdatesRef.current).length > 0;
      setProfile(hasPending ? { ...saved, ...pendingUpdatesRef.current, metadata: { ...(saved.metadata ?? {}), ...(pendingUpdatesRef.current.metadata ?? {}) } } : saved);
      if (mountedRef.current) { setStatus(hasPending ? 'saving' : 'saved'); setLastSavedAt(new Date()); }
      setAutosaveStatus(hasPending ? 'saving' : 'saved'); onSuccess?.(); return true;
    } catch (cause) {
      // Retain the exact failed patch so a retry never silently drops edits.
      pendingUpdatesRef.current = mergePatches(updates, pendingUpdatesRef.current);
      const message = cause instanceof Error ? cause.message : 'Your profile changes were not saved.';
      if (mountedRef.current) { setError(message); setStatus('error'); }
      setAutosaveStatus('error'); onError?.(new Error(message)); return false;
    } finally {
      inFlightRef.current = false;
      if (Object.keys(pendingUpdatesRef.current).length > 0 && status !== 'error') {
        // Errors require an explicit retry; success flushes the serialized queue.
        const retryNeeded = useUiStore.getState().autosaveStatus !== 'error';
        if (retryNeeded) { const pending = pendingUpdatesRef.current; pendingUpdatesRef.current = {}; setTimeout(() => void performSave(pending), 0); }
      }
    }
  }, [onError, onSuccess, setAutosaveStatus, setProfile, status]);

  const scheduleSave = useCallback((updates: ProfilePatch) => {
    setProfile(updates); pendingUpdatesRef.current = mergePatches(pendingUpdatesRef.current, updates);
    setStatus('saving'); setAutosaveStatus('saving'); setError('');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { timerRef.current = null; const pending = pendingUpdatesRef.current; pendingUpdatesRef.current = {}; void performSave(pending); }, debounceMs);
  }, [debounceMs, performSave, setAutosaveStatus, setProfile]);

  const flushPending = useCallback(async (extra?: ProfilePatch): Promise<boolean> => {
    if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = null;
    const merged = mergePatches(pendingUpdatesRef.current, extra ?? {}); pendingUpdatesRef.current = {};
    if (Object.keys(merged).length === 0) return true;
    return performSave(merged);
  }, [performSave]);

  useEffect(() => {
    mountedRef.current = true;
    const warn = (event: BeforeUnloadEvent) => { if (Object.keys(pendingUpdatesRef.current).length || inFlightRef.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { mountedRef.current = false; window.removeEventListener('beforeunload', warn); if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  return { status, error, lastSavedAt, scheduleSave, saveImmediately: performSave, flushPending };
}
