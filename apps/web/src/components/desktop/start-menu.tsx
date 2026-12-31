'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Download, LayoutDashboard, Loader2, Power, Search, ShieldCheck, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AppIcon } from '@/components/composite/app-icon';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/lib/api/auth-context';
import { useAppsDialog } from '@/lib/apps-store';
import { isLive } from '@/lib/api/mode';
import { adminToolGroups, canAccessAdmin, landingPage } from '@/lib/nav';
import { useProfileDialog } from '@/lib/profile-store';
import { orderByFavorites, useFavorites } from '@/lib/favorites-store';
import { workspaceOf } from '@/lib/session-workspace';
import { useThumbnails } from '@/lib/thumbnail-store';
import type { SessionRow, Workspace } from '@/lib/types';
import { cn, formatDuration } from '@/lib/utils';

/**
 * The Windows-12-style Start menu: a floating glass panel above the taskbar with
 * a search field, a "Pinned" grid of all workspaces (favorites first, star to
 * pin/unpin), a "Recommended" row of the user's open sessions, and a footer with
 * the signed-in account plus admin / power actions.
 */
export function StartMenu({
  open,
  onClose,
  workspaces,
  sessions,
  launchingId,
  onLaunch,
  onOpenSession,
}: {
  open: boolean;
  onClose: () => void;
  workspaces: Workspace[];
  sessions: SessionRow[];
  launchingId: string | null;
  onLaunch: (id: string) => void;
  onOpenSession: (s: SessionRow) => void;
}) {
  const t = useTranslations('portal');
  const tNav = useTranslations('shell.nav');
  const tApps = useTranslations('pwa.apps');
  const { user, logout } = useAuth();
  const canAdmin = canAccessAdmin(user?.permissions, !isLive || !!user?.isSystemAdmin);
  const adminGroups = useMemo(
    () => adminToolGroups(user?.permissions, !isLive || !!user?.isSystemAdmin),
    [user?.permissions, user?.isSystemAdmin],
  );
  const router = useRouter();
  const openProfile = useProfileDialog((s) => s.openProfile);
  const openApps = useAppsDialog((s) => s.openApps);
  const favorites = useFavorites();
  const [query, setQuery] = useState('');
  const [toolsOnly, setToolsOnly] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setToolsOnly(false);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const pinned = useMemo(() => {
    const enabled = workspaces
      .filter((w) => w.enabled)
      .sort((a, b) => a.friendlyName.localeCompare(b.friendlyName));
    const favs = orderByFavorites(enabled, favorites.ids);
    const rest = enabled.filter((w) => !favorites.ids.includes(w.id));
    return [...favs, ...rest];
  }, [workspaces, favorites.ids]);

  const filtered = useMemo(() => {
    if (!query) return pinned;
    const q = query.toLowerCase();
    return pinned.filter(
      (w) =>
        w.friendlyName.toLowerCase().includes(q) ||
        w.category.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q),
    );
  }, [pinned, query]);

  const needle = query.trim().toLowerCase();
  const matches = adminGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        [tNav('items.' + item.key), tNav('groups.' + group.key)].some((label) =>
          label.toLowerCase().includes(needle),
        ),
      ),
    }))
    .filter((group) => group.items.length > 0);
  const onTogglePin = (ws: Workspace) => {
    const wasFav = favorites.isFavorite(ws.id);
    favorites.toggle(ws.id);
    toast.success(
      wasFav
        ? t('favorites.removedToast', { name: ws.friendlyName })
        : t('favorites.addedToast', { name: ws.friendlyName }),
    );
  };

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
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-40"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t('desktop.start.title')}
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-[4.5rem] left-1/2 w-[min(640px,92vw)] -translate-x-1/2"
          >
            <LiquidGlass
              radius="rounded-2xl"
              tint="color-mix(in srgb,var(--surface-1) 92%,transparent)"
              className="border border-white/12"
            >
              <div className="desktop-start flex max-h-[min(78vh,700px)] flex-col p-5">
                {/* Search */}
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && query) {
                        e.stopPropagation();
                        setQuery('');
                      }
                    }}
                    placeholder={t('desktop.start.searchPlaceholder')}
                    aria-label={t('desktop.start.searchPlaceholder')}
                    className="h-10 w-full rounded-full border border-white/12 bg-white/8 ps-10 pe-4 text-sm outline-none backdrop-blur-md transition-[box-shadow,border-color] placeholder:text-muted-foreground focus-visible:border-gold-500/40 focus-visible:shadow-[var(--gold-glow)]"
                  />
                </div>

                {canAdmin && adminGroups.length > 0 && (
                  <div className="start-switch">
                    <button
                      type="button"
                      aria-pressed={!toolsOnly}
                      onClick={() => setToolsOnly(false)}
                    >
                      {t('launcher.allWorkspaces')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={toolsOnly}
                      onClick={() => setToolsOnly(true)}
                    >
                      <ShieldCheck size={15} />
                      {t('adminTools.title')}
                    </button>
                  </div>
                )}
                <div
                  key={String(toolsOnly) + query}
                  className="mt-4 min-h-0 flex-1 overflow-y-auto pe-1 [scrollbar-width:thin]"
                >
                  {!toolsOnly && (!needle || filtered.length > 0) && (
                    <>
                      {/* Pinned */}
                      <div className="mb-2 flex items-center justify-between">
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {t('launcher.allWorkspaces')} · {filtered.length}
                        </h2>
                      </div>
                      {filtered.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">
                          {t('launcher.noResults')}
                        </p>
                      ) : (
                        <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
                          {filtered.map((ws) => (
                            <StartTile
                              key={ws.id}
                              workspace={ws}
                              launching={launchingId === ws.id}
                              favorite={favorites.ids.includes(ws.id)}
                              onLaunch={() => onLaunch(ws.id)}
                              onTogglePin={() => onTogglePin(ws)}
                            />
                          ))}
                        </div>
                      )}

                      {/* Recommended — the user's open sessions */}
                      {!query && sessions.length > 0 && (
                        <div className="mt-5">
                          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {t('desktop.start.recommended')}
                          </h2>
                          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                            {sessions.slice(0, 6).map((s) => (
                              <RecommendedItem
                                key={s.id}
                                session={s}
                                workspaces={workspaces}
                                onOpen={() => onOpenSession(s)}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {((toolsOnly && !matches.length) ||
                    (!toolsOnly && needle && !filtered.length && !matches.length)) && (
                    <p role="status" className="py-6 text-center text-sm text-muted-foreground">
                      {t('launcher.noResults')}
                    </p>
                  )}
                  {/* Admin tools — the admin areas this role can open, in their
                      sidebar groups (the Windows shell has no sidebar to carry
                      the nav). Same grouped set as the launcher shelf. */}
                  {(toolsOnly || needle) && canAdmin && matches.length > 0 && (
                    <div className="mt-5">
                      <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <ShieldCheck className="size-3.5 text-gold-300" aria-hidden />
                        {t('adminTools.title')}
                      </h2>
                      <div className="space-y-4">
                        {matches.map((group) => (
                          <div key={group.key} data-area={group.key}>
                            <h3 className="mb-1.5 ps-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                              {tNav(`groups.${group.key}`)}
                            </h3>
                            <div className="grid grid-cols-4 gap-1 sm:grid-cols-6">
                              {group.items.map((item) => {
                                const Icon = item.icon;
                                return (
                                  <button
                                    key={item.href}
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      router.push(item.href);
                                    }}
                                    className="group flex flex-col items-center gap-1.5 rounded-xl p-2 outline-none transition-colors hover:bg-white/8 ring-gold-focus"
                                  >
                                    <span className="start-symbol grid size-12 place-items-center rounded-2xl border border-white/12 bg-white/8 text-gold-300 transition-colors group-hover:border-gold-500/40 group-hover:bg-gold-500/10">
                                      <Icon className="size-5" aria-hidden />
                                    </span>
                                    <span className="line-clamp-2 w-full text-center text-[11px] font-medium leading-tight text-foreground/90">
                                      {tNav(`items.${item.key}`)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer — account + power */}
                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openProfile();
                    }}
                    title={t('account.menuItem')}
                    className="flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 outline-none transition-colors hover:bg-white/10 ring-gold-focus"
                  >
                    <Avatar className="size-8">
                      {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt="" />}
                      <AvatarFallback className="text-[11px] font-bold">{initials}</AvatarFallback>
                    </Avatar>
                    <span className="truncate text-sm font-medium">{displayName}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        openApps();
                      }}
                      className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted-foreground outline-none transition-colors hover:bg-white/10 hover:text-foreground ring-gold-focus"
                    >
                      <Download className="size-4" aria-hidden />
                      {tApps('menu')}
                    </button>
                    {canAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          router.push(
                            landingPage(user?.permissions, !isLive || !!user?.isSystemAdmin),
                          )
                        }
                        aria-label={t('header.admin')}
                        title={t('header.admin')}
                        className="flex size-9 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-white/10 hover:text-foreground ring-gold-focus"
                      >
                        <LayoutDashboard className="size-4" aria-hidden />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void logout()}
                      aria-label={t('desktop.start.signOut')}
                      title={t('desktop.start.signOut')}
                      className="flex size-9 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-destructive/15 hover:text-destructive ring-gold-focus"
                    >
                      <Power className="size-4" aria-hidden />
                    </button>
                  </div>
                </div>
              </div>
            </LiquidGlass>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function StartTile({
  workspace: ws,
  launching,
  favorite,
  onLaunch,
  onTogglePin,
}: {
  workspace: Workspace;
  launching: boolean;
  favorite: boolean;
  onLaunch: () => void;
  onTogglePin: () => void;
}) {
  const t = useTranslations('portal');
  return (
    <div className="group relative flex flex-col items-center gap-1.5 rounded-xl p-2 transition-colors hover:bg-white/8">
      <button
        type="button"
        onClick={onLaunch}
        disabled={launching}
        aria-label={t('card.launchAria', { name: ws.friendlyName })}
        className="relative rounded-2xl outline-none transition-transform duration-150 ring-gold-focus hover:scale-105 active:scale-95 disabled:pointer-events-none"
      >
        <AppIcon
          name={ws.friendlyName}
          dockerImage={ws.dockerImage}
          category={ws.category}
          iconUrl={ws.iconUrl}
          rounded="rounded-2xl"
          className={cn('size-12', launching && 'opacity-60')}
        />
        {launching && (
          <span className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-5 animate-spin text-anthracite-900" aria-hidden />
          </span>
        )}
      </button>
      <span className="line-clamp-2 w-full text-center text-[11px] font-medium leading-tight text-foreground/90">
        {ws.friendlyName}
      </span>

      {/* Pin / unpin */}
      <button
        type="button"
        onClick={onTogglePin}
        aria-label={favorite ? t('card.removeFavorite') : t('card.addFavorite')}
        title={favorite ? t('card.removeFavorite') : t('card.addFavorite')}
        className={cn(
          // Always visible so pinning is discoverable — a hover-only star was
          // invisible until you happened to hover the tile; muted until pinned.
          'absolute end-1 top-1 flex size-6 items-center justify-center rounded-full border border-white/12 glass-strong shadow-sm transition-opacity hover:opacity-100 focus-visible:opacity-100 ring-gold-focus',
          favorite ? 'opacity-100' : 'opacity-70',
        )}
      >
        <Star
          className={cn(
            'size-3',
            favorite ? 'fill-gold-400 text-gold-300' : 'text-muted-foreground',
          )}
          aria-hidden
        />
      </button>
    </div>
  );
}

function RecommendedItem({
  session: s,
  workspaces,
  onOpen,
}: {
  session: SessionRow;
  workspaces: Workspace[];
  onOpen: () => void;
}) {
  const tc = useTranslations('common');
  const t = useTranslations('portal');
  const thumbs = useThumbnails((st) => st.thumbs);
  const ws = workspaceOf(s, workspaces);
  const thumb = thumbs[s.kasmId] ?? (ws ? thumbs[ws.id] : undefined);
  const running = s.status === 'RUNNING' || s.status === 'DEGRADED';
  const paused = s.status === 'PAUSED';
  const label = running
    ? tc('sessionStatus.RUNNING')
    : paused
      ? tc('sessionStatus.PAUSED')
      : t('mySessions.starting');

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('mySessions.resumeAria', { name: s.workspaceName })}
      className="flex items-center gap-3 rounded-xl p-2 text-start outline-none transition-colors hover:bg-white/8 ring-gold-focus"
    >
      <span className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-anthracite-900">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumb.dataUrl}
            alt=""
            aria-hidden
            className={cn('size-full object-cover', paused && 'grayscale')}
          />
        ) : (
          <AppIcon
            name={s.workspaceName}
            dockerImage={ws?.dockerImage}
            category={ws?.category}
            iconUrl={ws?.iconUrl}
            rounded="rounded-lg"
            className="size-full"
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{s.workspaceName}</span>
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span
            className={cn(
              'size-1.5 rounded-full',
              running ? 'bg-success' : paused ? 'bg-muted-foreground' : 'bg-warning',
            )}
            aria-hidden
          />
          {label}
          {running && <span className="tabular-nums">· {formatDuration(s.uptimeSec)}</span>}
        </span>
      </span>
    </button>
  );
}
