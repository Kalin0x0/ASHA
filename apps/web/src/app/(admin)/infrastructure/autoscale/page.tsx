'use client';

import {LoadNotice,type LoadState} from '@/components/audit-ui';
import { useAuth } from '@/lib/api/auth-context';
import {canAccessRoute} from '@/lib/nav';
import { Gauge, Loader2, Network } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { type ApiServerPool, getPools } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function AutoScalePage() {
  const t = useTranslations('infrastructure');
  const {user}=useAuth();
  const edit=!isLive||canAccessRoute('/infrastructure/server-pools',user?.permissions,!!user?.isSystemAdmin);
  const [pools, setPools] = useState<ApiServerPool[]>([]);
  const [loading, setLoading] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      setPools(await getPools());
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('autoscale.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const autoscaled = pools.filter((p) => p.autoscaleConfig);

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('autoscale.title')}
        description={t('autoscale.description')}
        actions={edit &&
          <Button asChild variant="secondary" size="sm">
            <Link href="/infrastructure/server-pools">{t('autoscale.managePools')}</Link>
          </Button>
        }
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('autoscale.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label={t('autoscale.stats.autoscaledPools')} value={autoscaled.length} icon={Gauge} primary />
        <StatCard label={t('autoscale.stats.maxInstances')} value={autoscaled.reduce((a, p) => a + (p.autoscaleConfig?.maxInstances ?? 0), 0)} icon={Network} />
        <StatCard label={t('autoscale.stats.standby')} value={autoscaled.reduce((a, p) => a + (p.autoscaleConfig?.minStandby ?? 0), 0)} icon={Network} />
      </div>

      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('autoscale.activePolicies')} {isLive && !loading && <span className="tnum text-muted-foreground">· {autoscaled.length}</span>}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {autoscaled.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              {t.rich('autoscale.empty', {
                link: (chunks) => !edit ? null : (
                  <Link href="/infrastructure/server-pools" className="text-gold-300 hover:underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : (
            autoscaled.map((p) => {
              const c = p.autoscaleConfig!;
              return (
                <div key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <Gauge className="size-4 text-gold-300" />
                  <div className="min-w-0 flex-1 max-sm:basis-1/2">
                    <p className="[overflow-wrap:anywhere] font-medium">{edit?<Link href={'/infrastructure/server-pools#pool-'+p.id} className="underline">{p.name}</Link>:p.name}</p>
                    <p className="break-words text-xs text-muted-foreground">
                      {t('autoscale.policySummary', {
                        standby: c.minStandby,
                        max: c.maxInstances,
                        perServer: c.perServerSessionLimit,
                        interval: c.checkinIntervalSec,
                      })}
                    </p>
                  </div>
                  <Badge variant="gold">{t(`autoscale.modes.${c.mode}`)}</Badge>
                  <Badge variant="outline">{t(`autoscale.kinds.${p.kind}`)}</Badge>
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
