'use client';

import { Clock, Cpu, Lock, MemoryStick, MoreVertical, Pencil, Play, Sparkles, Star, Trash2, UserCheck } from 'lucide-react';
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

/**
 * Image-forward workspace tile — the launcher's centrepiece. Mirrors Kasm's
 * launch grid (a colour-coded app tile up top, metadata below, launch-on-hover)
 * in the Asha violet system. The footer always carries a launch cue, so the
 * action reads at a glance and on touch screens, where nothing hovers. Click anywhere on an
 * enabled card to launch; the star and any drag handle stop propagation.
 *
 * When a previous-session thumbnail exists for this workspace (stored by the
 * streaming viewer on session end), it is shown as the hero background so the
 * user immediately sees what the workspace looked like last time they used it.
 */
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
      role="button"
      tabIndex={enabled ? 0 : -1}
      aria-disabled={!enabled}
      aria-label={
        enabled
          ? t('card.launchAria', { name: workspace.friendlyName })
          : t('card.unavailableAria', { name: workspace.friendlyName })
      }
      onClick={launch}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && enabled) {
          e.preventDefault();
          launch();
        }
      }}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-[var(--surface-1)] text-start transition-all duration-300 ring-gold-focus',
        enabled
          ? 'cursor-pointer hover:-translate-y-1 hover:border-gold-500/40 hover:shadow-[0_18px_48px_-18px_rgba(0,0,0,0.7),0_0_0_1px_rgb(var(--brand-rgb)/0.12)]'
          : 'cursor-not-allowed opacity-60',
      )}
    >
      {/* ── Hero ────────────────────────────────────────────────────── */}
      <div className="relative flex h-32 items-center justify-center overflow-hidden">

        {/* Background: last-session thumbnail OR category gradient */}
        {thumbEntry ? (
          <>
            {/* Screenshot of the last session, slightly blurred */}
            <div
              className="absolute inset-0 scale-105 bg-cover bg-center blur-[1px] brightness-50 transition-all duration-500 group-hover:brightness-[0.35] group-hover:scale-110"
              style={{ backgroundImage: `url('${thumbEntry.dataUrl}')` }}
              aria-hidden
            />
            {/* Gradient vignette so the monogram stays readable */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse 70% 80% at 50% 50%, transparent 20%, rgba(12,8,22,0.55) 100%)',
              }}
              aria-hidden
            />
          </>
        ) : (
          /* No thumbnail yet — category-coloured gradient (default state) */
          <div
            className="absolute inset-0 transition-all duration-500"
            style={{
              background: `radial-gradient(120% 120% at 50% 0%, color-mix(in srgb, ${accent} 26%, transparent), transparent 70%), linear-gradient(160deg, color-mix(in srgb, ${accent} 14%, var(--surface-2)), var(--surface-1))`,
            }}
            aria-hidden
          />
        )}

        {/* Oversized category glyph watermark — fades if thumbnail exists */}
        <Icon
          className={cn(
            'pointer-events-none absolute -end-4 -top-3 size-28 transition-all duration-500 group-hover:scale-110',
            thumbEntry ? 'opacity-0' : 'opacity-[0.07]',
          )}
          style={{ color: accent }}
          aria-hidden
        />

        {/* App icon — real brand logo when known, else initials (always visible) */}
        <AppIcon
          name={workspace.friendlyName}
          dockerImage={workspace.dockerImage}
          category={workspace.category}
          iconUrl={workspace.iconUrl}
          rounded="rounded-2xl"
          className="relative z-10 size-16 text-lg shadow-[0_8px_24px_-8px_rgba(0,0,0,0.7)] transition-transform duration-300 group-hover:scale-105"
        />

        {/* "Last session" badge — shown when thumbnail exists */}
        {thumbEntry && (
          <div className="on-dark absolute bottom-2 start-2 z-10 flex items-center gap-1 rounded-full bg-anthracite-950/70 px-2 py-0.5 backdrop-blur-sm">
            <Clock className="size-2.5 text-gold-300" />
            <span className="text-[10px] font-medium text-gold-300 tabular-nums">
              {format.relativeTime(new Date(thumbEntry.capturedAt), now)}
            </span>
          </div>
        )}

        {/* GPU badge */}
        {workspace.gpu > 0 && (
          <Badge variant="gold" className="absolute start-3 top-3 gap-1 z-10">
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
                className="absolute end-2.5 top-2.5 z-30 flex size-8 items-center justify-center rounded-lg bg-anthracite-950/40 text-muted-foreground opacity-0 backdrop-blur transition-all hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 ring-gold-focus"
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
            aria-label={favorite ? t('card.removeFavorite') : t('card.addFavorite')}
            aria-pressed={favorite}
            className={cn(
              'absolute end-2.5 top-2.5 z-10 flex size-8 items-center justify-center rounded-lg backdrop-blur transition-all duration-200 ring-gold-focus',
              favorite
                ? 'bg-anthracite-950/30 text-champagne-400 hover:text-champagne-300'
                : 'text-muted-foreground/60 opacity-0 hover:bg-anthracite-950/30 hover:text-champagne-400 focus-visible:opacity-100 group-hover:opacity-100',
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

        {/* Always-visible launch cue — the card itself is the button, this is only
            its label, so it reads on touch screens where nothing hovers. */}
        {enabled && (
          <span
            aria-hidden
            className="absolute bottom-2.5 end-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground shadow-[0_6px_16px_-6px_rgb(var(--brand-rgb)/0.7)]"
          >
            <Play className="size-3 fill-current" />
            {launching ? t('card.starting') : t('card.launch')}
          </span>
        )}

        {/* Launch-on-hover overlay (Kasm signature) */}
        {enabled ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-anthracite-950/50 opacity-0 backdrop-blur-[2px] transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
            <span className="inline-flex items-center gap-2 rounded-full bg-gold-500 px-5 py-2 text-sm font-semibold text-primary-foreground shadow-[0_8px_24px_-6px_rgb(var(--brand-rgb)/0.6)] transition-transform duration-200 group-hover:scale-105">
              {launching ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  {t('card.starting')}
                </>
              ) : (
                <>
                  <Play className="size-4 fill-current" /> {t('card.launch')}
                </>
              )}
            </span>
          </div>
        ) : (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-anthracite-950/45">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-anthracite-900/80 px-3 py-1 text-xs font-medium text-muted-foreground">
              <Lock className="size-3" /> {t('card.unavailable')}
            </span>
          </div>
        )}
      </div>

      {/* ── Metadata ───────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 dir="auto" className="min-w-0 truncate font-display text-base font-semibold leading-tight">
            {workspace.friendlyName}
          </h3>
          <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/60">
            {protocolLabel}
          </span>
        </div>

        <p dir="auto" className="line-clamp-2 flex-1 text-start text-[13px] leading-relaxed text-muted-foreground">
          {workspace.description}
        </p>

        {/* Specs footer */}
        <div className="mt-1 flex items-center gap-3.5 border-t border-border-subtle pt-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="size-3.5 text-muted-foreground/60" />
            <bdi>{t('card.vcpu', { count: workspace.cores })}</bdi>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MemoryStick className="size-3.5 text-muted-foreground/60" />
            <bdi>{t('card.gb', { value: (workspace.memMb / 1024).toFixed(1) })}</bdi>
          </span>
          {workspace.activeSessions > 0 && (
            <span className="ms-auto inline-flex items-center gap-1.5 font-medium text-success">
              <span className="size-1.5 rounded-full bg-success animate-pulse-ring" />
              {workspace.activeSessions}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
