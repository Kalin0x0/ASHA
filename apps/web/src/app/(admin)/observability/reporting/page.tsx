'use client';

import { useAudit, Notice } from '@/components/audit-ui';
import { Film, Loader2, MonitorPlay, Server, TrendingUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AreaTrend, BarRank } from '@/components/composite/charts';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Card } from '@/components/ui/card';
import { getReportSummary, getSessionsOverTime, getTopWorkspaces } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function ReportingPage() {
  const ux = useAudit();
  const t = useTranslations('observability');
  const [days, setDays] = useState(30);
  const overview = useQuery({
    queryKey: ['report', 'summary'],
    queryFn: getReportSummary,
    enabled: isLive,
    retry: 1,
  });
  const history = useQuery({
    queryKey: ['report', 'trend', days],
    queryFn: () => getSessionsOverTime(days),
    enabled: isLive,
    retry: 1,
  });
  const ranking = useQuery({
    queryKey: ['report', 'top', days],
    queryFn: () => getTopWorkspaces(days, 10),
    enabled: isLive,
    retry: 1,
  });
  const summary = overview.data;
  const trend = history.data?.series.map((p) => ({ t: p.date, value: p.count })) ?? [];
  const top = ranking.data ?? [];
  const status = (q: {
    isError: boolean;
    isPending: boolean;
    refetch: () => Promise<unknown>;
    dataUpdatedAt: number;
  }) =>
    q.isError ? (
      <Notice retry={() => void q.refetch()}>{ux('failed')}</Notice>
    ) : q.isPending ? (
      <Notice>{ux('loading')}</Notice>
    ) : (
      <button className="text-xs underline" onClick={() => void q.refetch()}>
        {new Date(q.dataUpdatedAt).toLocaleString()} · {ux('refresh')}
      </button>
    );

  return (
    <div className="space-y-6">
      <PageHeader title={t('reporting.title')} description={t('reporting.description')} />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t('reporting.liveOnlyNotice')} <code className="code-chip text-xs">NEXT_PUBLIC_API_MODE=live</code>.
        </Card>
      )}

      {isLive && (
        <>
          {status(overview)}
          {summary && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              <StatCard
                label={t('reporting.totalSessions')}
                value={summary?.totalSessions ?? 0}
                icon={MonitorPlay}
                primary
              />
              <StatCard label={t('reporting.activeNow')} value={summary?.activeSessions ?? 0} icon={MonitorPlay} tone="success" />
              <StatCard
                label={t('reporting.agentsOnline')}
                value={summary?.agents.online ?? 0}
                icon={Server}
                tone={summary.agents.online < summary.agents.total ? 'warning' : 'info'}
                format={(v) => `${v} / ${summary?.agents.total ?? 0}`}
              />
              <StatCard label={t('reporting.recordings')} value={summary?.recordings ?? 0} icon={Film} />
            </div>
          )}
          <div className="metric-line flex flex-wrap gap-2">
            {[1, 7, 30].map((n) => (
              <button
                key={n}
                aria-pressed={days === n}
                onClick={() => setDays(n)}
                className="rounded-lg border border-border px-4 py-2 text-sm aria-pressed:bg-gold-500 aria-pressed:text-black"
              >
                {n === 1 ? '24 h' : ux('days', { n })}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card elevation={1} className="space-y-4 p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-medium">{t('reporting.sessionsTrendTitle', { days })}</h2>
                {history.isFetching && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
              </div>
              {status(history)}
              {!history.data ? null : trend.length > 0 ? (
                <AreaTrend data={trend} />
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  <TrendingUp className="mx-auto mb-2 size-6 opacity-40" />
                  {t('reporting.noSessionData')}
                </p>
              )}
            </Card>

            <Card elevation={1} className="space-y-4 p-5">
              <h2 className="font-display text-lg font-medium">{t('reporting.topWorkspaces')} · {days === 1 ? '24 h' : ux('days', { n: days })}</h2>
              {status(ranking)}
              {!ranking.data ? null : top.length > 0 ? (
                <BarRank items={top.map((t) => ({ name: t.name, sessions: t.sessions }))} />
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  {t('reporting.noWorkspaceUsage')}
                </p>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
