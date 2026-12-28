'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useTranslations } from 'next-intl';
import { AppWindow, LayoutDashboard, Monitor, X } from 'lucide-react';
import Link from 'next/link';
import { ProfileDialog } from '@/components/desktop/profile-dialog';
import { findNavItem, landingPage } from '@/lib/nav';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AppsDialog } from '@/components/composite/apps-dialog';
import { FeedbackWidget } from '@/components/composite/feedback-widget';
import { AppBackground } from '@/components/decor/app-background';
import { CommandPalette } from '@/components/shell/command-palette';
import { SidebarContent } from '@/components/shell/sidebar';
import { Topbar } from '@/components/shell/topbar';
import { useAuth } from '@/lib/api/auth-context';
import { isLive } from '@/lib/api/mode';
import { canAccessAdmin, canAccessRoute } from '@/lib/nav';
import { useUIStore } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { sidebarCollapsed, mobileOpen, setMobileOpen } = useUIStore();
  const { user } = useAuth();
  const router = useRouter();
  const t = useTranslations('shell.topbar');
  const tc = useTranslations('common');
  const nav = useTranslations('shell.nav.items');
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Two-level gate:
  //  • no elevated permission at all → bounce to the portal ('/').
  //  • limited admin (e.g. Operator) who deep-links to a section outside their
  //    permitted nav → bounce to their landing dashboard.
  const gated = isLive && !!user && !user.isSystemAdmin;
  const denied = gated && !canAccessAdmin(user!.permissions, false);
  const routeDenied = gated && !denied && !canAccessRoute(pathname, user!.permissions, false);
  useEffect(() => {
    if (denied) router.replace('/');
    else if (routeDenied) router.replace(landingPage(user?.permissions, false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [denied, routeDenied, pathname, user?.permissions, router]);

  // Avoid hydration mismatch: persisted collapse state only applies after mount.
  const collapsed = mounted ? sidebarCollapsed : false;

  if (denied || routeDenied) return null;

  return (
    <div
      className="console-shell relative flex h-dvh overflow-hidden"
      data-area={findNavItem(pathname)?.group.key ?? 'sessions'}
    >
      <a href="#main-content" className="skip-asha">
        {tc('audit.skip')}
      </a>
      <AppBackground dim />
      <aside
        className={cn(
          'relative z-10 hidden shrink-0 border-e border-border-subtle transition-[width] duration-200 ease-out lg:block',
          collapsed ? 'w-[76px]' : 'w-[228px]',
        )}
      >
        <SidebarContent collapsed={collapsed} />
      </aside>

      {mounted && (
        <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
            <Dialog.Content
              className="fixed start-0 top-0 z-50 h-dvh w-[min(90vw,300px)] bg-card shadow-xl"
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                document.getElementById('asha-menu')?.focus();
              }}
            >
              <Dialog.Title className="sr-only">{t('openMenu')}</Dialog.Title>
              <Dialog.Close
                aria-label={tc('actions.close')}
                className="absolute end-2 top-3 z-10 rounded-lg bg-card p-2"
              >
                <X className="size-5" />
              </Dialog.Close>
              <SidebarContent collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      <ProfileDialog />
      <AppsDialog />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main
          id="main-content"
          tabIndex={-1}
          className="asha-admin relative min-w-0 flex-1 overflow-y-auto"
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-0 bg-grid opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent_60%)]"
          />
          <div className="console-inset relative z-10 mx-auto w-full max-w-[1820px] min-w-0 px-4 pb-24 pt-5 sm:px-6 lg:pt-6 2xl:px-8">
            {children}
          </div>
        </main>
        <nav className="mobile-launcher lg:hidden" aria-label={tc('audit.daily')}>
          {canAccessRoute('/dashboard', user?.permissions, !isLive || !!user?.isSystemAdmin) && (
            <Link href="/dashboard" aria-current={pathname === '/dashboard' ? 'page' : undefined}>
              <LayoutDashboard size={19} />
              {nav('dashboard')}
            </Link>
          )}
          <Link href="/workstation" aria-current={pathname === '/workstation' ? 'page' : undefined}>
            <AppWindow size={19} />
            {nav('workstation')}
          </Link>
          <Link href="/">
            <Monitor size={19} />
            {tc('audit.desktopShort')}
          </Link>
          <FeedbackWidget inNavigation />
        </nav>
      </div>

      <CommandPalette />
    </div>
  );
}
