'use client';

import { useEffect } from 'react';
import { useAuth } from '@/lib/api/auth-context';
import { canAccessRoute } from '@/lib/nav';
import {
  Activity,
  ChartNoAxesCombined,
  Clock3,
  Gauge,
  ListFilter,
  Rocket,
  Server,
  CalendarDays,
  Check,
  ChevronDown,
  CircleStop,
  Layers,
  type LucideIcon,
  MapPin,
  Play,
  RefreshCw,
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
  ConcurrencyChart,
  EndingBars,
  FailureBars,
  KpiTile,
  LaunchChart,
  LegendDot,
  ProtocolDonut,
  ResourceChart,
  SERIES,
  SlotBars,
  TelemetryGaps,
  UTILIZATION_SHOWN,
  UtilizationBars,
  protocolLabel,
  useEndingLabel,
  useNumbers,
} from '@/components/composite/monitoring-charts';
import { sessionCapacity } from '@/lib/session-capacity';
import { TrafficOverview, CapacityOverview } from '@/components/composite/traffic-overview';
import { PageHeader } from '@/components/composite/page-header';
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
import type { ApiMonitoringReport, MonitoringFilter, MonitoringRange } from '@/lib/api/endpoints';
import { API_MODE } from '@/lib/api/mode';
import { useMonitoring } from '@/lib/hooks';
import { useHydrated } from '@/lib/use-hydrated';
import { cn } from '@/lib/utils';

const RANGES: MonitoringRange[] = ['24h', '7d', '30d'];

