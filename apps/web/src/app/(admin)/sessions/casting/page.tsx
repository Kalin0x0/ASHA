'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import { useAudit, useCopy, LoadNotice, type LoadState } from '@/components/audit-ui';
import { Cast, Copy, Loader2, Plus, Trash2 } from 'lucide-react';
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
  type ApiCasting,
  type ApiWorkspace,
  createCasting,
  deleteCasting,
  getCasting,
  getWorkspaces,
  updateCasting,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function CastingPage() {
  const ux = useAudit();
  const copy = useCopy();
  const t = useTranslations('sessions');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [casts, setCasts] = useState<ApiCasting[]>([]);
  const [workspaces, setWorkspaces] = useState<ApiWorkspace[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState('');
  const [allowAnonymous, setAllowAnonymous] = useState(false);
  const [maxConcurrent, setMaxConcurrent] = useState<number | ''>('');
  const [creating, setCreating] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      const [c, ws] = await Promise.all([getCasting(), getWorkspaces()]);
      setCasts(c);
      setWorkspaces(ws);
      if (!workspaceId && ws.length > 0) setWorkspaceId(ws[0]!.id);
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('casting.toastLoadFailed'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onCreate = async () => {
    if (!workspaceId) return;
    setCreating(true);
    try {
      await createCasting({
        workspaceId,
        allowAnonymous,
        requireAuth: !allowAnonymous,
        maxConcurrent: maxConcurrent === '' ? undefined : Number(maxConcurrent),
        enabled: true,
      });
      toast.success(t('casting.toastCreated'));
      setMaxConcurrent('');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('casting.toastCreateFailed'));
    } finally {
      setCreating(false);
    }
  };

  const onToggle = async (c: ApiCasting) => {
    setBusyId(c.id);
    try {
      await updateCasting(c.id, { enabled: !c.enabled });
      await refresh();
    } catch {
      toast.error(t('casting.toastUpdateFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const onDelete = async (id: string) => {
    const cast = casts.find((c) => c.id === id);
    if (!(await confirm({ title: tc('confirm.deleteNamed', { name: cast ? wsName(cast) : '' }) }))) return;
    setBusyId(id);
    try {
      await deleteCasting(id);
      toast.success(t('casting.toastRemoved'));
      await refresh();
    } catch {
      toast.error(t('casting.toastRemoveFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const wsName = (c: ApiCasting) => c.workspace?.friendlyName || c.workspace?.name || c.workspaceId;
  const castUrl = (c: ApiCasting) => `${window.location.origin}/cast/${c.key}`;

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('casting.title')}
        description={ux('castHint')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('casting.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}


      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label={t('casting.stats.castLinks')} value={casts.length} icon={Cast} primary />
        <StatCard label={ux('publicViews')} value={casts.filter((c) => c.enabled && c.allowAnonymous && !c.requireAuth && !c.groupId).length} icon={Cast} />
      </div>

      <ManagementPanels labels={[t('casting.linksTitle'), t('casting.createTitle')]} stacked>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('casting.linksTitle')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {casts.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('casting.empty')}</p>
          ) : (
            casts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Cast className="size-4 text-gold-300" />
                <div className="min-w-0 flex-1 max-sm:basis-1/2">
                  <p className="truncate font-medium">{wsName(c)}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">/cast/{c.key}</p>
                </div>
                {c.allowAnonymous && !c.requireAuth && !c.groupId ? <Badge variant="warning">{ux('preview')}</Badge> : <Badge variant="outline">{t('casting.authRequired')}</Badge>}
                {c.maxConcurrent != null && <Badge variant="outline">{t('casting.maxBadge', { count: c.maxConcurrent })}</Badge>}
                <Badge variant={c.enabled ? 'success' : 'outline'}>{c.enabled ? t('casting.live') : tc('labels.off')}</Badge>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t('casting.copyLink')}
                  aria-label={t('casting.copyLink')+' · '+wsName(c)}
                  onClick={() => void copy(castUrl(c),true)}
                >
                  <Copy className="size-4" />
                </Button>
                <Button variant="secondary" size="sm" disabled={busyId === c.id} onClick={() => void onToggle(c)}>
                  {c.enabled ? tc('actions.disable') : tc('actions.enable')}
                </Button>
                <Button variant="ghost" size="icon-sm" disabled={busyId === c.id} onClick={() => void onDelete(c.id)} aria-label={tc('actions.delete')}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('casting.createTitle')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <Label>{t('casting.workspace')}</Label>
            <select aria-label={t('casting.workspace')}
              value={workspaceId}
              onChange={(e) => setWorkspaceId(e.target.value)}
              className="native-select w-full"
            >
              {workspaces.length === 0 && <option value="">{t('casting.noWorkspaces')}</option>}
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.friendlyName || w.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>{t('casting.maxConcurrent')}</Label>
            <Input aria-label={t('casting.maxConcurrent')}
              type="number"
              min={1}
              placeholder={t('casting.unlimitedPlaceholder')}
              value={maxConcurrent}
              onChange={(e) => setMaxConcurrent(e.target.value === '' ? '' : Number(e.target.value))}
            />
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowAnonymous} onChange={(e) => setAllowAnonymous(e.target.checked)} className="size-4 accent-gold-500" />
              {ux('publicPreview')}
            </label>
          </div>
        </div>
        <Button size="sm" onClick={() => void onCreate()} disabled={!isLive || !workspaceId || creating}>
          {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {t('casting.createButton')}
        </Button>
      </Card>
      </ManagementPanels>
    </div>
  );
}
