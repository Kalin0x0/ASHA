'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useId, useMemo, useSyncExternalStore } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ApiMonitoringReport, MonitoringRange } from '@/lib/api/endpoints';
import { cn } from '@/lib/utils';

/* Series colours resolve through the theme's tone variables, so every chart
   keeps its contrast in both themes. Status tones (error, warn) only ever mean
   "failed" or "slow"; categories use brand, info, warn and neutral. */
export const SERIES = {
  brand: 'var(--tone-brand-bright)',
  info: 'var(--tone-info-bright)',
  warn: 'var(--tone-warn-bright)',
  error: 'var(--tone-error-bright)',
  success: 'var(--tone-success-bright)',
  neutral: 'var(--muted-foreground)',
} as const;

const PROTOCOL_LABEL: Record<string, string> = {
  KASMVNC: 'KasmVNC',
  NEKO_WEBRTC: 'WebRTC',
  GUAC_RDP: 'RDP',
  GUAC_VNC: 'VNC',
  GUAC_SSH: 'SSH',
};
const PROTOCOL_COLOR = [SERIES.brand, SERIES.info, SERIES.warn, SERIES.neutral, SERIES.success];

export const protocolLabel = (p: string) => PROTOCOL_LABEL[p] ?? p;

const TOOLTIP = {
  contentStyle: {
    background: 'var(--surface-2)',
    border: '1px solid var(--border)',
    borderRadius: 10,
    fontSize: 12,
    boxShadow: 'var(--shadow-lifted)',
  },
  labelStyle: { color: 'var(--muted-foreground)', marginBottom: 4 },
  itemStyle: { color: 'var(--foreground)', padding: 0 },
};
const TICK = { fill: 'var(--muted-foreground)', fontSize: 11 };

function subscribeMotion(cb: () => void) {
  const m = window.matchMedia('(prefers-reduced-motion: reduce)');
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}

/** True when the viewer asked for less motion (and on the server, where nothing animates). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => true,
  );
}

const AXIS_FORMAT: Record<MonitoringRange, Intl.DateTimeFormatOptions> = {
  '24h': { hour: '2-digit', minute: '2-digit' },
  '7d': { weekday: 'short', hour: '2-digit' },
  '30d': { day: 'numeric', month: 'short' },
};
const TIP_FORMAT: Record<MonitoringRange, Intl.DateTimeFormatOptions> = {
  '24h': { weekday: 'short', hour: '2-digit', minute: '2-digit' },
  '7d': { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
  '30d': { weekday: 'short', day: 'numeric', month: 'long' },
};

/** Bucket timestamps in the viewer's locale and zone: short for axes, long for tooltips. */
export function useBucketFormat(range: MonitoringRange) {
  const locale = useLocale();
  return useMemo(() => {
    const axis = new Intl.DateTimeFormat(locale, AXIS_FORMAT[range]);
    const tip = new Intl.DateTimeFormat(locale, TIP_FORMAT[range]);
    return {
      axis: (iso: string) => axis.format(new Date(iso)),
      tip: (iso: string) => tip.format(new Date(iso)),
    };
  }, [locale, range]);
}

/** Numbers in the viewer's locale (Persian digits in fa), plus a percent variant for 0..100 values. */
export function useNumbers() {
  const locale = useLocale();
  return useMemo(() => {
    const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const p = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
    return { num: (v: number) => n.format(v), pct: (v: number) => p.format(v / 100) };
  }, [locale]);
}

/** Fixed-height chart box: reserves its space (no layout shift), reads as one image to screen readers. */
export function ChartFrame({ label, height, children }: { label: string; height: number; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} dir="ltr" style={{ height }} className="w-full min-w-0">
      {children}
    </div>
  );
}

export function ChartEmpty({ height, children }: { height: number; children: ReactNode }) {
  return (
    <div
      style={{ height }}
      className="flex items-center justify-center rounded-lg border border-dashed border-border-subtle px-6 text-center text-[13px] text-muted-foreground"
    >
      {children}
    </div>
  );
}

export function LegendDot({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
      <span
        aria-hidden
        className={cn('inline-block h-2 w-3 rounded-full', dashed && 'h-0 rounded-none border-t-2 border-dashed')}
        style={dashed ? { borderColor: color } : { background: color }}
      />
      {label}
    </span>
  );
}

