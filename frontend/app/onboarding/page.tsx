import { redirect } from 'next/navigation';
import { requireAuthenticatedPage } from '@/lib/auth/workspace';
import { homeFor } from '@/lib/universe';
import { OnboardingClient } from '@/components/onboarding/OnboardingClient';

export const dynamic = 'force-dynamic';
export default async function OnboardingPage() {
  const { profile } = await requireAuthenticatedPage('/onboarding', { allowIncomplete: true, allowMissingProfile: true });
  if (!profile) redirect('/auth/error?code=profile_missing&next=%2Fonboarding');
  if (profile.onboarding_completed) redirect(homeFor(profile.account_type));
  return <OnboardingClient initialProfile={profile.details} />;
}
