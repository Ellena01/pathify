'use client';

import { inspectSupabasePublicConfig } from '@/utils/supabase/config';

export function BrowserConfigStatus() {
  const inspection = inspectSupabasePublicConfig();
  if (inspection.configured) {
    return <p className="text-sm text-emerald-300">Browser build: Supabase URL and public anon key are configured ({inspection.url.host}).</p>;
  }
  return (
    <div role="alert" className="space-y-2 text-sm text-red-300">
      <p>Browser build: authentication configuration is incomplete.</p>
      <ul className="list-disc space-y-1 pl-5">{inspection.issues.map((issue) => <li key={`${issue.variable}-${issue.code}`}>{issue.message}</li>)}</ul>
    </div>
  );
}
