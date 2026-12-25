'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { MobileHeader } from './MobileHeader';
import { MobileNavigation } from './MobileNavigation';
import { MainCanvas } from './MainCanvas';
import { SidebarProvider, useSidebar } from './SidebarContext';
import { useUserStore } from '@/app/store';
import { homeFor, universeOf, universeOfRoute, type AccountType } from '@/lib/universe';
import { apiRequest } from '@/lib/client-api';
import type { CanonicalPassport } from '@/app/types/passport';
import { SIDEBAR_WIDTH_COLLAPSED, SIDEBAR_WIDTH_EXPANDED } from '@/lib/navigation';

interface AppShellProps { children: React.ReactNode; initialProfile: Partial<CanonicalPassport> }

function AppShellContent({ children, initialProfile }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isSidebarOpen, closeSidebar, isSidebarCollapsed } = useSidebar();
  const accountType = useUserStore((state) => state.account_type);
  const isHydrated = useUserStore((state) => state.isHydrated);
  const [profileError, setProfileError] = useState('');
  const [retrying, setRetrying] = useState(false);

  const refreshProfile = useCallback(async () => {
    setRetrying(true); setProfileError('');
    try {
      const body = await apiRequest<{ profile: Partial<CanonicalPassport> }>('/api/profile');
      if (!body.profile?.id) throw new Error('The profile response was incomplete.');
      useUserStore.getState().hydrate(body.profile);
    } catch (cause) { setProfileError(cause instanceof Error ? cause.message : 'Your profile could not be refreshed.'); }
    finally { setRetrying(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { useUserStore.getState().hydrate(initialProfile); void refreshProfile(); }, 0);
    return () => window.clearTimeout(timer);
  }, [initialProfile, refreshProfile]);
  useEffect(() => {
    if (!isHydrated) return;
    if (universeOfRoute(pathname) !== universeOf(accountType)) router.replace(homeFor(accountType));
  }, [isHydrated, accountType, pathname, router]);
  useEffect(() => { closeSidebar(); }, [pathname, closeSidebar]);
  useEffect(() => {
    if (!isSidebarOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [isSidebarOpen]);

  return <div className="relative min-h-screen bg-zinc-950 text-white selection:bg-violet-500/30">
    <div className={`fixed left-0 top-0 z-30 hidden h-screen overflow-hidden transition-all duration-300 ease-in-out lg:block ${isSidebarCollapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_EXPANDED}`}><Sidebar /></div>
    <div className={`fixed inset-0 z-50 transition-opacity duration-300 lg:hidden ${isSidebarOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}>
      <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={closeSidebar} aria-hidden="true" />
      <div role="dialog" aria-modal="true" aria-label="Navigation drawer" className={`fixed bottom-0 left-0 top-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-white/[0.08] bg-zinc-950 shadow-2xl transition-transform duration-300 ease-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <button type="button" onClick={closeSidebar} aria-label="Close navigation drawer" className="absolute right-3 top-4 z-20 rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white"><X className="h-5 w-5" /></button><Sidebar onCloseMobile={closeSidebar} />
      </div>
    </div>
    <MainCanvas><MobileHeader />{profileError && <div role="alert" className="mx-auto mt-4 flex max-w-7xl items-center justify-between gap-4 rounded-lg border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200"><span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 shrink-0" />{profileError}</span><button type="button" disabled={retrying} onClick={() => void refreshProfile()} className="inline-flex shrink-0 items-center gap-1 underline disabled:opacity-50">{retrying && <Loader2 className="h-3 w-3 animate-spin" />}Retry</button></div>}<main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:px-8 lg:pb-8">{children}</main></MainCanvas><MobileNavigation />
  </div>;
}

export function AppShell({ children, initialProfile }: AppShellProps) {
  return <SidebarProvider><AppShellContent initialProfile={initialProfile}>{children}</AppShellContent></SidebarProvider>;
}
