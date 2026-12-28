'use client';

import { Download, LayoutDashboard, LogOut, ShieldCheck, UserCircle2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AshaLockup, AshaMark } from '@/components/brand/logo';
import { BackgroundPicker } from '@/components/composite/background-picker';
import { InstallButton } from '@/components/composite/install-button';
import { LanguageSwitcher } from '@/components/composite/language-switcher';
import { ThemeToggle } from '@/components/theme-toggle';
import { TariffChip } from '@/components/desktop/tariff-chip';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/api/auth-context';
import { useAppsDialog } from '@/lib/apps-store';
import { adminToolGroups, canAccessAdmin } from '@/lib/nav';
import { useProfileDialog } from '@/lib/profile-store';

/**
 * The OS-style menu bar of the end-user desktop — a thin, translucent strip
 * (macOS-like) with the Asha "system menu" at the start and status items
 * (install, wallpaper, language, theme, user, live clock) at the end.
 */
export function MenuBar() {
  const t = useTranslations('portal');
  const tNav = useTranslations('shell.nav');
  const tApps = useTranslations('pwa.apps');
  const { user, logout } = useAuth();
  const canAdmin = canAccessAdmin(user?.permissions, user?.isSystemAdmin ?? false);
  const adminGroups = useMemo(
    () => adminToolGroups(user?.permissions, user?.isSystemAdmin ?? false),
    [user?.permissions, user?.isSystemAdmin],
  );
  const router = useRouter();
  const openProfile = useProfileDialog((s) => s.openProfile);
  const openApps = useAppsDialog((s) => s.openApps);

  const displayName = user?.displayName || user?.username || user?.email || 'Asha';
  const initials =
    displayName
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .map((w) => w[0]!)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'A';

  return (
    <header className="sticky top-0 z-30 flex h-[var(--spacing-topbar)] items-center gap-1 border-b border-border-subtle glass-rail px-2.5 shadow-[0_1px_0_var(--highlight-top)] backdrop-saturate-150 sm:px-3">
      {/* Asha system menu (the "apple menu") */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('desktop.menubar.systemMenu')}
            className="flex h-7 items-center gap-2 rounded-md px-1.5 transition-colors hover:bg-secondary/70 ring-gold-focus"
          >
            <AshaMark className="size-5 sm:hidden" />
            <span className="hidden sm:inline-flex">
              <AshaLockup className="h-5" />
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>
            <span className="block text-sm font-semibold leading-tight">{displayName}</span>
            {user?.email && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{user.email}</span>}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => openProfile()}>
            <UserCircle2 className="size-4" /> {t('account.menuItem')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openApps}>
            <Download className="size-4" /> {tApps('menu')}
          </DropdownMenuItem>
          {canAdmin && (
            <DropdownMenuItem onSelect={() => router.push('/dashboard')}>
              <LayoutDashboard className="size-4" /> {t('header.admin')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem destructive onSelect={() => void logout()}>
            <LogOut className="size-4" /> {t('desktop.menubar.signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Active-app label, macOS style: bold app name next to the mark */}
      <span className="ms-1.5 hidden text-[13px] font-semibold text-foreground/90 md:inline">
        {t('header.myWorkspaces')}
      </span>

      {/* Admin menu — a labelled top-level menu bar item (macOS apps carry their
          menus here), the way through to the admin areas since this shell has no
          sidebar. A small icon buried among the status items on the right was too
          easy to miss. Same role-filtered set as the launcher shelf and the
          Windows Start menu. */}
      {canAdmin && adminGroups.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="ms-1 hidden h-7 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-foreground/90 transition-colors hover:bg-secondary/70 ring-gold-focus sm:inline-flex"
            >
              <ShieldCheck className="size-4 text-gold-300" aria-hidden />
              {t('header.admin')}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[70vh] w-64 overflow-y-auto">
            {adminGroups.map((group, gi) => (
              <DropdownMenuGroup key={group.key}>
                {gi > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {tNav(`groups.${group.key}`)}
                </DropdownMenuLabel>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <DropdownMenuItem key={item.href} onSelect={() => router.push(item.href)}>
                      <Icon className="size-4" /> {tNav(`items.${item.key}`)}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* Status items */}
      <div className="ms-auto flex items-center gap-0.5">
        <TariffChip className="me-1 hidden sm:inline-flex" />
        <InstallButton className="hidden md:inline-flex" />
        <BackgroundPicker />
        <LanguageSwitcher />
        <ThemeToggle />
        <button
          type="button"
          onClick={() => openProfile()}
          title={t('account.menuItem')}
          aria-label={t('account.menuItem')}
          className="ms-1 flex items-center gap-2 rounded-full py-0.5 pe-2 ps-0.5 transition-colors hover:bg-secondary/70 ring-gold-focus"
        >
          <Avatar className="size-7 border border-border-subtle">
            {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
            <AvatarFallback className="text-[10px] font-bold">{initials}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-[9rem] truncate text-xs font-medium text-foreground/90 lg:inline">{displayName}</span>
        </button>
        <MenuClock />
      </div>
    </header>
  );
}

/** Live, locale-formatted clock (fa gets the Persian calendar via Intl). */
function MenuClock() {
  const locale = useLocale();
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, []);

  // Render a fixed-width placeholder pre-mount to avoid a hydration mismatch.
  if (!now) return <span className="ms-2 inline-block w-24" aria-hidden />;

  const date = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(now);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(now);

  return (
    <span className="ms-2 hidden whitespace-nowrap text-xs font-medium tabular-nums text-foreground/85 sm:inline">
      {date}
      <span className="ms-2">{time}</span>
    </span>
  );
}
