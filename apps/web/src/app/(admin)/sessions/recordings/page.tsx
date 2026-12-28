'use client';

import { useAudit } from '@/components/audit-ui';
import { useQueryNotice } from '@/components/audit-ui';
import { useState } from 'react';
import { apiFetch } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { isLive } from '@/lib/api/mode';
import { Clock, Film, HardDrive } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Monogram } from '@/components/composite/monogram';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useRecordings } from '@/lib/hooks';
import type { RecordingRow } from '@/lib/types';
import { formatDuration } from '@/lib/utils';

const STATUS_VARIANT: Record<RecordingRow['status'], 'success' | 'info' | 'outline' | 'destructive'> = {
  AVAILABLE: 'success',
  RECORDING: 'info',
  FINALIZING: 'outline',
  FAILED: 'destructive',
};

export default function RecordingsPage() {
  const ux = useAudit();
  const queryNotice = useQueryNotice(['recordings']);
  const t = useTranslations('sessions');
  const tc = useTranslations('common');
  const recordings = useRecordings();
  const totalMb = recordings.reduce((s, r) => s + r.sizeMb, 0);
  const avgDuration =
    recordings.length > 0
      ? Math.floor(recordings.reduce((s, r) => s + r.durationSec, 0) / recordings.length)
      : 0;

  if (queryNotice) return queryNotice;
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('recordings.title')}
        description={t('recordings.description')}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label={t('recordings.stats.recordings')} value={recordings.length} icon={Film} primary />
        <StatCard label={t('recordings.stats.totalStored')} value={Math.round(totalMb / 1024)} icon={HardDrive} />
        <StatCard label={t('recordings.stats.avgDuration')} value={Math.round(avgDuration / 60)} icon={Clock} tone="success" />
      </div>

      {recordings.length > 0 ? (
        <Card elevation={1} className="overflow-hidden">
          <div tabIndex={0} className="overflow-x-auto">
            <table className="compact-rows compact-19 w-full text-sm">
              <caption className="sr-only">{t('recordings.title')}</caption>
              <thead>
                <tr className="table-head">
                  <th scope="col" className="px-5 py-3 font-medium">{t('recordings.columns.workspace')}</th>
                  <th scope="col" className="px-5 py-3 font-medium">{t('recordings.columns.user')}</th>
                  <th scope="col" className="px-5 py-3 font-medium">{t('recordings.columns.protocol')}</th>
                  <th scope="col" className="px-5 py-3 font-medium">{t('recordings.columns.duration')}</th>
                  <th scope="col" className="px-5 py-3 font-medium">{t('recordings.columns.size')}</th>
                  <th scope="col" className="px-5 py-3 font-medium">{tc('labels.status')}</th>
                </tr>
              </thead>
              <tbody>
                {recordings.map((r) => (
                  <tr
                    key={r.id}
                    className="table-row"
                  >
                    <td data-label={t('recordings.columns.workspace')} className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Monogram name={r.workspaceName} className="size-9" />
                        <div className="break-all font-medium">{r.workspaceName}
                          <div className="text-xs text-muted-foreground">{ux('recordDate')} · {new Date(r.startedAt).toLocaleString()}</div>
                          {r.status === 'AVAILABLE' && <Playback id={r.id}/>}
                        </div>
                      </div>
                    </td>
                    <td data-label={t('recordings.columns.user')} className="px-5 py-3 text-muted-foreground">{r.user}</td>
                    <td data-label={t('recordings.columns.protocol')} className="px-5 py-3">
                      <Badge variant="outline">{r.protocol}</Badge>
                    </td>
                    <td data-label={t('recordings.columns.duration')} className="px-5 py-3 tnum text-muted-foreground">{formatDuration(r.durationSec)}</td>
                    <td data-label={t('recordings.columns.size')} className="px-5 py-3 tnum text-muted-foreground">
                      {r.sizeMb >= 1024 ? `${(r.sizeMb / 1024).toFixed(1)} GB` : `${r.sizeMb} MB`}
                    </td>
                    <td data-label={tc('labels.status')} className="px-5 py-3">
                      <Badge variant={STATUS_VARIANT[r.status]} className="capitalize">
                        {t(`recordings.status.${r.status}`)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card elevation={1} className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-aurora opacity-[0.12]" />
          <div className="relative flex flex-col items-center gap-5 px-6 py-20 text-center">
            <span className="flex size-16 items-center justify-center rounded-2xl border border-gold-500/30 bg-gold-500/10 text-gold-300">
              <Film className="size-7" />
            </span>
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-medium">{t('recordings.emptyTitle')}</h2>
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                {t('recordings.emptyDescription')}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5 rounded-full border border-border-subtle px-3 py-1.5">
                <span className="size-1.5 rounded-full bg-gold-400" /> {t('recordings.features.s3Storage')}
              </span>
              <span className="flex items-center gap-1.5 rounded-full border border-border-subtle px-3 py-1.5">
                <span className="size-1.5 rounded-full bg-gold-400" /> {t('recordings.features.playback')}
              </span>
              <span className="flex items-center gap-1.5 rounded-full border border-border-subtle px-3 py-1.5">
                <span className="size-1.5 rounded-full bg-gold-400" /> {t('recordings.features.optIn')}
              </span>
              <span className="flex items-center gap-1.5 rounded-full border border-border-subtle px-3 py-1.5">
                <span className="size-1.5 rounded-full bg-gold-400" /> {t('recordings.features.retention')}
              </span>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function Playback({id}:{id:string}) {
  const ux=useAudit();
  const [links,setLinks]=useState<string[]>();
  const [pending,setPending]=useState(false);
  const [failed,setFailed]=useState(false);
  const open=async()=>{
    setPending(true); setFailed(false);
    try {
      const response=await apiFetch<{configured:boolean;segments:string[]}>('/recordings/'+encodeURIComponent(id)+'/playback');
      setLinks(response.configured ? response.segments.filter(link=>/^https?:\/\//i.test(link)) : []);
    } catch {setFailed(true);} finally {setPending(false);}
  };
  if(!isLive) return <p>{ux('missing')}</p>;
  if(links) return links.length ? <div>{links.map((link,i)=><a key={link} className="block underline" target="_blank" rel="noreferrer" href={link}>{ux('segment')} {i+1}</a>)}</div> : <p>{ux('storage')}</p>;
  return <Button variant="secondary" size="sm" disabled={pending} onClick={()=>void open()}>{failed?ux('retry'):ux('recording')}</Button>;
}