/* Ticks thin out on narrow ranges so labels never collide. */
const tickGap = (n: number) => (n > 24 ? Math.ceil(n / 7) - 1 : n > 12 ? 3 : 1);

// ── Session activity: launches per bucket, failures stacked on top ───────────
export function ActivityChart({ report, height = 232 }: { report: ApiMonitoringReport; height?: number }) {
  const t = useTranslations('dashboard.monitoring');
  const fmt = useBucketFormat(report.range);
  const { num } = useNumbers();
  const still = useReducedMotion();
  const data = report.buckets.map((b, i) => ({ t: b, ok: report.activity[i]?.ok ?? 0, failed: report.activity[i]?.failed ?? 0 }));
  const total = data.reduce((n, d) => n + d.ok + d.failed, 0);
  if (total === 0) return <ChartEmpty height={height}>{t('empty.activity')}</ChartEmpty>;
  return (
    <ChartFrame label={t('aria.activity', { total, failed: report.kpis.failedLaunches })} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
          <XAxis dataKey="t" tickFormatter={fmt.axis} tick={TICK} axisLine={false} tickLine={false} interval={tickGap(data.length)} />
          <YAxis tickFormatter={num} tick={TICK} axisLine={false} tickLine={false} allowDecimals={false} width={40} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
            labelFormatter={(v) => fmt.tip(String(v))}
            formatter={(v, name) => [num(Number(v)), name === 'ok' ? t('legend.succeeded') : t('legend.failed')]}
          />
          <Bar dataKey="ok" stackId="a" fill={SERIES.brand} isAnimationActive={!still} animationDuration={500} />
          <Bar dataKey="failed" stackId="a" fill={SERIES.error} radius={[3, 3, 0, 0]} isAnimationActive={!still} animationDuration={500} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ── Resource trends: fleet CPU, memory and GPU in percent ────────────────────
export function ResourceChart({ report, height = 232 }: { report: ApiMonitoringReport; height?: number }) {
  const t = useTranslations('dashboard.monitoring');
  const fmt = useBucketFormat(report.range);
  const { pct } = useNumbers();
  const still = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const data = report.buckets.map((b, i) => ({ t: b, ...report.resources[i] }));
  const has = (k: 'cpu' | 'mem' | 'gpu') => data.some((d) => d[k] !== null && d[k] !== undefined);
  const lines = (
    [
      ['cpu', SERIES.brand, t('legend.cpu')],
      ['mem', SERIES.info, t('legend.memory')],
      ['gpu', SERIES.warn, t('legend.gpu')],
    ] as const
  ).filter(([k]) => has(k));
  if (lines.length === 0) return <ChartEmpty height={height}>{t('empty.resources')}</ChartEmpty>;
  const latest = (k: 'cpu' | 'mem' | 'gpu') => [...data].reverse().find((d) => typeof d[k] === 'number')?.[k];
  return (
    <ChartFrame
      label={t('aria.resources', { cpu: latest('cpu') ?? 0, mem: latest('mem') ?? 0 })}
      height={height}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: -6, bottom: 0 }}>
          <defs>
            {lines.map(([k, color]) => (
              <linearGradient key={k} id={`res-${k}-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
          <XAxis dataKey="t" tickFormatter={fmt.axis} tick={TICK} axisLine={false} tickLine={false} interval={tickGap(data.length)} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={pct} tick={TICK} axisLine={false} tickLine={false} width={42} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
            labelFormatter={(v) => fmt.tip(String(v))}
            formatter={(v, name) => [pct(Number(v)), lines.find(([k]) => k === name)?.[2] ?? String(name)]}
          />
          {lines.map(([k, color]) => (
            <Area
              key={k}
              type="monotone"
              dataKey={k}
              stroke={color}
              strokeWidth={2}
              fill={`url(#res-${k}-${id})`}
              dot={false}
              activeDot={{ r: 3.5, fill: color, stroke: 'var(--card)', strokeWidth: 2 }}
              isAnimationActive={!still}
              animationDuration={600}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ── Sessions by protocol: donut with the total in its hole ───────────────────
export function ProtocolDonut({ report, height = 196 }: { report: ApiMonitoringReport; height?: number }) {
  const t = useTranslations('dashboard.monitoring');
  const { num, pct } = useNumbers();
  const still = useReducedMotion();
  const total = report.protocols.reduce((n, p) => n + p.count, 0);
  if (total === 0) return <ChartEmpty height={height}>{t('empty.protocols')}</ChartEmpty>;
  const rows = report.protocols.map((p, i) => ({
    ...p,
    label: protocolLabel(p.protocol),
    color: PROTOCOL_COLOR[i % PROTOCOL_COLOR.length] ?? SERIES.neutral,
    pct: Math.round((p.count / total) * 1000) / 10,
  }));
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <ChartFrame
        label={t('aria.protocols', { list: rows.map((r) => `${r.label} ${pct(r.pct)}`).join(', ') })}
        height={height}
      >
        <div className="relative mx-auto h-full" style={{ width: height }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={rows}
                dataKey="count"
                nameKey="label"
                innerRadius="68%"
                outerRadius="96%"
                paddingAngle={rows.length > 1 ? 2 : 0}
                stroke="var(--card)"
                strokeWidth={2}
                isAnimationActive={!still}
                animationDuration={600}
              >
                {rows.map((r) => (
                  <Cell key={r.protocol} fill={r.color} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display text-2xl font-medium tnum text-foreground">{num(total)}</span>
            <span className="text-[11px] text-muted-foreground">{t('legend.sessions')}</span>
          </div>
        </div>
      </ChartFrame>
      <ul className="w-full min-w-0 space-y-2.5 sm:max-w-[11rem]">
        {rows.map((r) => (
          <li key={r.protocol} className="flex items-center gap-2 text-[13px]">
            <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: r.color }} />
            <span className="min-w-0 flex-1 truncate text-foreground/90">{r.label}</span>
            <span className="tnum text-muted-foreground">{pct(r.pct)}</span>
            <span className="w-10 text-end font-medium tnum text-foreground">{num(r.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Launch duration: median and p95 from request to a running desktop ────────
export function LaunchChart({ report, height = 196 }: { report: ApiMonitoringReport; height?: number }) {
  const t = useTranslations('dashboard.monitoring');
  const fmt = useBucketFormat(report.range);
  const { num } = useNumbers();
  const still = useReducedMotion();
  const { launchDuration: ld } = report;
  if (ld.samples === 0) return <ChartEmpty height={height}>{t('empty.launch')}</ChartEmpty>;
  const data = report.buckets.map((b, i) => ({ t: b, p50: ld.series[i]?.p50 ?? null, p95: ld.series[i]?.p95 ?? null }));
  return (
    <ChartFrame label={t('aria.launch', { p50: ld.p50 ?? 0, p95: ld.p95 ?? 0 })} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
          <XAxis dataKey="t" tickFormatter={fmt.axis} tick={TICK} axisLine={false} tickLine={false} interval={tickGap(data.length) + 1} />
          <YAxis tickFormatter={num} tick={TICK} axisLine={false} tickLine={false} width={40} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
            labelFormatter={(v) => fmt.tip(String(v))}
            formatter={(v, name) => [t('units.seconds', { n: Number(v) }), name === 'p50' ? t('legend.p50') : t('legend.p95')]}
          />
          <Line type="monotone" dataKey="p50" stroke={SERIES.brand} strokeWidth={2} dot={false} connectNulls isAnimationActive={!still} animationDuration={600} />
          <Line
            type="monotone"
            dataKey="p95"
            stroke={SERIES.warn}
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
            connectNulls
            isAnimationActive={!still}
            animationDuration={600}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ── Concurrent sessions: the peak held at once in each bucket ────────────────
export function ConcurrencyChart({ report, height = 176 }: { report: ApiMonitoringReport; height?: number }) {
  const t = useTranslations('dashboard.monitoring');
  const fmt = useBucketFormat(report.range);
  const { num } = useNumbers();
  const still = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const data = report.buckets.map((b, i) => ({ t: b, v: report.concurrency[i] ?? 0 }));
  if (data.every((d) => d.v === 0)) return <ChartEmpty height={height}>{t('empty.concurrency')}</ChartEmpty>;
  return (
    <ChartFrame label={t('aria.concurrency', { peak: report.kpis.peakConcurrent })} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id={`cc-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES.info} stopOpacity={0.28} />
              <stop offset="100%" stopColor={SERIES.info} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
          <XAxis dataKey="t" tickFormatter={fmt.axis} tick={TICK} axisLine={false} tickLine={false} interval={tickGap(data.length) + 1} />
          <YAxis tickFormatter={num} tick={TICK} axisLine={false} tickLine={false} allowDecimals={false} width={40} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
            labelFormatter={(v) => fmt.tip(String(v))}
            formatter={(v) => [num(Number(v)), t('legend.peak')]}
          />
          <Area type="stepAfter" dataKey="v" stroke={SERIES.info} strokeWidth={2} fill={`url(#cc-${id})`} dot={false} isAnimationActive={!still} animationDuration={600} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

// ── Agent capacity: used vs. free slots per agent ────────────────────────────
export function CapacityBars({ agents }: { agents: ApiMonitoringReport['agents'] }) {
  const t = useTranslations('dashboard.monitoring');
  if (agents.length === 0) return <ChartEmpty height={196}>{t('empty.agents')}</ChartEmpty>;
  return (
    <ul className="flex flex-col gap-4">
      {agents.slice(0, 6).map((a) => {
        const online = a.status === 'ONLINE';
        const pct = a.capacity > 0 ? Math.min(100, (a.used / a.capacity) * 100) : 0;
        const tone = pct >= 90 ? SERIES.error : pct >= 70 ? SERIES.warn : SERIES.brand;
        return (
          <li key={a.id} className="min-w-0">
            <div className="mb-1.5 flex items-center gap-2 text-[13px]">
              <span
                aria-hidden
                className={cn('size-1.5 shrink-0 rounded-full', online ? 'bg-success' : 'bg-destructive')}
              />
              <span className="min-w-0 flex-1 truncate font-medium text-foreground/90" dir="ltr">
                {a.hostname}
              </span>
              <span className="tnum text-muted-foreground">
                {online ? (
                  <bdi dir="ltr">{t('capacity.slots', { used: a.used, capacity: a.capacity })}</bdi>
                ) : (
                  t(`agentStatus.${statusKey(a.status)}`)
                )}
              </span>
            </div>
            <div
              role="meter"
              aria-label={t('capacity.aria', { host: a.hostname })}
              aria-valuemin={0}
              aria-valuemax={a.capacity}
              aria-valuenow={a.used}
              className="h-2 overflow-hidden rounded-full bg-[var(--muted)]"
            >
              <div
                className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
                style={{ width: `${online ? pct : 0}%`, background: tone }}
              />
            </div>
            {online && (a.cpuPct !== null || a.memPct !== null) && (
              <div className="mt-1 flex gap-3 text-[11px] text-muted-foreground tnum">
                {a.cpuPct !== null && <span>{t('capacity.cpu', { value: Math.round(a.cpuPct) })}</span>}
                {a.memPct !== null && <span>{t('capacity.mem', { value: Math.round(a.memPct) })}</span>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const statusKey = (s: string) => (['ONLINE', 'OFFLINE', 'DRAINING', 'UNHEALTHY'].includes(s) ? s.toLowerCase() : 'offline');

// ── Session endings: why sessions stopped, ranked ────────────────────────────
const ENDING_COLOR: Record<string, string> = {
  user_ended: SERIES.brand,
  idle_timeout: SERIES.neutral,
  admin_terminate: SERIES.info,
  launch_timeout: SERIES.warn,
  failed: SERIES.error,
};

export function EndingBars({ endings }: { endings: ApiMonitoringReport['endings'] }) {
  const t = useTranslations('dashboard.monitoring');
  const label = useEndingLabel();
  const { num } = useNumbers();
  if (endings.length === 0) return <ChartEmpty height={176}>{t('empty.endings')}</ChartEmpty>;
  const max = Math.max(1, ...endings.map((e) => e.count));
  return (
    <ul className="flex flex-col gap-3.5">
      {endings.slice(0, 6).map((e) => (
        <li key={e.reason} className="flex items-center gap-3 text-[13px]">
          <span className="w-32 shrink-0 truncate text-foreground/90">{label(e.reason)}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--muted)]">
            <div
              className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
              style={{ width: `${(e.count / max) * 100}%`, background: ENDING_COLOR[e.reason] ?? SERIES.neutral }}
            />
          </div>
          <span className="w-10 shrink-0 text-end font-medium tnum text-foreground">{num(e.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Termination reasons are stored as codes; known ones read as words, unknown ones stay as the code. */
export function useEndingLabel() {
  const t = useTranslations('dashboard.monitoring.reasons');
  return useCallback((reason: string) => (t.has(reason) ? t(reason) : reason.replace(/_/g, ' ')), [t]);
}
