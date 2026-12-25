import { redirect } from 'next/navigation';
import { requireAuthenticatedPage } from '@/lib/auth/workspace';
import { homeFor } from '@/lib/universe';

export const dynamic = 'force-dynamic';

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireAuthenticatedPage('/onboarding', {
    allowIncomplete: true,
    allowMissingProfile: false,
  });

  if (profile?.onboarding_completed) redirect(homeFor(profile.account_type));
  return children;
}
