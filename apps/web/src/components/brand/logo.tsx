import Image from 'next/image';
import { cn } from '@/lib/utils';

// Bump the query when the artwork changes so browsers and the service worker
// fetch the new file instead of serving the old one from cache.
export const ASHA_MARK_SRC = '/asha-logo.png?v=2';
export const ASHA_LOCKUP_SRC = '/asha-lockup.png';
export const ASHA_LOCKUP_INK_SRC = '/asha-lockup-ink.png';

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

/**
 * Emblem and wordmark as one image. The wordmark is white on dark surfaces and
 * aubergine on light ones; `onDark` keeps the white one for panels that stay
 * dark in both themes.
 */
export function AshaLockup({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const image = (src: string, visibility?: string) => (
    <Image
      src={src}
      alt="Asha"
      width={704}
      height={240}
      loading="eager"
      unoptimized
      className={cn('h-8 w-auto max-w-none', visibility, className)}
    />
  );
  if (onDark) return image(ASHA_LOCKUP_SRC);
  return (
    <>
      {image(ASHA_LOCKUP_INK_SRC, 'dark:hidden')}
      {image(ASHA_LOCKUP_SRC, 'hidden dark:block')}
    </>
  );
}

export function Logo({ className, collapsed = false }: { className?: string; collapsed?: boolean }) {
  return (
    <span className="inline-flex items-center">
      {collapsed ? <AshaMark className={className} /> : <AshaLockup className={className} />}
    </span>
  );
}
