import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Database, ShieldCheck } from 'lucide-react';
import { AuthShell } from '@/components/auth/AuthShell';
import { BrowserConfigStatus } from '@/components/auth/BrowserConfigStatus';
import { getAuthReadiness } from '@/lib/auth/readiness';

export const dynamic = 'force-dynamic';

export default async function AuthStatusPage() {
  const report = await getAuthReadiness();
  const checks = report.database.checks;

  return (
    <AuthShell title="Authentication deployment status" description="Non-secret diagnostics for Vercel and Supabase configuration." footer={<Link href="/login" className="text-violet-300 hover:text-violet-200">Return to sign in</Link>}>
      <div className="mt-6 space-y-5 text-sm">
        <section className="rounded-xl border border-white/10 bg-zinc-950/40 p-4">
          <div className="flex items-center gap-2 font-medium">{report.ready ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <AlertTriangle className="h-4 w-4 text-amber-300" />}<span>Overall: {report.ready ? 'ready' : 'configuration or setup required'}</span></div>
          <dl className="mt-3 grid gap-2 text-zinc-300">
            <div><dt className="inline text-zinc-500">Deployment:</dt> <dd className="inline">{report.deployment.environment}</dd></div>
            <div><dt className="inline text-zinc-500">Commit:</dt> <dd className="inline font-mono">{report.deployment.commitSha ?? 'not provided by runtime'}</dd></div>
            <div><dt className="inline text-zinc-500">Server Supabase URL:</dt> <dd className="inline">{report.configuration.server.url.valid ? `valid (${report.configuration.server.url.host})` : 'missing or invalid'}</dd></div>
            <div><dt className="inline text-zinc-500">Server anon key:</dt> <dd className="inline">{report.configuration.server.anonKey.valid ? `valid (${report.configuration.server.anonKey.type})` : 'missing or invalid'}</dd></div>
            <div><dt className="inline text-zinc-500">Site URL:</dt> <dd className="inline">{report.configuration.siteUrl.origin ?? 'missing or invalid'}</dd></div>
            <div><dt className="inline text-zinc-500">Auth service:</dt> <dd className="inline">{report.auth.status}{report.auth.httpStatus ? ` (HTTP ${report.auth.httpStatus})` : ''}</dd></div>
            <div><dt className="inline text-zinc-500">Signups:</dt> <dd className="inline">{report.auth.signupEnabled === null ? 'unknown' : report.auth.signupEnabled ? 'enabled' : 'disabled'}</dd></div>
            <div><dt className="inline text-zinc-500">Email confirmation:</dt> <dd className="inline">{report.auth.emailConfirmationRequired === null ? 'unknown' : report.auth.emailConfirmationRequired ? 'required' : 'not required'}</dd></div>
            <div><dt className="inline text-zinc-500">Database:</dt> <dd className="inline">{report.database.status}</dd></div>
            <div><dt className="inline text-zinc-500">Service-role variable:</dt> <dd className="inline">{report.configuration.serviceRoleKeyConfigured ? 'present (value never exposed)' : 'missing'}</dd></div>
          </dl>
        </section>
        <section className="rounded-xl border border-white/10 bg-zinc-950/40 p-4"><div className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4 text-violet-300" />Browser build</div><div className="mt-3"><BrowserConfigStatus /></div></section>
        <section className="rounded-xl border border-white/10 bg-zinc-950/40 p-4"><div className="flex items-center gap-2 font-medium"><Database className="h-4 w-4 text-violet-300" />Database prerequisites</div>{checks ? <ul className="mt-3 grid gap-1 text-zinc-300">{Object.entries(checks).map(([name, ok]) => <li key={name}>{ok ? '✓' : '✗'} {name}</li>)}</ul> : <p className="mt-3 text-zinc-400">Not all checks are available. See the required actions below.</p>}</section>
        {report.actions.length > 0 && <section role="alert" className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-4"><h2 className="font-medium text-amber-200">Required actions</h2><ul className="mt-3 list-disc space-y-2 pl-5 text-amber-100/90">{report.actions.map((action) => <li key={action}>{action}</li>)}</ul></section>}
        <p className="text-xs leading-relaxed text-zinc-500">Machine-readable diagnostic: <a href="/api/auth/status" className="text-violet-300 hover:text-violet-200">/api/auth/status</a>. No key, token, password, email, or profile data is returned.</p>
      </div>
    </AuthShell>
  );
}
