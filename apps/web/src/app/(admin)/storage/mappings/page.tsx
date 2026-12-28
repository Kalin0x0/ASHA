'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import { useAudit, LoadNotice, type LoadState } from '@/components/audit-ui';
import { FolderTree, Loader2, Lock, Plus, Trash2 } from 'lucide-react';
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
  type ApiStorageMapping,
  type StorageKind,
  createStorageMapping,
  deleteStorageMapping,
  getStorageMappings,
  updateStorageMapping,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

const KINDS: { key: StorageKind; fields: { key: string; labelKey: string; secret?: boolean }[] }[] = [
  {
    key: 'S3',
    fields: [
      { key: 'bucket', labelKey: 'bucket' },
      { key: 'region', labelKey: 'region' },
      { key: 'accessKeyId', labelKey: 'accessKeyId' },
      { key: 'secretAccessKey', labelKey: 'secretAccessKey', secret: true },
      { key: 'endpoint', labelKey: 'endpoint' },
    ],
  },
  { key: 'NEXTCLOUD', fields: [{ key: 'url', labelKey: 'webdavUrl' }, { key: 'username', labelKey: 'username' }, { key: 'password', labelKey: 'password', secret: true }] },
  { key: 'GDRIVE', fields: [{ key: 'clientId', labelKey: 'clientId' }, { key: 'clientSecret', labelKey: 'clientSecret', secret: true }, { key: 'refreshToken', labelKey: 'refreshToken', secret: true }] },
  { key: 'ONEDRIVE', fields: [{ key: 'clientId', labelKey: 'clientId' }, { key: 'clientSecret', labelKey: 'clientSecret', secret: true }, { key: 'refreshToken', labelKey: 'refreshToken', secret: true }] },
  { key: 'DROPBOX', fields: [{ key: 'accessToken', labelKey: 'accessToken', secret: true }] },
  { key: 'CUSTOM', fields: [{ key: 'remote', labelKey: 'rcloneRemote' }] },
];

const SCOPES = ['USER', 'GROUP', 'WORKSPACE'] as const;

