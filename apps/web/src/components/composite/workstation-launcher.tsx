'use client';

import { useAudit, useQueryNotice } from '@/components/audit-ui';
import { AppWindow, ArrowDownAZ, LayoutGrid, List, Search, SearchX, Star, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type CSSProperties, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useWallpaper } from '@/components/decor/app-background';
import { AdminToolsShelf } from '@/components/composite/admin-tools-shelf';
import { CategoryRail } from '@/components/composite/category-rail';
import { FavoritesRail } from '@/components/composite/favorites-rail';
import { LaunchDialog } from '@/components/composite/launch-dialog';
import { OpenSessions } from '@/components/composite/my-sessions-strip';
import { WorkspaceCard } from '@/components/composite/workspace-card';
import { useWorkspaceLaunch } from '@/components/desktop/use-workspace-launch';
import { Input } from '@/components/ui/input';
import { orderByFavorites, useFavorites } from '@/lib/favorites-store';

/**
 * The end-user workspace launcher (hero + search + category rail + favorites +
 * catalog grid). Shared between the standalone end-user portal (`/`, no shell
 * chrome) and the admin "Workstation" view (`/workstation`, inside the app
 * shell) so both render exactly the same launcher.
 */
export function WorkstationLauncher({ embedded = false }: { embedded?: boolean }) {
  const t = useTranslations('portal');
  const wallpaper = useWallpaper();
  const [starred, setStarred] = useState(false);
  const [list, setList] = useState(false);
  const [alphabetical, setAlphabetical] = useState(false);
  const ux = useAudit();
  const notice = useQueryNotice(['workspaces', 'launchable']);
  const {
    workspaces,
    launchingId,
    launchTarget,
    setLaunchTarget,
    onLaunch,
    launchWebNative,
    launchWebNativeInTab,
    launchNative,
  } = useWorkspaceLaunch();
  const favorites = useFavorites();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const needle = query.trim().toLowerCase();
  const enabledAll = useMemo(() => workspaces.filter((w) => w.enabled), [workspaces]);

  // Category list + live counts for the rail and the mobile pills.
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of enabledAll) counts.set(w.category, (counts.get(w.category) ?? 0) + 1);
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [enabledAll]);

  // Apply the active category + free-text search.
  const filtered = useMemo(
    () =>
      enabledAll.filter(
        (w) =>
          (!starred || favorites.ids.includes(w.id)) &&
          (!activeCategory || w.category === activeCategory) &&
          (!needle ||
            w.friendlyName.toLowerCase().includes(needle) ||
            w.category.toLowerCase().includes(needle) ||
            w.description.toLowerCase().includes(needle)),
      ),
    [enabledAll, activeCategory, needle, starred, favorites.ids],
  );

  // Starred desktops float to the top in the user's chosen (drag-sorted) order.
  const favoriteList = useMemo(
    () => orderByFavorites(filtered, favorites.ids),
    [filtered, favorites.ids],
  );
  const others = useMemo(() => {
    const rows = filtered.filter((w) => !favorites.ids.includes(w.id));
    return alphabetical
      ? rows.sort((a, b) =>
          a.friendlyName.localeCompare(b.friendlyName, undefined, { numeric: true }),
        )
      : rows;
  }, [filtered, favorites.ids, alphabetical]);

  const onToggleFavorite = (id: string) => {
    const wasFav = favorites.isFavorite(id);
    favorites.toggle(id);
    const ws = workspaces.find((w) => w.id === id);
    const name = ws?.friendlyName ?? t('favorites.workspaceFallback');
    toast.success(
      wasFav ? t('favorites.removedToast', { name }) : t('favorites.addedToast', { name }),
    );
  };

  const clearFilters = () => {
    setQuery('');
    setActiveCategory(null);
    setStarred(false);
  };

  const renderCard = (ws: (typeof filtered)[number]) => (
    <div key={ws.id} className="min-w-0">
      <WorkspaceCard
        workspace={ws}
        onLaunch={onLaunch}
        launching={launchingId === ws.id}
        favorite={favorites.ids.includes(ws.id)}
        onToggleFavorite={onToggleFavorite}
      />
    </div>
  );

  return (
    <div className="workstation" data-embedded={embedded}>
      <header
        className="launch-banner"
        data-horizon={wallpaper.isHorizon}
        style={{ '--scenery': wallpaper.image } as CSSProperties}
      >
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-violet-200">
            <AppWindow size={18} aria-hidden />
            {ux('workstation')}
          </div>
          <h1 className="mt-1 font-display text-[clamp(1.55rem,2.4vw,2.1rem)] font-semibold tracking-tight">
            {t.rich('launcher.title', { gradient: (chunks) => <span>{chunks}</span> })}
          </h1>
        </div>
        <div className="workspace-search">
          <Search size={18} aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('launcher.searchPlaceholder')}
            placeholder={t('launcher.searchPlaceholder')}
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label={ux('clear')}>
              <X size={16} />
            </button>
          )}
        </div>
      </header>
      {!needle && <OpenSessions orientation="horizontal" className="continue-strip" />}
      {!embedded && <AdminToolsShelf />}
      <div className="catalog-tools">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="font-display text-xl font-semibold">{ux('apps')}</h2>
          <span role="status" className="text-sm text-muted-foreground tnum">
            {ux('results', { shown: filtered.length, all: enabledAll.length })}
          </span>
        </div>
        <div className="display-options">
          {(activeCategory || query || starred) && (
            <button
              type="button"
              title={t('launcher.clearFilters')}
              aria-label={t('launcher.clearFilters')}
              onClick={clearFilters}
            >
              <X size={17} />
            </button>
          )}
          <button
            type="button"
            aria-label={ux('nameOrder')}
            title={ux('nameOrder')}
            aria-pressed={alphabetical}
            onClick={() => setAlphabetical(!alphabetical)}
          >
            <ArrowDownAZ size={18} />
          </button>
          <button
            type="button"
            aria-pressed={starred}
            aria-label={ux('favoritesOnly')}
            title={ux('favoritesOnly')}
            onClick={() => setStarred(!starred)}
          >
            <Star size={17} fill={starred ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            aria-label={ux('grid')}
            title={ux('grid')}
            aria-pressed={!list}
            onClick={() => setList(false)}
          >
            <LayoutGrid size={17} />
          </button>
          <button
            type="button"
            aria-label={ux('list')}
            title={ux('list')}
            aria-pressed={list}
            onClick={() => setList(true)}
          >
            <List size={18} />
          </button>
        </div>
      </div>
      <CategoryRail
        categories={categories}
        total={enabledAll.length}
        active={activeCategory}
        onSelect={setActiveCategory}
      />
      {notice ??
        (!enabledAll.length ? (
          <p role="status" className="rounded-xl bg-card p-6">
            {ux('noAssigned')}
          </p>
        ) : filtered.length === 0 ? (
          <div className="asha-empty flex flex-col items-center gap-3 rounded-2xl bg-card px-4 py-12 text-center">
            <SearchX size={24} aria-hidden />
            <p role="status">
              {starred && !favorites.ids.length
                ? t('favorites.title') + ' · ' + ux('empty')
                : t('launcher.noResults')}
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-lg bg-secondary px-4 py-2 text-sm ring-gold-focus"
            >
              {t('launcher.clearFilters')}
            </button>
          </div>
        ) : (
          <>
            {favoriteList.length > 0 && (
              <section>
                <h2 className="mb-3 flex flex-wrap items-center gap-2 font-display font-semibold">
                  <Star size={16} className="fill-current text-warning" aria-hidden />
                  {t('favorites.title')} ({favoriteList.length})
                  {favoriteList.length > 1 && (
                    <span className="hidden text-xs font-normal text-muted-foreground sm:inline">
                      {t('favorites.reorderHint')}
                    </span>
                  )}
                </h2>
                {list ? (
                  <div className="workspace-grid is-list">{favoriteList.map(renderCard)}</div>
                ) : (
                  <FavoritesRail
                    items={favoriteList}
                    onLaunch={onLaunch}
                    launchingId={launchingId}
                    onToggleFavorite={onToggleFavorite}
                  />
                )}
              </section>
            )}
            {others.length > 0 && (
              <section>
                {favoriteList.length > 0 && (
                  <h2 className="mb-3 font-display font-semibold">
                    {activeCategory ?? t('launcher.allWorkspaces')}
                  </h2>
                )}
                <div className={list ? 'workspace-grid is-list' : 'workspace-grid'}>
                  {others.map(renderCard)}
                </div>
              </section>
            )}
          </>
        ))}
      <LaunchDialog
        workspace={launchTarget}
        open={launchTarget !== null}
        onOpenChange={(o) => !o && setLaunchTarget(null)}
        onWebNative={(ws) => void launchWebNative(ws.id)}
        onWebNewTab={(ws, win) => void launchWebNativeInTab(ws.id, win)}
        onNative={(ws, options, screens) => void launchNative(ws.id, options, screens)}
        launching={launchingId !== null}
      />
    </div>
  );
}
