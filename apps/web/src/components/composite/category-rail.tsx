'use client';

import { LayoutGrid } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { categoryVisual } from '@/lib/workspace-visuals';
import { cn } from '@/lib/utils';

export interface CategoryCount {
  name: string;
  count: number;
}

export function CategoryRail({
  categories,
  total,
  active,
  onSelect,
  className,
}: {
  categories: CategoryCount[];
  total: number;
  active: string | null;
  onSelect: (category: string | null) => void;
  className?: string;
}) {
  const t = useTranslations('portal');

  return (
    <nav
      className={cn('catalog-categories', className)}
      aria-label={t('launcher.categoriesNavAria')}
    >
      <RailItem
        label={t('launcher.allWorkspaces')}
        count={total}
        active={active === null}
        onClick={() => onSelect(null)}
        icon={<LayoutGrid className="size-4" />}
      />

      {categories.map((cat) => {
        const { Icon, accent } = categoryVisual(cat.name);
        return (
          <RailItem
            key={cat.name}
            label={cat.name}
            count={cat.count}
            active={active === cat.name}
            onClick={() => onSelect(cat.name)}
            icon={<Icon className="size-4" style={{ color: accent }} />}
          />
        );
      })}
    </nav>
  );
}

function RailItem({
  label,
  count,
  active,
  onClick,
  icon,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-150 ring-gold-focus',
        active
          ? 'bg-[var(--surface-2)] font-medium text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
          : 'text-muted-foreground hover:bg-secondary/50 hover:text-foreground',
      )}
    >
      <span
        className={cn(
          'shrink-0 transition-colors',
          !active && 'opacity-80 group-hover:opacity-100',
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 break-words text-start">{label}</span>
      <span
        className={cn(
          'shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
          active ? 'bg-gold-500/15 text-gold-300' : 'bg-secondary text-muted-foreground',
        )}
      >
        {count}
      </span>
    </button>
  );
}
