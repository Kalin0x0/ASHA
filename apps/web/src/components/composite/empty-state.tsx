import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('asha-empty flex flex-col items-center justify-center gap-3 px-4 py-12 text-center', className)}>
      <div className="flex size-14 items-center justify-center rounded-2xl border border-border-subtle bg-[var(--surface-2)] shadow-[var(--shadow-close)]">
        <Icon className="size-7 text-muted-foreground" aria-hidden />
      </div>
      {/* Full-strength text: the faded /60 description measured 3:1 (dark) and
          2.7:1 (light), below AA for text this size. */}
      <div className="max-w-sm space-y-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description && <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{description}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
