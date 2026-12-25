'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bot, Loader2, MessageSquare, Plus, Send, Sparkles, Trash2, User } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { OpportunityCard } from '@/components/opportunities/OpportunityCard';
import { apiRequest } from '@/lib/client-api';
import type { NavigatorOpportunity } from '@/lib/navigator';
import type { TrackedOpportunity } from '@/lib/tracker';

interface Conversation { id: string; title: string; updated_at: string }
interface ChatMessage { id: string; role: 'user' | 'assistant'; content: string; opportunities?: NavigatorOpportunity[]; model?: string | null; created_at?: string }
interface SendResponse { conversationId: string; message: ChatMessage; opportunities: NavigatorOpportunity[]; mode: 'gemini' | 'catalog-search'; warning?: string }
const suggestions = ['Remote fellowships for Nigerian developers', 'React internships in Africa', 'Machine learning grants', 'Python remote jobs'];

export default function NavigatorPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [savedUrls, setSavedUrls] = useState<Set<string>>(new Set());
  const [savingUrl, setSavingUrl] = useState('');
  const [notice, setNotice] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const loadConversations = useCallback(async () => {
    setLoading(true); setError('');
    try { const body = await apiRequest<{ conversations: Conversation[]; aiConfigured: boolean }>('/api/navigator'); setConversations(body.conversations ?? []); setAiConfigured(body.aiConfigured); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Navigator history could not be loaded.'); }
    finally { setLoading(false); }
  }, []);
  const loadSaves = useCallback(async () => { try { const body = await apiRequest<{ items: TrackedOpportunity[] }>('/api/tracker'); setSavedUrls(new Set((body.items ?? []).map((item) => item.jobUrl))); } catch { /* Saves remain optional; the main screen displays its own failure. */ } }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { void loadConversations(); void loadSaves(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadConversations, loadSaves]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, sending]);
  const openConversation = async (id: string) => {
    if (sending) return; setLoading(true); setError('');
    try { const body = await apiRequest<{ conversation: Conversation; messages: ChatMessage[] }>(`/api/navigator?conversationId=${encodeURIComponent(id)}`); setConversationId(id); setMessages(body.messages ?? []); setWarning(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Conversation could not be loaded.'); }
    finally { setLoading(false); }
  };
  const newConversation = () => { if (sending) return; setConversationId(null); setMessages([]); setInput(''); setError(''); setWarning(''); };
  const removeConversation = async (id: string) => {
    if (sending || !window.confirm('Delete this conversation and all its messages?')) return;
    try { await apiRequest(`/api/navigator?conversationId=${encodeURIComponent(id)}`, { method: 'DELETE' }); setConversations((items) => items.filter((item) => item.id !== id)); if (id === conversationId) newConversation(); setNotice('Conversation deleted.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Conversation could not be deleted.'); }
  };
  const send = async (text = input) => {
    const message = text.trim(); if (!message || sending) return;
    const optimisticId = `pending-${crypto.randomUUID()}`;
    setMessages((items) => [...items, { id: optimisticId, role: 'user', content: message }]); setInput(''); setSending(true); setError(''); setWarning(''); setNotice('');
    try {
      const body = await apiRequest<SendResponse>('/api/navigator', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, conversationId }) }, 30000);
      setConversationId(body.conversationId); setMessages((items) => [...items, { ...body.message, opportunities: body.opportunities }]); setWarning(body.warning ?? '');
      await loadConversations();
    } catch (cause) { setMessages((items) => items.filter((item) => item.id !== optimisticId)); setInput(message); setError(cause instanceof Error ? cause.message : 'Navigator could not answer.'); }
    finally { setSending(false); }
  };
  const toggleSave = async (opportunity: NavigatorOpportunity) => {
    if (savingUrl) return; const url = opportunity.application_url; setSavingUrl(url); setError('');
    try {
      if (savedUrls.has(url)) { const body = await apiRequest<{ items: TrackedOpportunity[] }>('/api/tracker'); const item = body.items.find((row) => row.jobUrl === url); if (!item) throw new Error('The saved application could not be found.'); await apiRequest(`/api/tracker?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' }); setSavedUrls((old) => { const next = new Set(old); next.delete(url); return next; }); setNotice('Removed from tracker.'); }
      else { await apiRequest('/api/tracker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ application_url: url, stage: 'wishlist' }) }); setSavedUrls((old) => new Set(old).add(url)); setNotice('Saved to your application tracker.'); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Tracker update failed.'); }
    finally { setSavingUrl(''); }
  };
  return <PageHeader eyebrow="Opportunity discovery" title="Navigator" subtitle="Ask about active catalog listings and review profile alignment. This is not an eligibility decision.">
    {aiConfigured === false && <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-sm text-amber-200"><Bot className="mt-0.5 h-4 w-4 shrink-0" /><span>AI is not configured. Navigator will use deterministic catalog search and label every response accordingly.</span></div>}
    <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="rounded-2xl border border-white/10 bg-white/[0.02] p-3"><button onClick={newConversation} disabled={sending} className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg bg-violet-500 px-3 py-2 text-sm font-medium disabled:opacity-50"><Plus className="h-4 w-4" />New conversation</button><p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">History</p><div className="mt-2 max-h-64 space-y-1 overflow-y-auto lg:max-h-[60vh]">{loading && !messages.length ? <p className="p-2 text-xs text-zinc-500">Loading…</p> : conversations.length === 0 ? <p className="p-2 text-xs leading-relaxed text-zinc-500">Your conversations will be saved here.</p> : conversations.map((conversation) => <div key={conversation.id} className={`group flex items-center gap-1 rounded-lg ${conversation.id === conversationId ? 'bg-violet-500/15' : 'hover:bg-white/[0.04]'}`}><button onClick={() => void openConversation(conversation.id)} className="min-w-0 flex-1 truncate px-2 py-2 text-left text-xs text-zinc-300"><MessageSquare className="mr-1.5 inline h-3 w-3" />{conversation.title}</button><button aria-label={`Delete ${conversation.title}`} onClick={() => void removeConversation(conversation.id)} className="p-2 text-zinc-500 hover:text-rose-300"><Trash2 className="h-3 w-3" /></button></div>)}</div></aside>
      <section className="flex min-h-[65vh] min-w-0 flex-col rounded-2xl border border-white/10 bg-white/[0.02]">
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {!messages.length && <div className="mx-auto max-w-xl py-8 text-center"><Sparkles className="mx-auto h-8 w-8 text-violet-400" /><h2 className="mt-4 text-xl font-semibold">What opportunity are you looking for?</h2><p className="mt-2 text-sm text-zinc-400">Navigator searches the stored catalog. It never invents listings or application URLs.</p><div className="mt-5 flex flex-wrap justify-center gap-2">{suggestions.map((suggestion) => <button key={suggestion} onClick={() => void send(suggestion)} className="rounded-full border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:border-violet-400/40">{suggestion}</button>)}</div></div>}
          {messages.map((message) => <div key={message.id} className={`flex gap-3 ${message.role === 'user' ? 'justify-end' : ''}`}>{message.role === 'assistant' && <Bot className="mt-1 h-5 w-5 shrink-0 text-violet-400" />}<div className={`max-w-3xl rounded-2xl px-4 py-3 ${message.role === 'user' ? 'bg-violet-500/15 text-white' : 'bg-white/[0.04] text-zinc-200'}`}><p className="whitespace-pre-wrap text-sm leading-relaxed">{message.content}</p>{message.model && <p className="mt-2 text-[10px] uppercase tracking-wider text-zinc-500">{message.model === 'catalog-search' ? 'Deterministic catalog search' : message.model}</p>}{message.opportunities && message.opportunities.length > 0 && <div className="mt-4 grid gap-3 xl:grid-cols-2">{message.opportunities.map((opportunity) => <OpportunityCard key={opportunity.application_url} opportunity={{ ...opportunity, match: { score: opportunity.match_score, matched: opportunity.matched_skills, gap: opportunity.skill_gap, explanation: opportunity.explanation, breakdown: opportunity.breakdown, requirementAssessment: opportunity.requirementAssessment } }} isSaved={savedUrls.has(opportunity.application_url)} onSave={() => void toggleSave(opportunity)} saving={savingUrl === opportunity.application_url} />)}</div>}</div>{message.role === 'user' && <User className="mt-1 h-5 w-5 shrink-0 text-zinc-400" />}</div>)}
          {sending && <div role="status" className="flex items-center gap-2 text-sm text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" />Searching the active catalog…</div>}<div ref={endRef} />
        </div>
        <div className="border-t border-white/10 p-4">{error && <p role="alert" className="mb-3 rounded-lg border border-red-400/20 bg-red-400/10 p-2 text-xs text-red-200">{error}</p>}{warning && <p className="mb-3 text-xs text-amber-300">{warning}</p>}{notice && <p role="status" className="mb-3 text-xs text-emerald-300">{notice} <Link href="/tracker" className="underline">Open tracker</Link></p>}<form onSubmit={(event) => { event.preventDefault(); void send(); }} className="flex gap-2"><label htmlFor="navigator-message" className="sr-only">Message Navigator</label><input id="navigator-message" value={input} maxLength={2000} onChange={(event) => setInput(event.target.value)} placeholder="Ask about real catalog opportunities…" disabled={sending} className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-950 px-4 py-3 text-sm text-white outline-none focus:border-violet-400/50 disabled:opacity-50" /><button disabled={sending || !input.trim()} aria-label="Send message" className="rounded-xl bg-violet-500 px-4 text-white disabled:opacity-40">{sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}</button></form><p className="mt-2 text-[11px] text-zinc-500">Verify deadlines and requirements on the original listing before applying.</p></div>
      </section>
    </div>
  </PageHeader>;
}
