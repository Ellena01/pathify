import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { getSupabasePublicConfig } from '@/utils/supabase/config';
import { withTimeout } from '@/lib/http';

export const dynamic = 'force-dynamic';
export default async function PublicPassport({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-zA-Z0-9_-]{6,100}$/.test(slug)) notFound();
  if (!getSupabasePublicConfig()) return <Unavailable />;
  let data: Record<string, unknown> | null = null;
  let serviceUnavailable = false;
  try {
    const supabase = await createClient();
    const result = await withTimeout(supabase.rpc('get_public_passport', { slug }), 5000, 'Public Passport read');
    if (result.error) serviceUnavailable = true;
    else data = result.data && typeof result.data === 'object' && !Array.isArray(result.data) ? result.data as Record<string, unknown> : null;
  } catch { serviceUnavailable = true; }
  if (serviceUnavailable) return <Unavailable />;
  if (!data) notFound();
  const metadata = data.metadata && typeof data.metadata === 'object' ? data.metadata as Record<string, unknown> : {};
  const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  return <main className="min-h-screen bg-zinc-950 px-4 py-10 text-white"><div className="mx-auto max-w-3xl"><Link href="/" className="text-sm text-violet-300">Pathify</Link><article className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:p-8"><p className="text-xs font-semibold uppercase tracking-wider text-violet-400">Public Talent Passport</p><h1 className="mt-3 text-3xl font-semibold">{String(data.name || 'Unnamed profile')}</h1><p className="mt-2 text-lg text-zinc-300">{String(data.role || '')}</p><p className="mt-2 text-sm text-zinc-500">{String(data.country || 'Location not stated')} · {String(data.passport_id || '')}</p><p className="mt-4 rounded-lg border border-amber-400/15 bg-amber-400/5 p-3 text-xs leading-relaxed text-amber-200">This Passport contains self-reported profile information. Pathify does not independently verify these skills or credentials.</p><section className="mt-6"><h2 className="font-semibold">Self-reported skills</h2><div className="mt-3 flex flex-wrap gap-2">{list(data.skills).map((skill) => <span key={skill} className="rounded-full bg-white/[0.06] px-3 py-1 text-xs">{skill}</span>)}</div></section>{typeof metadata.bio === 'string' && <section className="mt-6"><h2 className="font-semibold">About</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">{metadata.bio}</p></section>}<section className="mt-6"><h2 className="font-semibold">Career goals</h2><p className="mt-2 text-sm text-zinc-300">{list(data.goals).join(' · ') || 'Not stated'}</p></section></article></div></main>;
}
function Unavailable() { return <main className="grid min-h-screen place-items-center bg-zinc-950 p-6 text-white"><div className="max-w-md rounded-xl border border-white/10 p-6"><h1 className="text-xl font-semibold">Public Passport unavailable</h1><p className="mt-2 text-sm text-zinc-400">Pathify could not reach the Passport service. Please try again later.</p></div></main>; }
