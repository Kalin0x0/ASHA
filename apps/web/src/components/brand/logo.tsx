import Image from 'next/image';
import { cn } from '@/lib/utils';

// Bump the query when the artwork changes so browsers and the service worker
// fetch the new file instead of serving the old one from cache.
export const ASHA_MARK_SRC = '/asha-logo.png?v=2';

export function AshaMark({ className }: { className?: string }) {
  return (
    <Image
      src={ASHA_MARK_SRC}
      alt="Asha"
      width={320}
      height={320}
      priority
      unoptimized
      className={cn('size-7 object-contain', className)}
    />
  );
}

export function Logo({
  className,
  collapsed = false,
  showMark = true,
}: {
  className?: string;
  collapsed?: boolean;
  showMark?: boolean;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      {showMark && <AshaMark />}
      {!collapsed && (
        <span className="font-display text-xl font-medium tracking-tight text-foreground">
          Asha
        </span>
      )}
    </span>
  );
}
