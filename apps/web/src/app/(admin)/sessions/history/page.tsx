'use client';

import { useQueryNotice, useAudit } from '@/components/audit-ui';
import { pageSlice } from '@/lib/page-slice';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight, Clock, History, LogOut, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/composite/empty-state';
import { Monogram } from '@/components/composite/monogram';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useSessionHistory } from '@/lib/hooks';
import type { SessionEndReason } from '@/lib/types';
import { useHydrated } from '@/lib/use-hydrated';
import { formatDuration } from '@/lib/utils';

const END_REASON_VARIANT: Record<SessionEndReason, 'outline' | 'success' | 'info' | 'destructive'> =
  {
    UNKNOWN: 'outline',
    USER: 'success',
    TIMEOUT: 'info',
    ADMIN: 'outline',
    ERROR: 'destructive',
  };

function formatDateTime(iso: string, locale: string): string {
  const d = new Date(iso);
  return d.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function HistoryPage() {
  const queryNotice = useQueryNotice(['sessions', 'history']);
  const ux = useAudit();
  const t = useTranslations('sessions');
  const locale = useLocale();
  // Start and end are printed in the viewer's time zone: only once the browser renders.
  const hydrated = useHydrated();
  const history = useSessionHistory();
  const [query, setQuery] = useState('');

  const [requested, setRequested] = useState(1);
  const [days, setDays] = useState(0);
  const filtered = useMemo(() => {
    const cutoff = Date.now() - days * 86400000;
    const rows = days ? history.filter((h) => Date.parse(h.endedAt) >= cutoff) : history;
    if (!query) return rows;
    const q = query.toLowerCase();
    return rows.filter(
      (h) =>
        h.user.name.toLowerCase().includes(q) ||
        h.user.email.toLowerCase().includes(q) ||
        h.workspaceName.toLowerCase().includes(q) ||
        h.zone.toLowerCase().includes(q),
    );
  }, [history, query, days]);

  const { items, page, pages, start } = pageSlice(filtered, requested);
  const uniqueUsers = new Set(filtered.map((h) => h.user.id)).size;
  const avgDuration =
    filtered.length > 0
      ? Math.floor(filtered.reduce((s, h) => s + h.durationSec, 0) / filtered.length)
      : 0;

  if (queryNotice) return queryNotice;
  const pagination = pages > 1 && (
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border-subtle px-4 py-2">
      <span className="text-sm tnum text-muted-foreground" role="status">
        {ux('pageRange', { first: start + 1, last: start + items.length, total: filtered.length })}
      </span>
      <div className="flex items-center gap-2">
        <Button
          size="icon-sm"
          variant="secondary"
          aria-label={ux('previousPage')}
          disabled={page === 1}
          onClick={() => changePage(page - 1)}
        >
          <ChevronLeft className="rtl:rotate-180" />
        </Button>
        <span className="text-sm tnum" dir="ltr">
          {page} / {pages}
        </span>
        <Button
          size="icon-sm"
          variant="secondary"
          aria-label={ux('nextPage')}
          disabled={page === pages}
          onClick={() => changePage(page + 1)}
        >
          <ChevronRight className="rtl:rotate-180" />
        </Button>
      </div>
    </div>
  );
  function changePage(next: number) {
    setRequested(next);
    document.getElementById('history-results')?.focus({ preventScroll: true });
    document.getElementById('history-results')?.scrollIntoView({ block: 'start' });
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('history.title')}
        description={t('history.description')}
        actions={
          <Badge variant="gold" className="tnum">
            {t('history.recordCount', { count: filtered.length })}
          </Badge>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard
          label={t('history.stats.totalSessions')}
          value={filtered.length}
          icon={History}
          primary
        />
        <StatCard label={t('history.stats.uniqueUsers')} value={uniqueUsers} icon={UsersRound} />
        <StatCard
          label={t('history.stats.avgDuration')}
          value={Math.round(avgDuration / 60)}
          icon={Clock}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="sr-only">{ux('scope')}</p>
        <div className="flex flex-wrap gap-2">
          {[0, 1, 7, 30].map((n) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                setDays(n);
                setRequested(1);
              }}
              className="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:bg-gold-500 aria-pressed:text-white"
            >
              {n === 0 ? ux('all') : n === 1 ? '24 h' : ux('days', { n })}
            </button>
          ))}
        </div>
        <Input
          className="max-w-md"
          aria-label={ux('search')}
          placeholder={t('history.searchPlaceholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setRequested(1);
          }}
        />
      </div>

      <Card
        id="history-results"
        tabIndex={-1}
        elevation={1}
        className="scroll-mt-4 overflow-hidden"
      >
        {pagination}
        <div tabIndex={0} className="overflow-x-auto">
          <table className="compact-rows compact-18 w-full text-sm">
            <thead>
              <tr className="table-head">
                <th className="px-5 py-3 font-medium">{t('history.columns.workspace')}</th>
                <th className="px-5 py-3 font-medium">{t('history.columns.user')}</th>
                <th className="px-5 py-3 font-medium">{t('history.columns.zone')}</th>
                <th className="px-5 py-3 font-medium">{t('history.columns.started')}</th>
                <th className="px-5 py-3 font-medium">{t('history.columns.ended')}</th>
                <th className="px-5 py-3 font-medium">{t('history.columns.duration')}</th>
                <th className="px-5 py-3 font-medium">{t('history.columns.endReason')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((h) => (
                <tr key={h.id} className="group table-row">
                  <td data-label={t('history.columns.workspace')} className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Monogram name={h.workspaceName} className="size-9" />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{h.workspaceName}</p>
                        <p className="text-xs text-muted-foreground">{h.connectionType}</p>
                      </div>
                    </div>
                  </td>
                  <td data-label={t('history.columns.user')} className="px-5 py-3">
                    <p className="truncate">{h.user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{h.user.email}</p>
                  </td>
                  <td
                    data-label={t('history.columns.zone')}
                    className="px-5 py-3 text-muted-foreground"
                  >
                    {h.zone}
                  </td>
                  <td
                    data-label={t('history.columns.started')}
                    className="px-5 py-3 text-muted-foreground"
                  >
                    {hydrated && formatDateTime(h.startedAt, locale)}
                  </td>
                  <td
                    data-label={t('history.columns.ended')}
                    className="px-5 py-3 text-muted-foreground"
                  >
                    {hydrated && formatDateTime(h.endedAt, locale)}
                  </td>
                  <td
                    data-label={t('history.columns.duration')}
                    className="px-5 py-3 tnum text-muted-foreground"
                  >
                    {formatDuration(h.durationSec)}
                  </td>
                  <td data-label={t('history.columns.endReason')} className="px-5 py-3">
                    <Badge variant={END_REASON_VARIANT[h.endReason]}>
                      <LogOut className="size-3" />
                      {h.endReason === 'UNKNOWN'
                        ? ux('unknown')
                        : t(`history.endReason.${h.endReason}`)}
                    </Badge>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={History}
                      title={t('history.emptyTitle')}
                      description={
                        query
                          ? t('history.emptyDescriptionSearch')
                          : t('history.emptyDescriptionDefault')
                      }
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pagination}
      </Card>
    </div>
  );
}
