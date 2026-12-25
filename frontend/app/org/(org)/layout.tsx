import { AppShell } from '@/components/layout/AppShell';
import { requireWorkspace } from '@/lib/auth/workspace';

export const dynamic = 'force-dynamic';

export default async function OrgWorkspaceLayout({ children }: { children: React.ReactNode }) {
  await requireWorkspace('org', '/org/dashboard');
  return <AppShell>{children}</AppShell>;
}
