'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { findNavItem } from '@/lib/nav';
import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  titleAside,
  description,
  actions,
  className,
}: {
  title: string;
  titleAside?: React.ReactNode;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('shell.nav');
  const match = findNavItem(usePathname());
  const Icon = match?.item.icon;
  return (
    <header className={cn('page-heading', className)} data-page={match?.item.key}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {Icon && (
          <span className="section-symbol" aria-hidden>
            <Icon size={22} strokeWidth={1.85} />
          </span>
        )}
        <div className="min-w-0">
          {match && match.item.key !== 'dashboard' && (
            <p className="section-label">{t(`groups.${match.group.key}`)}</p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-[clamp(1.45rem,2.1vw,1.9rem)] font-semibold tracking-tight text-foreground">
              {title}
            </h1>
            {titleAside}
          </div>
          {description && (
            <p className="mt-1 max-w-[74ch] text-sm leading-relaxed text-muted-foreground text-pretty">
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
