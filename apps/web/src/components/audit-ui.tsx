'use client';

import { toast } from 'sonner';
import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { isLive } from '@/lib/api/mode';
import { Button } from '@/components/ui/button';

export function useAudit() {
  return useTranslations('common.audit');
}

export function Notice({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  const ux = useAudit();
  return (
    <div
      role={retry ? 'alert' : 'status'}
      className="query-notice flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5 text-sm"
    >
      <span>{children}</span>
      {retry && (
        <Button variant="secondary" size="sm" onClick={retry}>
          {ux('retry')}
        </Button>
      )}
    </div>
  );
}

/** Observe the owning query without starting a second fetch or replacing its fetcher. */
export function useQueryNotice(queryKey: readonly string[], hideOutdated = false) {
  const ux = useAudit();
  const client = useQueryClient();
  const q = useSyncExternalStore(
    (notify) => client.getQueryCache().subscribe(notify),
    () => client.getQueryState(queryKey),
    () => undefined,
  );
  if (!isLive) return null;
  if (q?.status === 'error' && (q.data === undefined || hideOutdated))
    return <Notice retry={() => void client.refetchQueries({ queryKey, exact: true })}>{ux('failed')}</Notice>;
  return !q || q.status === 'pending' ? <Notice>{ux('loading')}</Notice> : null;
}

/** Sensitive values stay in their field. Only public link text may be repeated. */
export function useCopy() {
  const ux = useAudit();
  return async (value: string, showFallback = false, hint?: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(ux('copied'), { description: hint });
    } catch {
      toast.error(
        ux('copyFailed'),
        showFallback
          ? {
              duration: Infinity,
              closeButton: true,
              description: (
                <>
                  <p>{hint}</p>
                  <input
                    dir="ltr"
                    readOnly
                    aria-label={ux('copy')}
                    value={value}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full bg-transparent p-1"
                  />
                </>
              ),
            }
          : {},
      );
    }
  };
}

/** Preserve a confirmed list (and any open editor) when a later refresh fails. */
export type LoadState = 'pending' | 'ready' | 'failed' | 'stale';

export function LoadNotice({ state, retry }: { state: LoadState; retry: () => void }) {
  const ux = useAudit();
  if (state === 'ready') return null;
  return state === 'pending' ? (
    <Notice>{ux('loading')}</Notice>
  ) : (
    <Notice retry={retry}>{state === 'stale' ? ux('stale') : ux('failed')}</Notice>
  );
}