export default function StorageMappingsPage() {
  const ux = useAudit();
  const t = useTranslations('storage');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [mappings, setMappings] = useState<ApiStorageMapping[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [kind, setKind] = useState<StorageKind>('S3');
  const [name, setName] = useState('');
  const [mountPath, setMountPath] = useState('/mnt/storage');
  const [scope, setScope] = useState<(typeof SCOPES)[number]>('GROUP');
  const [readOnly, setReadOnly] = useState(false);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      setMappings(await getStorageMappings());
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('mappings.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onCreate = async () => {
    if(!complete)return;
    if (!name || !mountPath) return;
    setCreating(true);
    try {
      await createStorageMapping({ name, kind, mountPath, scope, readOnly, config, enabled: true });
      toast.success(t('mappings.toasts.created'));
      setName('');
      setConfig({});
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('mappings.toasts.createFailed'));
    } finally {
      setCreating(false);
    }
  };

  const onToggle = async (m: ApiStorageMapping) => {
    setBusyId(m.id);
    try {
      await updateStorageMapping(m.id, { enabled: !m.enabled });
      await refresh();
    } catch {
      toast.error(t('mappings.toasts.updateFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const onDelete = async (id: string) => {
    const mapping = mappings.find((m) => m.id === id);
    if (!(await confirm({ title: tc('confirm.deleteNamed', { name: mapping?.name ?? '' }) }))) return;
    setBusyId(id);
    try {
      await deleteStorageMapping(id);
      toast.success(t('mappings.toasts.removed'));
      await refresh();
    } catch {
      toast.error(t('mappings.toasts.removeFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const fields = KINDS.find((k) => k.key === kind)?.fields ?? [];

  const required=fields.filter(f=>f.key!=='endpoint' && !(kind==='S3' && ['accessKeyId','secretAccessKey'].includes(f.key) && !config.accessKeyId && !config.secretAccessKey)).map(f=>f.key);
  const complete=!!name.trim() && required.every(key=>config[key]?.trim()) && mountPath.startsWith('/');
  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('mappings.title')}
        description={t('mappings.description')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('mappings.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label={t('mappings.stats.mappings')} value={mappings.length} icon={FolderTree} primary />
        <StatCard label={tc('labels.enabled')} value={mappings.filter((m) => m.enabled).length} icon={FolderTree} />
      </div>

      <ManagementPanels labels={[t('mappings.configuredTitle'), t('mappings.addTitle')]}>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('mappings.configuredTitle')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {mappings.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('mappings.empty')}</p>
          ) : (
            mappings.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <FolderTree className="size-4 text-gold-300" />
                <div className="min-w-0 flex-1 max-sm:basis-1/2">
                  <p className="truncate font-medium">{m.name}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">{m.mountPath}</p>
                </div>
                <Badge variant="gold">{t(`mappings.kinds.${m.kind}`)}</Badge>
                <Badge variant="outline">{t(`mappings.scopes.${m.scope}`)}</Badge>
                {m.readOnly && <Lock className="size-3.5 text-muted-foreground" />}
                <Badge variant={m.enabled ? 'success' : 'outline'}>{m.enabled ? tc('labels.enabled') : tc('labels.disabled')}</Badge>
                <Button variant="secondary" size="sm" disabled={busyId === m.id} onClick={() => void onToggle(m)}>
                  {m.enabled ? tc('actions.disable') : tc('actions.enable')}
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={busyId === m.id} onClick={() => void onDelete(m.id)} aria-label={tc('actions.delete')}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('mappings.addTitle')} · {kind}</h2>
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button
              key={k.key}
              aria-pressed={kind===k.key} onClick={() => {
                if(kind===k.key || (Object.values(config).some(Boolean) && !window.confirm(ux('confirmSwitch'))))return;
                setKind(k.key);
                setConfig({});
              }}
              className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                kind === k.key
                  ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                  : 'border-border-subtle text-muted-foreground hover:bg-secondary'
              }`}
            >
              {t(`mappings.kinds.${k.key}`)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>{tc('labels.name')}</Label>
            <Input aria-label={tc('labels.name')} placeholder="team-bucket" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label>{t('mappings.form.mountPath')}</Label>
            <Input aria-label={t('mappings.form.mountPath')} placeholder="/mnt/storage" value={mountPath} onChange={(e) => setMountPath(e.target.value)} />
          </div>
          <div>
            <Label>{t('mappings.form.scope')}</Label>
            <select aria-label={t('mappings.form.scope')}
              value={scope}
              onChange={(e) => setScope(e.target.value as (typeof SCOPES)[number])}
              className="native-select w-full"
            >
              {SCOPES.map((s) => (
                <option key={s} value={s}>
                  {t(`mappings.scopes.${s}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} className="size-4 accent-gold-500" />
              {t('mappings.form.readOnly')}
            </label>
          </div>
          {fields.map((f) => (
            <div key={f.key}>
              <Label>{t(`mappings.fields.${f.labelKey}`)}{required.includes(f.key)?' *':''}</Label>
              <Input aria-label={t(`mappings.fields.${f.labelKey}`)} aria-required={required.includes(f.key)}
                type={f.secret ? 'password' : 'text'}
                value={config[f.key] ?? ''}
                onChange={(e) => setConfig((c) => ({ ...c, [f.key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">* {ux('required')}</p>
        <p className="break-all text-sm">{kind} · <bdi dir="ltr">{mountPath}</bdi> · {scope} · {readOnly?ux('readOnly'):ux('rw')}</p>
        <Button size="sm" onClick={() => void onCreate()} disabled={!isLive || !complete || !mountPath || creating}>
          {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {t('mappings.addButton')}
        </Button>
      </Card>
      </ManagementPanels>
    </div>
  );
}
