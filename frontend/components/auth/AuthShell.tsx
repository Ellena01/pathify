import Link from 'next/link';
import type { ReactNode } from 'react';

export function AuthShell({ title, description, children, footer }: {
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-5 py-12 text-white selection:bg-violet-500/30 sm:px-8">
      <div aria-hidden="true" className="pathify-glow pointer-events-none absolute inset-x-0 top-0 h-[480px]" />
      <Link href="/" className="relative z-10 mb-8 text-base font-semibold tracking-tight text-white transition-colors hover:text-violet-400">Pathify</Link>
      <section className="relative z-10 w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900/40 p-6 backdrop-blur-xl sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">{description}</p>
        {children}
        {footer && <div className="mt-6 text-center text-sm text-zinc-400">{footer}</div>}
      </section>
    </main>
  );
}

export const AUTH_INPUT = 'mt-2 h-11 w-full rounded-lg border border-white/10 bg-zinc-950/60 px-3.5 text-sm text-white outline-none transition-colors placeholder:text-zinc-500 focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/20 disabled:opacity-60';
export const AUTH_BUTTON = 'group inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-violet-500 text-sm font-semibold text-white transition-colors hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-60';
export const AUTH_LINK = 'font-medium text-violet-400 transition-colors hover:text-violet-300';
