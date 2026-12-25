import { AppShell } from '@/components/layout/AppShell';
import { requireWorkspace } from '@/lib/auth/workspace';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const context = await requireWorkspace('individual', '/dashboard');
  return <AppShell initialProfile={context.profile?.details ?? { account_type: 'individual' }}>{children}</AppShell>;
}
