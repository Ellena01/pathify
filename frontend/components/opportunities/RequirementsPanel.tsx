import { AlertTriangle, CheckCircle2, CircleHelp, XCircle } from 'lucide-react';
import type { EligibilityAssessment, RequirementStatus } from '@/lib/requirements';

const STYLE: Record<RequirementStatus, { icon: typeof CheckCircle2; color: string; label: string }> = {
  satisfied: { icon: CheckCircle2, color: 'text-emerald-300', label: 'Stated requirement met' },
  not_met: { icon: XCircle, color: 'text-rose-300', label: 'Not met' },
  missing: { icon: AlertTriangle, color: 'text-amber-300', label: 'Profile information missing' },
  unverified: { icon: CircleHelp, color: 'text-zinc-400', label: 'Confirm at source' },
};

export function RequirementsPanel({ assessment }: { assessment: EligibilityAssessment }) {
  return <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
    <h2 className="text-base font-semibold text-white">Requirements and eligibility</h2>
    <p className="mt-2 text-sm leading-relaxed text-zinc-400">{assessment.guidance}</p>
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div className="rounded-lg bg-emerald-400/10 p-3"><span className="block text-lg font-semibold text-emerald-300">{assessment.summary.satisfied}</span><span className="text-xs text-zinc-400">met as stated</span></div>
      <div className="rounded-lg bg-rose-400/10 p-3"><span className="block text-lg font-semibold text-rose-300">{assessment.summary.notMet}</span><span className="text-xs text-zinc-400">not met</span></div>
      <div className="rounded-lg bg-amber-400/10 p-3"><span className="block text-lg font-semibold text-amber-300">{assessment.summary.missing}</span><span className="text-xs text-zinc-400">profile info needed</span></div>
      <div className="rounded-lg bg-white/[0.04] p-3"><span className="block text-lg font-semibold text-zinc-300">{assessment.summary.unverified}</span><span className="text-xs text-zinc-400">source confirmation</span></div>
    </div>
    <ul className="mt-5 space-y-3">
      {assessment.checks.map((check) => { const style = STYLE[check.status]; const Icon = style.icon; return <li key={check.key} className="flex items-start gap-3 rounded-lg border border-white/[0.06] p-3"><Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.color}`} /><div><p className="text-sm font-medium text-zinc-200">{check.label}<span className={`ml-2 text-[10px] font-normal ${style.color}`}>{style.label}</span></p><p className="mt-1 text-xs leading-relaxed text-zinc-400">{check.detail}</p></div></li>; })}
    </ul>
  </section>;
}
