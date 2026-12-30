'use client';

import { Check } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId } from 'react';
import { type DesktopScreen, screensConnected } from '@/lib/desktop-app';
import { cn } from '@/lib/utils';

/** The user's screens as they stand on the desk, to pick the ones a desktop fills. */
export function ScreenPicker({
  screens,
  picked,
  onChange,
}: {
  screens: DesktopScreen[];
  picked: string[];
  onChange: (picked: string[]) => void;
}) {
  const t = useTranslations('portal.openIn');
  const format = useFormatter();
  const statusId = useId();

  const left = Math.min(...screens.map((s) => s.x));
  const top = Math.min(...screens.map((s) => s.y));
  const width = Math.max(...screens.map((s) => s.x + s.width)) - left;
  const height = Math.max(...screens.map((s) => s.y + s.height)) - top;
  const inOrder = [...screens].sort((a, b) => a.x - b.x || a.y - b.y);

  const chosen = screens.filter((s) => picked.includes(s.id));
  const valid = screensConnected(chosen);
  const status = valid
    ? chosen.length === screens.length
      ? t('screensAll')
      : t('screensSome', { count: chosen.length, total: screens.length })
    : t(chosen.length ? 'screensApart' : 'screensNone');

  return (
    <div className="space-y-2 pb-1">
      {/* Left stays left, in every language. */}
      <div
        dir="ltr"
        role="group"
        aria-label={t('screens')}
        aria-describedby={statusId}
        className="relative mx-auto w-full"
        style={{ aspectRatio: `${width} / ${height}`, maxWidth: `${(11 * width) / height}rem` }}
      >
        {inOrder.map((s, i) => {
          const active = picked.includes(s.id);
          const size = `${format.number(s.pixelWidth, { useGrouping: false })} × ${format.number(s.pixelHeight, { useGrouping: false })}`;
          return (
            <div
              key={s.id}
              className="absolute p-0.5"
              style={{
                left: `${((s.x - left) / width) * 100}%`,
                top: `${((s.y - top) / height) * 100}%`,
                width: `${(s.width / width) * 100}%`,
                height: `${(s.height / height) * 100}%`,
              }}
            >
              <button
                type="button"
                aria-pressed={active}
                aria-label={[t('screen', { number: i + 1 }), size, s.primary && t('screenMain')].filter(Boolean).join(', ')}
                title={s.primary ? t('screenMain') : undefined}
                onClick={() => onChange(active ? picked.filter((id) => id !== s.id) : [...picked, s.id])}
                className={cn(
                  'relative flex size-full flex-col items-center justify-center overflow-hidden rounded-md border transition-colors ring-gold-focus',
                  active
                    ? 'border-gold-500/60 bg-gold-500/15 text-foreground shadow-[inset_0_0_0_1px_rgb(var(--brand-rgb)/0.4)]'
                    : 'border-dashed border-border text-muted-foreground hover:border-gold-500/60 hover:text-foreground',
                )}
              >
                {active && <Check className="absolute right-1 top-1 size-3 text-gold-600 dark:text-gold-300" aria-hidden />}
                <span className="text-sm font-semibold leading-tight">{format.number(i + 1)}</span>
                <span className="whitespace-nowrap text-[10px] leading-tight tabular-nums">{size}</span>
              </button>
            </div>
          );
        })}
      </div>
      <p
        id={statusId}
        role="status"
        className={cn('text-[11px]', valid ? 'text-muted-foreground' : 'font-medium text-destructive')}
      >
        {status}
      </p>
    </div>
  );
}
