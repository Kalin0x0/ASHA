'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import { useAudit, LoadNotice, type LoadState } from '@/components/audit-ui';
import { Loader2, Plus, Send, Trash2 } from 'lucide-react';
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
  type ApiLogForwarder,
  type LogForwarderType,
  createLogForwarder,
  deleteLogForwarder,
  getLogForwarders,
  testLogForwarder,
  getFluentBitConfig,
  updateLogForwarder,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

const TYPES: { key: LogForwarderType; label: string }[] = [
  { key: 'syslog', label: 'Syslog' },
  { key: 'splunk_hec', label: 'Splunk HEC' },
  { key: 'elasticsearch', label: 'Elasticsearch' },
  { key: 'loki', label: 'Loki' },
  { key: 'http', label: 'HTTP' },
];

export default function LogForwardingPage() {
  const ux = useAudit();
  const t = useTranslations('observability');
  const tCommon = useTranslations('common');
  const confirm = useConfirm();
  const [forwarders, setForwarders] = useState<ApiLogForwarder[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<LogForwarderType>('loki');
  const [endpoint, setEndpoint] = useState('');
  const [creating, setCreating] = useState(false);

  const [loadState, setLoadState] = useState<LoadState>(isLive ? 'pending' : 'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      setForwarders(await getLogForwarders());
      setLoadState('ready');
    } catch {
      setLoadState((previous) => (previous === 'ready' || previous === 'stale' ? 'stale' : 'failed'));
      toast.error(t('logForwarding.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const examples = {
    syslog: 'tcp://syslog.example.com:514',
    loki: 'http://loki.example.com:3100',
    http: 'https://logs.example.com/events',
    splunk_hec: 'https://splunk.example.com:8088',
    elasticsearch: 'http://elastic.example.com:9200',
  };
  const valid = (() => {
    try {
      const u = new URL(endpoint);
      return (
        !!u.hostname &&
        !u.username &&
        !u.password &&
        (type === 'syslog' ? u.protocol === 'tcp:' : ['http:', 'https:'].includes(u.protocol))
      );
    } catch {
      return false;
    }
  })();
  const [checks, setChecks] = useState<Record<string, string>>({});
  const check = async (id: string) => {
    setBusyId(id);
    try {
      const { content } = await getFluentBitConfig(id);
      if (!content.includes('[OUTPUT]')) throw new Error();
      setChecks((old) => ({ ...old, [id]: new Date().toLocaleString() + ' · ' + ux('configOk') }));
    } catch {
      setChecks((old) => ({ ...old, [id]: new Date().toLocaleString() + ' · ' + ux('failed') }));
    } finally {
      setBusyId(null);
    }
  };
  const [results, setResults] = useState<Record<string, { at: string; testId?: string }>>({});
  async function emitTest(id: string) {
    setBusyId(id);
    try {
      const { at, testId } = await testLogForwarder(id);
      if (!testId || !at) throw new Error();
      setResults((old) => ({ ...old, [id]: { at, testId } }));
    } catch {
      setResults((old) => ({ ...old, [id]: { at: new Date().toISOString() } }));
    } finally {
      setBusyId(null);
    }
  }
  const onCreate = async () => {
    if (!valid) return;
    if (!name) return;
    setCreating(true);
    try {
      await createLogForwarder({ name, type, endpoint: endpoint || undefined, enabled: false });
      toast.success(t('logForwarding.createdToast'), { description: t('logForwarding.createdToastDescription') });
      setName('');
      setEndpoint('');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('logForwarding.createError'));
    } finally {
      setCreating(false);
    }
  };

  const onToggle = async (f: ApiLogForwarder) => {
    setBusyId(f.id);
    try {
      await updateLogForwarder(f.id, { enabled: !f.enabled });
      await refresh();
    } catch {
      toast.error(t('logForwarding.updateError'));
    } finally {
      setBusyId(null);
    }
  };

  const onDelete = async (id: string) => {
    const forwarder = forwarders.find((f) => f.id === id);
    if (!(await confirm({ title: tCommon('confirm.deleteNamed', { name: forwarder?.name ?? '' }) }))) return;
    setBusyId(id);
    try {
      await deleteLogForwarder(id);
      toast.success(t('logForwarding.deletedToast'));
      await refresh();
    } catch {
      toast.error(t('logForwarding.deleteError'));
    } finally {
      setBusyId(null);
    }
  };

  if (loadState === 'pending' || loadState === 'failed')
    return <LoadNotice state={loadState} retry={() => void refresh()} />;
  return (
    <div className="space-y-6">
      {loadState === 'stale' && <LoadNotice state={loadState} retry={() => void refresh()} />}
      <PageHeader title={t('logForwarding.title')} description={t('logForwarding.description')} />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t('logForwarding.liveOnlyNotice')} <code className="code-chip text-xs">NEXT_PUBLIC_API_MODE=live</code>.
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label={t('logForwarding.forwarders')} value={forwarders.length} icon={Send} primary />
        <StatCard
          label={tCommon('labels.enabled')}
          value={forwarders.filter((f) => f.enabled).length}
          icon={Send}
        />
      </div>

      <ManagementPanels labels={[t('logForwarding.configuredForwarders'), t('logForwarding.addForwarder')]}>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('logForwarding.configuredForwarders')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {forwarders.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('logForwarding.emptyList')}</p>
          ) : (
            forwarders.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Send className="size-4 text-gold-300" />
                <div className="min-w-0 flex-1 max-sm:basis-1/2">
                  <p className="truncate font-medium">{f.name}</p>
                  <p dir="ltr" className="break-all text-xs text-muted-foreground">
                    {f.endpoint ?? '—'}
                  </p>
                  <p role="status" className="text-xs">
                    {checks[f.id]}
                  </p>
                </div>
                <Button variant="secondary" size="sm" disabled={busyId !== null} onClick={() => void check(f.id)}>
                  {ux('checkConfig')}
                </Button>
                {f.enabled && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyId !== null}
                    onClick={() => void emitTest(f.id)}
                    aria-label={ux('testEvent') + ' · ' + f.name}
                  >
                    {ux('testEvent')}
                  </Button>
                )}
                <Badge variant="gold">{f.type}</Badge>
                <Badge variant={f.enabled ? 'success' : 'outline'}>
                  {f.enabled ? tCommon('labels.enabled') : tCommon('labels.disabled')}
                </Badge>
                <Button variant="secondary" size="sm" disabled={busyId !== null} onClick={() => void onToggle(f)}>
                  {f.enabled ? tCommon('actions.disable') : tCommon('actions.enable')}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busyId !== null}
                  aria-label={tCommon('confirm.deleteNamed', { name: f.name })}
                  onClick={() => void onDelete(f.id)}
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
                {results[f.id] && (
                  <div className="basis-full break-words text-sm" role="status">
                    {new Date(results[f.id]!.at).toLocaleString()} ·{' '}
                    {results[f.id]!.testId ? ux('testLogged') : ux('testLogFailed')}
                    {results[f.id]!.testId && (
                      <code dir="ltr" className="block select-all break-all">
                        {results[f.id]!.testId}
                      </code>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('logForwarding.addForwarder')}</h2>
        <div className="flex flex-wrap gap-2">
          {TYPES.map((t) => (
            <button
              key={t.key}
              aria-pressed={type === t.key}
              onClick={() => {
                if (t.key !== type && (!endpoint || window.confirm(ux('confirmSwitch')))) {
                  setType(t.key);
                  setEndpoint('');
                }
              }}
              className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                type === t.key
                  ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                  : 'border-border-subtle text-muted-foreground hover:bg-secondary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="log-name">{tCommon('labels.name')}</Label>
            <Input id="log-name" placeholder="prod-loki" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="log-endpoint">
              {t('logForwarding.endpointUrl')} · {TYPES.find((opt) => opt.key === type)?.label}
            </Label>
            <Input
              id="log-endpoint"
              dir="ltr"
              aria-invalid={!!endpoint && !valid}
              placeholder={examples[type]}
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
            />
          </div>
        </div>
        <p className="break-all text-sm">
          <bdi dir="ltr">{examples[type]}</bdi> · {ux('logHelp')} {type === 'splunk_hec' && 'SPLUNK_HEC_TOKEN'}{' '}
          {endpoint && !valid && ux('invalid')}
        </p>
        <Button size="sm" onClick={() => void onCreate()} disabled={!isLive || !name.trim() || !valid || creating}>
          {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {t('logForwarding.addForwarder')}
        </Button>
      </Card>
      </ManagementPanels>
    </div>
  );
}
