'use client';

import {useAudit,Notice} from '@/components/audit-ui';
import { useRef } from 'react';
import { Activity, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AreaTrend } from '@/components/composite/charts';
import { PageHeader } from '@/components/composite/page-header';
import { Card } from '@/components/ui/card';
import { type ApiMetricSeries, getMetricSeries } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';
import type { KpiSeriesPoint } from '@/lib/types';

const METRIC_KEYS = ['cpu', 'memory', 'sessions', 'agents_online','gpu'];

const RANGE_HOURS = [6, 24, 72, 168];

export default function MetricsPage() {
  const t = useTranslations('observability');
  const [metric, setMetric] = useState('cpu');
  const [hours, setHours] = useState(24);
  const [series, setSeries] = useState<KpiSeriesPoint[]>([]);
  const [loading, setLoading] = useState(false);

  const ux=useAudit();
  const label=(m:string)=>m==='agents_online'?ux('online'):m==='gpu'?'GPU':t(`metrics.metricLabels.${m}`);
  const [failed,setFailed]=useState(false);
  const seq=useRef(0);
  const refresh = useCallback(async () => {
    if (!isLive) return;
    const req=++seq.current; setLoading(true); setSeries([]);setFailed(false);
    try {
      const res: ApiMetricSeries = await getMetricSeries(metric==='memory'?'mem':metric, hours);
      if(req===seq.current)setSeries(res.series.map(p=>({t:p.hour.slice(0,10)+' '+p.hour.slice(11,13)+':00 UTC',value:p.avg})));
    } catch {
      if(req===seq.current){setFailed(true);toast.error(t('metrics.loadError'));}
    } finally {
      if(req===seq.current)setLoading(false);
    }
  }, [metric, hours, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('metrics.title')}
        description={t('metrics.description')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t('metrics.liveOnlyNotice')}{' '}
          <code className="code-chip text-xs">NEXT_PUBLIC_API_MODE=live</code>.
        </Card>
      )}

      <Card elevation={1} className="metric-line space-y-4 p-5">
        <h2 aria-live="polite">{label(metric)} · {t(`metrics.rangeLabels.h${hours}`)}</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {METRIC_KEYS.map((m) => (
              <button
                key={m}
                aria-pressed={metric===m} onClick={() => setMetric(m)}
                className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  metric === m
                    ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                    : 'border-border-subtle text-muted-foreground hover:bg-secondary'
                }`}
              >
                {label(m)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {RANGE_HOURS.map((r) => (
              <button
                key={r}
                aria-pressed={hours===r} onClick={() => setHours(r)}
                className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  hours === r
                    ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                    : 'border-border-subtle text-muted-foreground hover:bg-secondary'
                }`}
              >
                {t(`metrics.rangeLabels.h${r}`)}
              </button>
            ))}
          </div>
        </div>

        {failed?<Notice retry={()=>void refresh()}>{ux('failed')}</Notice>:loading ? (
          <div className="flex h-60 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : series.length > 0 ? (
          <AreaTrend data={series} label={label(metric)} unit={metric==='cpu'||metric==='memory'||metric==='gpu'?' %':undefined} />
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">
            <Activity className="mx-auto mb-2 size-6 opacity-40" />
            {t('metrics.noSamples')}
          </p>
        )}
      </Card>
    </div>
  );
}
