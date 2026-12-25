'use client';

export async function apiRequest<T>(path: string, init: RequestInit = {}, timeoutMs = 12000): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, { ...init, signal: controller.signal, cache: 'no-store' });
    const body = await response.json().catch(() => null) as (T & { error?: string }) | null;
    if (!response.ok) throw new Error(body?.error || `Request failed (${response.status}).`);
    if (body === null) throw new Error('The server returned an invalid response.');
    return body;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw new Error('The request took too long. Please try again.');
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
