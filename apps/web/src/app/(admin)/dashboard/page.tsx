'use client';

import {
  CalendarDays,
  Check,
  ChevronDown,
  CircleStop,
  MonitorPlay,
  Play,
  RefreshCw,
  Rocket,
  Server,
  ServerCrash,
  ShieldAlert,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { BarRank } from '@/components/composite/charts';
import { EmptyState } from '@/components/composite/empty-state';
import {
  ActivityChart,
  CapacityBars,
  ConcurrencyChart,
  EndingBars,
  LaunchChart,
  LegendDot,
  ProtocolDonut,
  ResourceChart,
  SERIES,
  protocolLabel,
  useEndingLabel,
} from '@/components/composite/monitoring-charts';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import type { ApiMonitoringReport, MonitoringRange } from '@/lib/api/endpoints';
import { useMonitoring } from '@/lib/hooks';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';

const RANGES: MonitoringRange[] = ['24h', '7d', '30d'];

function Panel({
  title,
  subtitle,
  aside,
  children,
  className,
  center,
}: {
  title: string;
  subtitle?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Centre short content vertically when a taller neighbour sets the row height. */
  center?: boolean;
}) {
  return (
    <Card elevation="glass" className={cn('flex min-w-0 flex-col animate-fade-up', className)}>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-x-4 gap-y-2 pb-3">
        <div className="min-w-0">
          <CardTitle className="font-display text-base font-semibold">{title}</CardTitle>
          {subtitle && <p className="mt-0.5 text-[12px] text-muted-foreground">{subtitle}</p>}
        </div>
        {aside && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{aside}</div>}
      </CardHeader>
      <CardContent className={cn('flex-1', center && 'flex flex-col justify-center')}>{children}</CardContent>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <span className="text-[12px] text-muted-foreground">
      {label} <span className="font-semibold tnum text-foreground">{value}</span>
    </span>
  );
}

function useDuration() {
  const t = useTranslations('dashboard.monitoring.units');
  return useCallback(
    (sec: number) => {
      if (sec < 60) return t('seconds', { n: Math.round(sec) });
      if (sec < 3600) return t('minutes', { n: Math.round(sec / 60) });
      return t('hoursMinutes', { h: Math.floor(sec / 3600), m: Math.floor((sec % 3600) / 60) });
    },
    [t],
  );
}

const EVENT_ICON = {
  launched: { icon: Play, className: 'text-gold-300' },
  ended: { icon: CircleStop, className: 'text-muted-foreground' },
  failed: { icon: XCircle, className: 'text-destructive' },
  agent_down: { icon: ServerCrash, className: 'text-warning' },
} as const;
const SEVERITY_BADGE = { info: 'info', warning: 'warning', error: 'destructive' } as const;

function EventsTable({ report }: { report: ApiMonitoringReport }) {
  const t = useTranslations('dashboard.monitoring');
  const locale = useLocale();
  const hydrated = useHydrated();
  const duration = useDuration();
  const ending = useEndingLabel();
  const time = useMemo(
    () =>
      new Intl.DateTimeFormat(
        locale,
        report.range === '24h'
          ? { hour: '2-digit', minute: '2-digit' }
          : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
      ),
    [locale, report.range],
  );

  if (report.events.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t('empty.events')}</p>;
  }

  const describe = (e: ApiMonitoringReport['events'][number]) => {
    const target = e.target ?? (e.protocol ? protocolLabel(e.protocol) : '');
    switch (e.type) {
      case 'launched':
        return { text: t('events.launched', { ref: e.ref ?? '', target }), detail: null };
      case 'ended':
        return {
          text: t('events.ended', { ref: e.ref ?? '', duration: duration(e.durationSec ?? 0) }),
          detail: e.detail ? ending(e.detail) : null,
        };
      case 'failed':
        return { text: t('events.failed', { ref: e.ref ?? '', target }), detail: e.detail };
      default:
        return {
          text: t('events.agentDown', { agent: e.agent ?? '' }),
          detail: t(`agentStatus.${(e.detail ?? 'offline').toLowerCase()}`),
        };
    }
  };

  return (
    <div className="-mx-2 overflow-x-auto">
      <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-[13px]">
        <caption className="sr-only">{t('cards.events.title')}</caption>
        <thead>
          <tr className="text-start text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            <th scope="col" className="w-28 px-2 pb-2 text-start font-semibold">{t('table.time')}</th>
            <th scope="col" className="w-40 px-2 pb-2 text-start font-semibold">{t('table.agent')}</th>
            <th scope="col" className="px-2 pb-2 text-start font-semibold">{t('table.event')}</th>
            <th scope="col" className="w-28 px-2 pb-2 text-end font-semibold">{t('table.severity')}</th>
          </tr>
        </thead>
        <tbody>
          {report.events.map((e) => {
            const { icon: Icon, className } = EVENT_ICON[e.type] ?? EVENT_ICON.ended;
            const { text, detail } = describe(e);
            return (
              <tr key={e.id} className="align-top transition-colors hover:bg-[var(--muted)]/40">
                <td className="border-t border-border-subtle px-2 py-2.5 tnum text-muted-foreground">
                  <time dateTime={e.at}>{hydrated ? time.format(new Date(e.at)) : ' '}</time>
                </td>
                <td className="border-t border-border-subtle px-2 py-2.5 text-foreground/90">
                  <span className="block max-w-[10rem] truncate" dir="ltr">
                    {e.agent ?? '—'}
                  </span>
                </td>
                <td className="border-t border-border-subtle px-2 py-2.5">
                  <div className="flex items-start gap-2">
                    <Icon aria-hidden className={cn('mt-0.5 size-3.5 shrink-0', className)} />
                    <div className="min-w-0">
                      <p className="text-foreground">{text}</p>
                      {detail && <p className="mt-0.5 line-clamp-2 text-[12px] text-muted-foreground">{detail}</p>}
                    </div>
                  </div>
                </td>
                <td className="border-t border-border-subtle px-2 py-2.5 text-end">
                  <Badge variant={SEVERITY_BADGE[e.severity]}>{t(`severity.${e.severity}`)}</Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function LoadingGrid() {
  return (
    <div aria-hidden className="space-y-5">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[9.5rem] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-[19rem] rounded-2xl" />
        <Skeleton className="h-[19rem] rounded-2xl" />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[17rem] rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const t = useTranslations('dashboard.monitoring');
  const locale = useLocale();
  const hydrated = useHydrated();
  const [range, setRange] = useState<MonitoringRange>('24h');
  const { data, isLoading, isFetching, isError, forbidden, updatedAt, refetch } = useMonitoring(range);
  const duration = useDuration();

  const updated = useMemo(
    () =>
      hydrated && updatedAt
        ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(updatedAt)
        : null,
    [hydrated, locale, updatedAt],
  );

  const actions = (
    <>
      {!forbidden && (
        <span
          className={cn(
            'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold sm:inline-flex',
            isError
              ? 'border-warning/25 bg-warning/10 text-warning'
              : 'border-success/20 bg-success/10 text-success',
          )}
          role="status"
        >
          <span className={cn('size-1.5 rounded-full', isError ? 'bg-warning' : 'bg-success animate-pulse-ring')} />
          {isError ? t('stale') : t('live')}
          {updated && <span className="font-normal text-muted-foreground">· {t('updated', { time: updated })}</span>}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" className="gap-2" aria-label={t('range.label', { range: t(`range.${range}`) })}>
            <CalendarDays className="size-4" />
            {t(`range.${range}`)}
            <ChevronDown className="size-3.5 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {RANGES.map((r) => (
            <DropdownMenuItem key={r} onClick={() => setRange(r)} aria-current={r === range ? 'true' : undefined}>
              <Check className={cn('size-4', r === range ? 'opacity-100' : 'opacity-0')} />
              {t(`range.${r}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="secondary" size="icon" onClick={refetch} disabled={isFetching} aria-label={t('refresh')}>
        <RefreshCw className={cn('size-4', isFetching && 'animate-spin motion-reduce:animate-none')} />
      </Button>
    </>
  );

  let body: ReactNode;
  if (forbidden) {
    body = (
      <Card elevation="glass">
        <EmptyState icon={ShieldAlert} title={t('forbidden.title')} description={t('forbidden.body')} />
      </Card>
    );
  } else if (!data && isError) {
    body = (
      <Card elevation="glass">
        <EmptyState
          icon={TriangleAlert}
          title={t('error.title')}
          description={t('error.body')}
          action={
            <Button variant="secondary" onClick={refetch}>
              {t('error.retry')}
            </Button>
          }
        />
      </Card>
    );
  } else if (!data || isLoading) {
    body = <LoadingGrid />;
  } else {
    const k = data.kpis;
    const online = data.agents.filter((a) => a.status === 'ONLINE');
    const freeSlots = online.reduce((n, a) => n + Math.max(0, a.capacity - a.used), 0);
    const failRate = k.launches ? Math.round((k.failedLaunches / k.launches) * 1000) / 10 : 0;
    // A flat line says nothing, so the agents card only draws one when the count moved.
    const agentsSeries = data.agentsOnlineSeries.filter((v): v is number => v !== null);
    const agentsMoved = agentsSeries.some((v) => v !== agentsSeries[0]);
    body = (
      <div className={cn('space-y-5 transition-opacity duration-200', isFetching && 'opacity-80')}>
        {/* KPIs */}
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <StatCard
            label={t('kpi.active')}
            value={k.activeSessions}
            icon={MonitorPlay}
            primary
            tone="gold"
            series={data.concurrency}
            hint={t('kpi.activeHint', { peak: k.peakConcurrent })}
          />
          <StatCard
            label={t('kpi.launches')}
            value={k.launches}
            icon={Rocket}
            tone="info"
            series={data.activity.map((b) => b.ok + b.failed)}
            hint={t(`kpi.launchesHint.${range}`)}
          />
          <StatCard
            label={t('kpi.agents')}
            value={k.agentsOnline}
            suffix={`/ ${new Intl.NumberFormat(locale).format(k.agentsTotal)}`}
            icon={Server}
            tone={k.agentsOnline < k.agentsTotal ? 'warning' : 'success'}
            series={agentsMoved ? agentsSeries : undefined}
            hint={t('kpi.agentsHint', { free: freeSlots })}
          />
          <StatCard
            label={t('kpi.failed')}
            value={k.failedLaunches}
            icon={TriangleAlert}
            tone={k.failedLaunches > 0 ? 'error' : 'success'}
            series={data.activity.map((b) => b.failed)}
            hint={t('kpi.failedHint', { rate: failRate })}
          />
        </div>

        {/* Activity + resources */}
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel
            title={t('cards.activity.title')}
            subtitle={t('cards.activity.subtitle')}
            aside={
              <>
                <LegendDot color={SERIES.brand} label={t('legend.succeeded')} />
                <LegendDot color={SERIES.error} label={t('legend.failed')} />
              </>
            }
          >
            <ActivityChart report={data} />
          </Panel>
          <Panel
            title={t('cards.resources.title')}
            subtitle={t('cards.resources.subtitle')}
            aside={
              <>
                <LegendDot color={SERIES.brand} label={t('legend.cpu')} />
                <LegendDot color={SERIES.info} label={t('legend.memory')} />
                {data.resources.some((r) => r.gpu !== null) && <LegendDot color={SERIES.warn} label={t('legend.gpu')} />}
              </>
            }
          >
            <ResourceChart report={data} />
          </Panel>
        </div>

        {/* Protocols, launch time, capacity */}
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <Panel title={t('cards.protocols.title')} subtitle={t('cards.protocols.subtitle')} center>
            <ProtocolDonut report={data} />
          </Panel>
          <Panel
            title={t('cards.launch.title')}
            subtitle={t('cards.launch.subtitle')}
            aside={
              data.launchDuration.samples > 0 && (
                <>
                  <LegendDot color={SERIES.brand} label={t('legend.p50')} />
                  <LegendDot color={SERIES.warn} label={t('legend.p95')} dashed />
                </>
              )
            }
          >
            {data.launchDuration.samples > 0 && (
              <div className="mb-3 flex gap-4">
                <Figure label={t('legend.p50')} value={duration(data.launchDuration.p50 ?? 0)} />
                <Figure label={t('legend.p95')} value={duration(data.launchDuration.p95 ?? 0)} />
              </div>
            )}
            <LaunchChart report={data} />
          </Panel>
          <Panel
            title={t('cards.capacity.title')}
            subtitle={t('cards.capacity.subtitle')}
            className="md:col-span-2 xl:col-span-1"
            aside={
              <Button asChild variant="ghost" size="sm">
                <Link href="/infrastructure/agents">{t('cards.capacity.viewAll')}</Link>
              </Button>
            }
          >
            <CapacityBars agents={data.agents} />
          </Panel>
        </div>

        {/* Concurrency, endings, top targets */}
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <Panel
            title={t('cards.concurrency.title')}
            subtitle={t('cards.concurrency.subtitle')}
            aside={
              k.avgSessionMinutes !== null && (
                <Figure label={t('cards.concurrency.avgLength')} value={duration(k.avgSessionMinutes * 60)} />
              )
            }
          >
            <ConcurrencyChart report={data} />
          </Panel>
          <Panel title={t('cards.endings.title')} subtitle={t('cards.endings.subtitle')}>
            <EndingBars endings={data.endings} />
          </Panel>
          <Panel
            title={t('cards.targets.title')}
            subtitle={t('cards.targets.subtitle')}
            className="md:col-span-2 xl:col-span-1"
          >
            <BarRank items={data.topTargets} />
          </Panel>
        </div>

        {/* Recent events */}
        <Panel title={t('cards.events.title')} subtitle={t('cards.events.subtitle')}>
          <EventsTable report={data} />
        </Panel>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title={t('title')} description={t('subtitle')} actions={actions} />
      {body}
    </div>
  );
}
