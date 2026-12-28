'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import { useAudit, LoadNotice, type LoadState } from '@/components/audit-ui';
import { Cable, Loader2, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm';
import { Input, Label } from '@/components/ui/input';
import {
  type ApiConnectionProxy,
  createConnectionProxy,
  deleteConnectionProxy,
  getConnectionProxies,
  updateConnectionProxy,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function ConnectionProxiesPage() {
  const ux = useAudit();
  const t = useTranslations('connectivity');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [proxies, setProxies] = useState<ApiConnectionProxy[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(4822);
  const [creating, setCreating] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      setProxies(await getConnectionProxies());
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('proxies.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const valid=!!host.trim() && !/\s/.test(host) && Number.isInteger(port) && port>0 && port<=65535;
  const onCreate = async () => {
    if(!valid)return;
    if (!name) return;
    setCreating(true);
    try {
      await createConnectionProxy({ name, host: host || undefined, port, enabled: true });
      toast.success(t('proxies.toasts.created'));
      setName('');
      setHost('');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('proxies.toasts.createFailed'));
    } finally {
      setCreating(false);
    }
  };

  const onToggle = async (p: ApiConnectionProxy) => {
    setBusyId(p.id);
    try {
      await updateConnectionProxy(p.id, { enabled: !p.enabled });
      await refresh();
    } catch {
      toast.error(t('proxies.toasts.updateFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const onDelete = async (id: string) => {
    const p = proxies.find((x) => x.id === id);
    if (!(await confirm({ title: tc('confirm.deleteNamed', { name: p?.name ?? '' }) }))) return;
    setBusyId(id);
    try {
      await deleteConnectionProxy(id);
      toast.success(t('proxies.toasts.removed'));
      await refresh();
    } catch {
      toast.error(t('proxies.toasts.removeFailed'));
    } finally {
      setBusyId(null);
    }
  };

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('proxies.title')}
        description={t('proxies.description')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('proxies.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label={t('proxies.stats.proxies')} value={proxies.length} icon={Cable} primary />
        <StatCard label={tc('labels.enabled')} value={proxies.filter((p) => p.enabled).length} icon={Cable} />
      </div>

      <ManagementPanels labels={[t('proxies.registeredTitle'), t('proxies.addTitle')]}>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('proxies.registeredTitle')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {proxies.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('proxies.empty')}</p>
          ) : (
            proxies.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Cable className="size-4 text-gold-300" />
                <div className="min-w-0 flex-1 max-sm:basis-1/2">
                  <p className="truncate font-medium">{p.name}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {p.host ? `${p.host}:${p.port ?? 4822}` : '—'}
                  </p>
                </div>
                <Badge variant="outline">{t(`proxies.types.${p.type}`)}</Badge>
                <Badge variant={p.enabled ? 'success' : 'outline'}>{p.enabled ? tc('labels.enabled') : tc('labels.disabled')}</Badge>
                <Button variant="secondary" size="sm" disabled={busyId === p.id} onClick={() => void onToggle(p)}>
                  {p.enabled ? tc('actions.disable') : tc('actions.enable')}
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={busyId === p.id} onClick={() => void onDelete(p.id)} aria-label={tc('actions.delete')}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('proxies.addTitle')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label>{tc('labels.name')}</Label>
            <Input aria-label={tc('labels.name')} placeholder="guacd-eu" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label>{t('proxies.form.host')}</Label>
            <p className="mb-1 text-xs">{ux('guacd')}</p><Input dir="ltr" placeholder="guacd.internal"  value={host} onChange={(e) => setHost(e.target.value)} />
          </div>
          <div>
            <Label>{t('proxies.form.port')}</Label>
            <Input aria-label={t('proxies.form.port')} type="number" min={1} value={port} onChange={(e) => setPort(Number(e.target.value))} />
          </div>
        </div>
        <p role="status">{ux('address')} · {valid?<bdi dir="ltr">{host}:{port}</bdi>:ux('invalid')}</p>
        <Button size="sm" onClick={() => void onCreate()} disabled={!isLive || !valid || !name.trim() || creating}>
          {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {t('proxies.addButton')}
        </Button>
      </Card>
      </ManagementPanels>
    </div>
  );
}
