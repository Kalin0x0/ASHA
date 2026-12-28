'use client';

import {
  Clock,
  Cpu,
  Lock,
  MemoryStick,
  MoreVertical,
  Pencil,
  Play,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { AppIcon } from '@/components/composite/app-icon';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useThumbnails } from '@/lib/thumbnail-store';
import { categoryVisual } from '@/lib/workspace-visuals';
import type { Workspace } from '@/lib/types';
import { cn } from '@/lib/utils';

// The action covers the tile. The favorite and edit buttons sit above it as independent controls.
export function WorkspaceCard({
  workspace,
  onLaunch,
  launching = false,
  favorite = false,
  onToggleFavorite,
  onEdit,
  onAssign,
  onDelete,
}: {
  workspace: Workspace;
  onLaunch?: (id: string) => void;
  launching?: boolean;
  favorite?: boolean;
  onToggleFavorite?: (id: string) => void;
  /** Admin-only: when provided, an actions menu (Edit / Delete) is shown. */
  onEdit?: (id: string) => void;
  /** Jump to this workspace's access list. Admin catalog only. */
  onAssign?: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  const t = useTranslations('portal');
  const ux = useTranslations('common.audit');
  const format = useFormatter();
  // "5 min ago" needs an explicit now; refreshed every minute while the card is up.
  const now = useNow({ updateInterval: 60_000 });
  const { Icon, accent } = categoryVisual(workspace.category);
  const enabled = workspace.enabled;
  const protocolLabel = workspace.protocol === 'KASMVNC' ? 'KasmVNC' : workspace.protocol;
  const thumbEntry = useThumbnails((s) => s.thumbs[workspace.id]);

  const launch = () => {
    if (enabled && !launching) onLaunch?.(workspace.id);
  };

  return (
    <div
      style={{ '--app-color': accent } as React.CSSProperties}
      className={cn(
        'workspace-tile group relative flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-[var(--surface-1)] text-start transition-all duration-300 ring-gold-focus',
        enabled
          ? 'cursor-pointer hover:-translate-y-1 hover:border-gold-500/40 hover:shadow-[0_18px_48px_-18px_rgba(0,0,0,0.7),0_0_0_1px_rgb(var(--brand-rgb)/0.12)]'
          : 'cursor-not-allowed opacity-60',
      )}
    >
      <button
        type="button"
        className="absolute inset-0 z-20 rounded-xl focus-visible:ring-inset ring-gold-focus"
        disabled={!enabled || launching}
        onClick={launch}
        aria-label={t(enabled ? 'card.launchAria' : 'card.unavailableAria', {
          name: workspace.friendlyName,
        })}
      />
      {/* ── Hero ────────────────────────────────────────────────────── */}
      <div className="workspace-art relative flex items-center justify-center overflow-hidden">
        <div className="tile-ribbon" aria-hidden>
          <Icon size={115} strokeWidth={1.05} />
        </div>
        {thumbEntry && (
          <div
            className="tile-thumb"
            aria-hidden
            style={{ backgroundImage: `url('${thumbEntry.dataUrl}')` }}
          />
        )}
        {/* App icon — real brand logo when known, else initials (always visible) */}
        <AppIcon
          name={workspace.friendlyName}
          dockerImage={workspace.dockerImage}
          category={workspace.category}
          iconUrl={workspace.iconUrl}
          rounded="rounded-2xl"
          className="relative z-10 workspace-logo size-14 text-lg shadow-[0_8px_24px_-8px_rgba(0,0,0,0.7)] transition-transform duration-300 group-hover:scale-105"
        />

        {/* "Last session" badge — shown when thumbnail exists */}
        {thumbEntry && (
          <div className="last-preview on-dark absolute bottom-2 start-2 z-10 flex items-center gap-1 rounded-full bg-anthracite-950/70 px-2 py-0.5 backdrop-blur-sm">
            <Clock className="size-2.5 text-gold-300" />
            <span className="text-[12px] font-medium text-gold-300 tabular-nums">
              {format.relativeTime(new Date(thumbEntry.capturedAt), now)}
            </span>
          </div>
        )}

        {/* GPU badge */}
        {workspace.gpu > 0 && (
          <Badge variant="gold" className="gpu-spec absolute start-3 top-3 gap-1 z-10">
            <Sparkles className="size-3" /> {t('card.gpu')}
          </Badge>
        )}

        {/* Admin actions — edit / assign / delete (only when handlers are given) */}
        {(onEdit || onAssign || onDelete) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                aria-label={t('card.actions')}
                className="absolute end-2.5 top-2.5 z-30 flex size-8 items-center justify-center rounded-lg bg-anthracite-950/40 text-white opacity-100 backdrop-blur transition-all hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 ring-gold-focus"
              >
                <MoreVertical className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              {onEdit && (
                <DropdownMenuItem onSelect={() => onEdit(workspace.id)}>
                  <Pencil className="size-4" /> {t('card.edit')}
                </DropdownMenuItem>
              )}
              {onAssign && (
                <DropdownMenuItem onSelect={() => onAssign(workspace.id)}>
                  <UserCheck className="size-4" /> {t('card.assign')}
                </DropdownMenuItem>
              )}
              {onDelete && (
                <DropdownMenuItem destructive onSelect={() => onDelete(workspace.id)}>
                  <Trash2 className="size-4" /> {t('card.delete')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Favorite toggle */}
        {onToggleFavorite && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(workspace.id);
            }}
            aria-label={
              (favorite ? t('card.removeFavorite') : t('card.addFavorite')) +
              ' · ' +
              workspace.friendlyName
            }
            aria-pressed={favorite}
            className={cn(
              'absolute end-2.5 top-2.5 z-30 flex size-8 items-center justify-center rounded-lg backdrop-blur transition-all duration-200 ring-gold-focus',
              favorite
                ? 'bg-anthracite-950/30 text-champagne-400 hover:text-champagne-300'
                : 'bg-anthracite-950/40 text-white opacity-100 hover:bg-anthracite-950/30 hover:text-champagne-400 focus-visible:opacity-100 group-hover:opacity-100',
            )}
          >
            <Star
              className={cn(
                'size-4 transition-all',
                favorite && 'fill-champagne-400 drop-shadow-[0_0_6px_rgba(216,182,106,0.5)]',
              )}
            />
          </button>
        )}

        {!enabled && (
          <span className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-black/70 text-sm text-white">
            <Lock size={15} />
            {t('card.unavailable')}
          </span>
        )}
      </div>
      <div className="workspace-info flex min-w-0 flex-1 flex-col gap-1.5 p-4">
        <div className="workspace-name flex flex-wrap items-center justify-between gap-1.5">
          <h3
            dir="auto"
            className="min-w-0 font-display text-base font-semibold leading-tight [overflow-wrap:anywhere]"
          >
            {workspace.friendlyName}
          </h3>
          <span className="protocol-tag" dir="ltr">
            {protocolLabel}
          </span>
        </div>
        <p
          dir="auto"
          className="line-clamp-2 flex-1 text-start text-[13px] leading-relaxed text-muted-foreground"
        >
          {workspace.description}
        </p>

        <div className="workspace-meta mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 text-xs text-muted-foreground">
          {workspace.cores > 0 && (
            <span className="flex items-center gap-1">
              <Cpu size={14} />
              <bdi>{t('card.vcpu', { count: workspace.cores })}</bdi>
            </span>
          )}
          {workspace.memMb > 0 && (
            <span className="flex items-center gap-1">
              <MemoryStick size={14} />
              <bdi>{t('card.gb', { value: (workspace.memMb / 1024).toFixed(1) })}</bdi>
            </span>
          )}
          {workspace.activeSessions > 0 && (
            <span className="flex items-center gap-1 text-success">
              <span className="sr-only">{ux('activeCount')}</span>
              <span className="size-1.5 rounded-full bg-success" />
              {workspace.activeSessions}
            </span>
          )}
          {enabled && (
            <span
              aria-hidden
              className="launch-cue ms-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold"
            >
              <Play size={12} className="fill-current" />
              {launching ? t('card.starting') : t('card.launch')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