function Panel({
  id,
  title,
  subtitle,
  aside,
  children,
  className,
  center,
}: {
  id?: string;
  title: string;
  subtitle?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Centre short content vertically when a taller neighbour sets the row height. */
  center?: boolean;
}) {
  return (
    <Card
      id={id}
      role={id ? 'region' : undefined}
      aria-label={id ? title : undefined}
      tabIndex={id ? -1 : undefined}
      elevation="glass"
      className={cn(id && 'dash-anchor', 'dashboard-panel flex min-w-0 flex-col', className)}
    >
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-x-4 gap-y-2 pb-3">
        <div className="min-w-0">
          <CardTitle className="font-display text-base font-semibold">{title}</CardTitle>
          {subtitle && <p className="mt-0.5 text-[12px] text-muted-foreground">{subtitle}</p>}
        </div>
        {aside && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{aside}</div>}
      </CardHeader>
      <CardContent className={cn('flex-1', center && 'flex flex-col justify-center')}>
        {children}
      </CardContent>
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

/** "Today, 22:16:41" for the last two days, a short date before that. */
function useEventTime() {
  const locale = useLocale();
  return useMemo(() => {
    const clock = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const dated = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return (iso: string) => {
      const d = new Date(iso);
      const days = Math.round((dayStart(d) - dayStart(new Date())) / 86_400_000);
      if (days < -1) return dated.format(d);
      const word = rel.format(days, 'day');
      return `${word.charAt(0).toLocaleUpperCase(locale)}${word.slice(1)}, ${clock.format(d)}`;
    };
  }, [locale]);
}

const EVENTS_SHOWN = 8;

function EventsTable({ report }: { report: ApiMonitoringReport }) {
  const t = useTranslations('dashboard.monitoring');
  const hydrated = useHydrated();
  const duration = useDuration();
  const ending = useEndingLabel();
  const time = useEventTime();
  const { user } = useAuth();
  const allowed = (url: string) =>
    API_MODE === 'mock' || canAccessRoute(url, user?.permissions, !!user?.isSystemAdmin);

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
    <div tabIndex={0} className="-mx-2 overflow-x-auto">
      <table className="compact-rows compact-12 w-full min-w-[36rem] border-separate border-spacing-0 text-[13px]">
        <caption className="sr-only">{t('cards.events.title')}</caption>
        <thead>
          <tr className="text-start text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            <th scope="col" className="w-44 px-2 pb-2 text-start font-semibold">
              {t('table.time')}
            </th>
            <th scope="col" className="w-56 px-2 pb-2 text-start font-semibold">
              {t('table.agent')}
            </th>
            <th scope="col" className="px-2 pb-2 text-start font-semibold">
              {t('table.event')}
            </th>
            <th scope="col" className="w-28 px-2 pb-2 text-end font-semibold">
              {t('table.severity')}
            </th>
          </tr>
        </thead>
        <tbody>
          {report.events.slice(0, EVENTS_SHOWN).map((e) => {
            const { icon: Icon, className } = EVENT_ICON[e.type] ?? EVENT_ICON.ended;
            const { text, detail } = describe(e);
            const id = e.id.split(':')[0] ?? e.id;
            const url =
              e.type === 'launched' || e.type === 'ended' || e.type === 'failed'
                ? allowed('/sessions/history')
                  ? '/sessions/' + encodeURIComponent(id)
                  : null
                : allowed('/infrastructure/agents')
                  ? '/infrastructure/agents#agent-' + encodeURIComponent(id)
                  : null;
            return (
              <tr key={e.id} className="align-top transition-colors hover:bg-[var(--muted)]/40">
                <td
                  data-label={t('table.time')}
                  className="whitespace-nowrap border-t border-border-subtle px-2 py-2.5 tnum text-muted-foreground"
                >
                  <time dateTime={e.at}>{hydrated ? time(e.at) : ' '}</time>
                </td>
                <td
                  data-label={t('table.agent')}
                  className="border-t border-border-subtle px-2 py-2.5 text-foreground/90"
                >
                  <span className="block max-w-[13rem] truncate" dir="ltr">
                    {e.agent ?? '—'}
                  </span>
                </td>
                <td
                  data-label={t('table.event')}
                  className="border-t border-border-subtle px-2 py-2.5"
                >
                  <div className="flex items-start gap-2">
                    <Icon aria-hidden className={cn('mt-0.5 size-3.5 shrink-0', className)} />
                    <p className="min-w-0 text-foreground">
                      {url ? (
                        <Link
                          className="underline underline-offset-4"
                          id={'event-' + e.id}
                          href={url}
                          onClick={(click) => {
                            if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey)
                              return;
                            try {
                              sessionStorage.setItem(
                                'asha.dashboard.return',
                                JSON.stringify({
                                  query: location.search,
                                  at: Date.now(),
                                  top: click.currentTarget.closest('main')?.scrollTop ?? 0,
                                  event: e.id,
                                }),
                              );
                            } catch {
                              /* Storage is optional. */
                            }
                          }}
                        >
                          {text}
                        </Link>
                      ) : (
                        text
                      )}
                      {detail && <span className="text-muted-foreground"> – {detail}</span>}
                    </p>
                  </div>
                </td>
                <td
                  data-label={t('table.severity')}
                  className="border-t border-border-subtle px-2 py-2.5 text-end"
                >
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

function FilterMenu({
  icon: Icon,
  label,
  value,
  allLabel,
  options,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  value: string | undefined;
  allLabel: string;
  options: Array<{ id: string; label: string }>;
  onChange: (id: string | undefined) => void;
}) {
  const current = options.find((o) => o.id === value)?.label ?? allLabel;
  const items = [{ id: undefined, label: allLabel }, ...options];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          className="max-w-[13rem] gap-2"
          aria-label={`${label}: ${current}`}
        >
          <Icon className="size-4 shrink-0" />
          <span className="truncate">{current}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
        {items.map((o) => (
          <DropdownMenuItem
            key={o.id ?? 'all'}
            onClick={() => onChange(o.id)}
            aria-current={o.id === value ? 'true' : undefined}
          >
            <Check className={cn('size-4', o.id === value ? 'opacity-100' : 'opacity-0')} />
            <span className="truncate">{o.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LoadingGrid() {
  return (
    <div aria-hidden className="space-y-4">
      <div className="traffic-layout">
        <Skeleton className="h-[20rem] rounded-3xl" />
        <Skeleton className="h-[10rem] rounded-3xl lg:h-[20rem]" />
      </div>
      <div className="dashboard-kpis">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[9.5rem] rounded-2xl" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-[22rem] rounded-2xl" />
        <Skeleton className="h-[22rem] rounded-2xl" />
      </div>
      <div className="dash-panels">
        {[0, 1, 2, 3].map((i) => (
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
  const [filter, setFilter] = useState<MonitoringFilter>({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const value = params.get('range');
    if (value === '7d' || value === '30d') setRange(value);
    setFilter({
      zoneId: params.get('zone') || undefined,
      agentId: params.get('agent') || undefined,
    });
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams({ range });
    if (filter.zoneId) params.set('zone', filter.zoneId);
    if (filter.agentId) params.set('agent', filter.agentId);
    window.history.replaceState(null, '', '?' + params);
  }, [ready, range, filter]);
  const { data, isLoading, isFetching, isError, forbidden, updatedAt, refetch } = useMonitoring(
    range,
    filter,
  );
  // main, rather than the window, owns the scroll position. Restore after
  // the selected time range and its event table have been loaded.
  useEffect(() => {
    if (!ready || !data || isLoading) return;
    const frame = requestAnimationFrame(() => {
      try {
        const key = 'asha.dashboard.return';
        const raw = sessionStorage.getItem(key);
        if (!raw) return;
        sessionStorage.removeItem(key);
        const saved = JSON.parse(raw) as { query: string; at: number; top: number; event: string };
        if (saved.query !== location.search || Date.now() - saved.at > 1800000) return;
        const main = document.querySelector('main');
        if (main) main.scrollTop = saved.top;
        document.getElementById('event-' + saved.event)?.focus({ preventScroll: true });
      } catch {
        /* Navigation also works without storage. */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, data, isLoading]);
  const duration = useDuration();
  const { num, pct } = useNumbers();
  const ux = useTranslations('common.audit');
  const { user } = useAuth();
  const mayViewAgents =
    API_MODE === 'mock' ||
    canAccessRoute('/infrastructure/agents', user?.permissions, !!user?.isSystemAdmin);
  function jump(id: string) {
    const section = document.getElementById(id);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({ block: 'start' });
  }
  const zones = data?.filters?.zones ?? [];
  const agentOptions = (data?.filters?.agents ?? []).filter(
    (a) => !filter.zoneId || a.zoneId === filter.zoneId,
  );

  const updated = useMemo(
    () =>
      hydrated && updatedAt
        ? new Intl.DateTimeFormat(locale, {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }).format(updatedAt)
        : null,
    [hydrated, locale, updatedAt],
  );

  const badges = !forbidden && data && (
    <>
      {API_MODE === 'live' && (
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
            isError
              ? 'border-warning/25 bg-warning/10 text-warning'
              : 'border-success/20 bg-success/10 text-success',
          )}
          role="status"
        >
          <span
            className={cn(
              'size-1.5 rounded-full',
              isError ? 'bg-warning' : 'bg-success animate-pulse-ring',
            )}
          />
          {isError ? t('stale') : t('live')}
          {updated && (
            <span className="font-normal text-muted-foreground">
              · {t('updated', { time: updated })}
            </span>
          )}
        </span>
      )}
      {API_MODE === 'mock' && (
        <span className="inline-flex items-center rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
          {t('demoData')}
        </span>
      )}
    </>
  );

  const actions = (
    <div className="dashboard-filters flex flex-wrap items-center gap-2">
      {zones.length > 1 && (
        <FilterMenu
          icon={MapPin}
          label={t('filter.zone')}
          value={filter.zoneId}
          allLabel={t('filter.allZones')}
          options={zones.map((z) => ({ id: z.id, label: z.name }))}
          onChange={(zoneId) =>
            setFilter((f) => ({
              zoneId,
              // Keep the agent only while it still sits in the chosen zone.
              agentId:
                zoneId && data?.filters?.agents.find((a) => a.id === f.agentId)?.zoneId !== zoneId
                  ? undefined
                  : f.agentId,
            }))
          }
        />
      )}
      {(data?.filters?.agents.length ?? 0) > 1 && (
        <FilterMenu
          icon={Layers}
          label={t('filter.agent')}
          value={filter.agentId}
          allLabel={t('filter.allAgents')}
          options={agentOptions.map((a) => ({ id: a.id, label: a.hostname }))}
          onChange={(agentId) => setFilter((f) => ({ ...f, agentId }))}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="secondary"
            size="sm"
            className="gap-2"
            aria-label={t('range.label', { range: t(`range.${range}`) })}
          >
            <CalendarDays className="size-4" />
            {t(`range.${range}`)}
            <ChevronDown className="size-3.5 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {RANGES.map((r) => (
            <DropdownMenuItem
              key={r}
              onClick={() => setRange(r)}
              aria-current={r === range ? 'true' : undefined}
            >
              <Check className={cn('size-4', r === range ? 'opacity-100' : 'opacity-0')} />
              {t(`range.${r}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="secondary"
        size="icon"
        onClick={refetch}
        disabled={isFetching}
        aria-label={t('refresh')}
      >
        <RefreshCw
          className={cn('size-4', isFetching && 'animate-spin motion-reduce:animate-none')}
        />
      </Button>
    </div>
  );

  let body: ReactNode;
  if (forbidden) {
    body = (
      <Card elevation="glass">
        <EmptyState
          icon={ShieldAlert}
          title={t('forbidden.title')}
          description={t('forbidden.body')}
        />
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
    const ld = data.launchDuration;
    const ok = k.launches - k.failedLaunches;
    const slots = sessionCapacity(data.agents);
    const sections = [
      { id: 'pulse', icon: Activity, label: ux('focus') },
      { id: 'capacity', icon: Gauge, label: ux('health') },
      { id: 'distribution', icon: ChartNoAxesCombined, label: ux('analysis') },
      { id: 'events', icon: ListFilter, label: t('cards.events.title') },
    ];

    body = (
      <div className={cn('space-y-4', isFetching && 'is-refreshing')}>
        <div id="pulse" tabIndex={-1} className="traffic-layout dash-anchor">
          <TrafficOverview report={data} />
          <CapacityOverview
            free={slots.free}
            total={slots.capacity}
            onClick={() => jump('slots')}
          />
        </div>
        <section aria-label={ux('focus')} className="dashboard-kpis dash-anchor">
          <KpiTile
            icon={Rocket}
            label={t('kpi.successful')}
            value={num(ok)}
            tone="success"
            detail={ux('successRate')}
            detailValue={k.launches ? pct((100 * ok) / k.launches) : '—'}
            series={data.activity.map((b) => b.ok)}
            target={() => jump('starts')}
          />
          <KpiTile
            icon={XCircle}
            label={t('kpi.failed')}
            value={num(k.failedLaunches)}
            tone="error"
            detail={ux('failureRate')}
            detailValue={k.launches ? pct((100 * k.failedLaunches) / k.launches) : '—'}
            series={data.activity.map((b) => b.failed)}
            target={() => jump('failures')}
          />
          <KpiTile
            icon={Server}
            label={t('kpi.agents')}
            value={num(k.agentsOnline)}
            suffix={'/ ' + num(k.agentsTotal)}
            tone="info"
            detail={ux('down')}
            detailValue={num(Math.max(0, k.agentsTotal - k.agentsOnline))}
            alert={k.agentsOnline < k.agentsTotal ? 'warn' : undefined}
            series={data.agentsOnlineSeries}
            target={() => jump('utilization')}
          />
          <KpiTile
            icon={Clock3}
            label={t('kpi.p95')}
            value={ld.p95 === null ? '—' : num(Math.round(ld.p95))}
            suffix={ld.p95 === null ? undefined : t('units.secondsShort')}
            tone="sky"
            detail={t('legend.p50Short')}
            detailValue={
              ld.p50 === null ? ux('noSample') : t('units.seconds', { n: Math.round(ld.p50) })
            }
            series={ld.series.map((b) => b.p95)}
            target={() => jump('duration')}
          />
        </section>

        <nav className="jump-bar" aria-label={ux('sectionJump')}>
          {sections.map(({ id, icon: Icon, label }) => (
            <button type="button" key={id} onClick={() => jump(id)} aria-controls={id}>
              <Icon size={15} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        {/* The two large charts: launches over time and fleet resources */}
        <div className="dash-charts">
          <Panel
            id="starts"
            title={t(`cards.activity.title.${range}`)}
            aside={
              <>
                <LegendDot color={SERIES.success} label={t('legend.successfulCount', { n: ok })} />
                <LegendDot
                  color={SERIES.error}
                  label={t('legend.failedCount', { n: k.failedLaunches })}
                />
              </>
            }
          >
            <ActivityChart report={data} height={215} />
            <div className="rate-line">
              <span>{ux('successRate')}</span>
              <span className="rate-meter" aria-hidden>
                <span style={{ width: k.launches ? (ok / k.launches) * 100 + '%' : '0%' }} />
              </span>
              <strong className="tnum">{k.launches ? pct((ok * 100) / k.launches) : '—'}</strong>
            </div>
          </Panel>
          <Panel
            title={t('cards.resources.title')}
            aside={
              <>
                <LegendDot color={SERIES.brand} label={t('legend.cpu')} />
                <LegendDot color={SERIES.info} label={t('legend.memory')} />
                {data.resources.some((r) => r.gpu !== null) && (
                  <LegendDot color={SERIES.warn} label={t('legend.gpu')} />
                )}
              </>
            }
          >
            <ResourceChart report={data} height={215} />
            <TelemetryGaps report={data} />
          </Panel>
        </div>

        {/* Fleet health: why launches fail, how loaded each agent is, room left, launch speed */}
        <div
          id="capacity"
          tabIndex={-1}
          role="region"
          aria-label={ux('health')}
          className="dash-anchor dash-panels"
        >
          <Panel
            id="failures"
            title={t('cards.failures.title')}
            subtitle={t('cards.failures.subtitle')}
          >
            <FailureBars failures={data.failures ?? []} />
          </Panel>
          <Panel
            id="utilization"
            title={t('cards.utilization.title')}
            subtitle={t('cards.utilization.subtitle')}
            aside={
              <>
                <LegendDot color={SERIES.brand} label={t('legend.cpu')} />
                <LegendDot color={SERIES.info} label={t('legend.memory')} />
              </>
            }
          >
            <UtilizationBars agents={data.agents} />
            {mayViewAgents && data.agents.length > UTILIZATION_SHOWN && (
              <Button asChild variant="ghost" size="sm" className="mt-3">
                <Link href="/infrastructure/agents">{t('cards.utilization.viewAll')}</Link>
              </Button>
            )}
          </Panel>
          <Panel id="slots" title={t('cards.slots.title')} subtitle={t('cards.slots.subtitle')}>
            <SlotBars {...slots} />
          </Panel>
          <Panel
            id="duration"
            title={t('cards.launch.title')}
            subtitle={t('cards.launch.subtitle')}
            aside={
              ld.samples > 0 && (
                <>
                  <LegendDot color={SERIES.brand} label={t('legend.p50Short')} />
                  <LegendDot color={SERIES.info} label={t('legend.p95Short')} />
                </>
              )
            }
          >
            <LaunchChart report={data} />
          </Panel>
        </div>

        {/* Sessions: protocols, how many ran at once, how they ended, where they went */}
        <div
          id="distribution"
          tabIndex={-1}
          role="region"
          aria-label={ux('analysis')}
          className="dash-anchor dash-panels"
        >
          <Panel title={t('cards.protocols.title')} center>
            <ProtocolDonut report={data} />
          </Panel>
          <Panel
            title={t('cards.concurrency.title')}
            subtitle={t('cards.concurrency.subtitle')}
            aside={
              k.avgSessionMinutes !== null && (
                <Figure
                  label={t('cards.concurrency.avgLength')}
                  value={duration(k.avgSessionMinutes * 60)}
                />
              )
            }
          >
            <ConcurrencyChart report={data} />
          </Panel>
          <Panel title={t('cards.endings.title')} subtitle={t('cards.endings.subtitle')}>
            <EndingBars endings={data.endings} />
          </Panel>
          <Panel title={t('cards.targets.title')} subtitle={t('cards.targets.subtitle')}>
            <BarRank items={data.topTargets} />
          </Panel>
        </div>

        {/* Event log across the full width, so messages are not squeezed */}
        <div id="events" tabIndex={-1} className="dash-anchor">
          <Panel title={t('cards.events.title')}>
            <EventsTable report={data} />
          </Panel>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard space-y-4">
      <PageHeader title={ux('monitoring')} titleAside={badges} actions={actions} />
      {body}
    </div>
  );
}
