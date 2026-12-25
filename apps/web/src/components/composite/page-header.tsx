import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  titleAside,
  description,
  actions,
  className,
}: {
  title: string;
  /** Small status badges set on the title's baseline, e.g. "Live". */
  titleAside?: React.ReactNode;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    // Actions align with the title, not with the last line of a long description.
    <div className={cn('flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between', className)}>
      <div className="min-w-0 space-y-1.5">
        {titleAside ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="font-display text-2xl font-medium tracking-tight text-foreground">{title}</h1>
            {titleAside}
          </div>
        ) : (
          <h1 className="font-display text-2xl font-medium tracking-tight text-foreground">
            {title}
          </h1>
        )}
        {description && (
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground text-pretty">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
