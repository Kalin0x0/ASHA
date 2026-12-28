'use client';

import { ArrowUpRight, Layers3, Monitor, Rocket } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAudit } from '@/components/audit-ui';
import {
  useBucketFormat,
  useNumbers,
  useReducedMotion,
} from '@/components/composite/monitoring-charts';
import type { ApiMonitoringReport } from '@/lib/api/endpoints';

export function TrafficOverview({ report }: { report: ApiMonitoringReport }) {
  const ux = useAudit();
  const t = useTranslations('dashboard.monitoring');
  const [mode, setMode] = useState<'sessions' | 'launches'>('sessions');
  const sessions = mode === 'sessions';
  const { num } = useNumbers();
  const fmt = useBucketFormat(report.range);
  const still = useReducedMotion();
  const prefix = useId().replace(/:/g, '');
  const Icon = sessions ? Monitor : Rocket;
  const points = report.buckets.map((at, i) => {
    const count = report.activity[i];
    return {
      at,
      value: sessions ? (report.concurrency[i] ?? null) : count ? count.ok + count.failed : null,
    };
  });
  const title = sessions ? t('kpi.active') : t('legend.launches');
  const seriesName = sessions ? t('kpi.peak') : t('legend.launches');
  const value = num(sessions ? report.kpis.activeSessions : report.kpis.launches);
  const peak = num(
    sessions ? report.kpis.peakConcurrent : points.reduce((p, d) => Math.max(p, d.value ?? 0), 0),
  );
  const ticks = { fill: '#dddfff', fontSize: 11 };
  return (
    <section className="traffic-hero on-dark" aria-label={title}>
      <div className="traffic-head">
        <h2>
          <Icon size={18} />
          {title}
        </h2>
        <div className="traffic-toggle">
          {(['sessions', 'launches'] as const).map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={mode === item}
              onClick={() => setMode(item)}
            >
              {ux(item)}
            </button>
          ))}
        </div>
      </div>
      <div className="traffic-numbers tnum">
        <strong>{value}</strong>
        <span>
          <span className="traffic-point" />
          {ux('peak')} <b>{peak}</b>
        </span>
      </div>
      <div
        className="traffic-plot"
        role="img"
        aria-label={seriesName + ' · ' + peak + ' · ' + t('range.' + report.range)}
        dir="ltr"
      >
        {points.some((p) => p.value !== null) ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 8, right: 12, left: 2, bottom: 0 }}>
              <defs>
                <linearGradient id={prefix + 'fill'} x1={0} x2={0} y1={0} y2={1}>
                  <stop offset="0%" stopColor="#5af9ec" stopOpacity={0.6} />
                  <stop offset="55%" stopColor="#54a5ff" stopOpacity={0.37} />
                  <stop offset="100%" stopColor="#766afc" stopOpacity={0} />
                </linearGradient>
                <linearGradient id={prefix + 'stroke'}>
                  <stop offset="0%" stopColor="#c9bcff" />
                  <stop offset="48%" stopColor="#79e5ff" />
                  <stop offset="100%" stopColor="#63ffda" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#ffffff30" strokeDasharray="3 5" />
              <XAxis
                tick={ticks}
                dataKey="at"
                tickFormatter={fmt.axis}
                axisLine={false}
                minTickGap={32}
                tickMargin={8}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                width={28}
                tick={ticks}
                tickFormatter={num}
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tickCount={4}
              />
              <Tooltip
                contentStyle={{
                  background: '#1c1c43',
                  border: '1px solid #736db1',
                  borderRadius: 12,
                  fontSize: 13,
                }}
                itemStyle={{ color: '#85ffe8' }}
                labelStyle={{ color: '#fff' }}
                labelFormatter={(v) => fmt.tip(String(v))}
                formatter={(v) => [num(Number(v)), seriesName]}
                cursor={{ stroke: '#fff8', strokeDasharray: '4 4' }}
              />
              <Area
                type="monotone"
                dataKey="value"
                fill={'url(#' + prefix + 'fill)'}
                stroke={'url(#' + prefix + 'stroke)'}
                strokeWidth={3}
                activeDot={{ fill: '#55ffe0', r: 5 }}
                dot={points.length === 1}
                isAnimationActive={!still}
                animationDuration={450}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <p>{t(sessions ? 'empty.concurrency' : 'empty.activity')}</p>
        )}
      </div>
    </section>
  );
}

// The arc is proportional to available slots on online agents, not an uptime score.
export function CapacityOverview({
  total,
  free,
  onClick,
}: {
  total: number;
  free: number;
  onClick: () => void;
}) {
  const ux = useAudit();
  const { num, pct } = useNumbers();
  const ratio = total ? free / total : 0;
  const gradient = useId().replace(/:/g, '');
  const path = 'M 34 134 A 84 84 0 1 1 186 134';
  return (
    <button type="button" className="capacity-gauge" onClick={onClick} aria-controls="slots">
      <span className="capacity-head">
        <Layers3 size={19} />
        {ux('capacityTitle')}
        <ArrowUpRight size={17} className="rtl:-scale-x-100" />
      </span>
      <span className="capacity-dial" dir="ltr">
        <svg viewBox="0 0 220 156" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1={0} x2={1}>
              <stop offset="0%" stopColor="#7354f7" />
              <stop offset="52%" stopColor="#5075ff" />
              <stop offset="100%" stopColor="#1ac7ad" />
            </linearGradient>
          </defs>
          <path
            d={path}
            fill="none"
            stroke="var(--dial-track)"
            strokeWidth={19}
            strokeLinecap="round"
          />
          {!!free && (
            <path
              d={path}
              fill="none"
              stroke={'url(#' + gradient + ')'}
              pathLength={100}
              strokeDasharray={String(100 * ratio) + ' 100'}
              strokeWidth={19}
              strokeLinecap="round"
            />
          )}
          {Array.from({ length: 27 }, (_, i) => (
            <path
              key={i}
              d="M110 33v5"
              stroke="var(--muted-foreground)"
              opacity={0.55}
              strokeWidth={1.25}
              transform={'rotate(' + (-115 + (i * 230) / 26) + ' 110 98)'}
            />
          ))}
        </svg>
        <span className="gauge-reading">
          <strong className="tnum">{total ? pct(ratio * 100) : '—'}</strong>
          <span>{ux('availability')}</span>
        </span>
      </span>
      <span className="capacity-counts">
        {(
          [
            ['freeSlots', free],
            ['occupied', total - free],
            ['totalSlots', total],
          ] as const
        ).map(([key, value]) => (
          <span key={key}>
            <b className="tnum">{total ? num(value) : '—'}</b>
            {ux(key)}
          </span>
        ))}
      </span>
    </button>
  );
}
