'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import {useAuth} from '@/lib/api/auth-context';
import { useAudit, LoadNotice, type LoadState } from '@/components/audit-ui';
import { startRegistration } from '@simplewebauthn/browser';
import { Fingerprint, KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm';
import { Input, Label } from '@/components/ui/input';
import {
  type ApiPasskey,
  deletePasskey,
  getPasskeyRegistrationOptions,
  getPasskeys,
  verifyPasskeyRegistration,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function SecurityPage() {
  const ux = useAudit();
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const locale = useLocale();
  const {user}=useAuth();
  const [passkeys, setPasskeys] = useState<ApiPasskey[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [enrolling, setEnrolling] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      setPasskeys(await getPasskeys());
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('security.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onEnroll = async () => {
    setEnrolling(true);
    try {
      const options = await getPasskeyRegistrationOptions();
      const response = await startRegistration({ optionsJSON: options as never });
      await verifyPasskeyRegistration(response, deviceName || undefined);
      toast.success(t('security.toasts.registered'));
      setDeviceName('');
      await refresh();
    } catch (e) {
      // Browser throws if the user cancels or the authenticator is unavailable.
      toast.error(e instanceof Error ? e.message : t('security.toasts.registrationFailed'));
    } finally {
      setEnrolling(false);
    }
  };

  const onDelete = async (id: string) => {
    const passkey = passkeys.find((p) => p.id === id);
    if (!(await confirm({ description:[user?.email,ux('remaining')+' · '+Math.max(0,passkeys.length-1),ux('fallback')].join(' · '),title: tc('confirm.deleteNamed', { name: passkey?.deviceName ?? '' }) }))) return;
    setBusyId(id);
    try {
      await deletePasskey(id);
      toast.success(t('security.toasts.removed'));
      await refresh();
    } catch {
      toast.error(t('security.toasts.removeFailed'));
    } finally {
      setBusyId(null);
    }
  };

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('security.title')} titleAside={<span className="text-sm">{ux('useAccount')} · {user?.email}</span>}
        description={t('security.description')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('security.liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label={t('security.stats.passkeys')} value={passkeys.length} icon={Fingerprint} primary />
        <StatCard label={t('security.stats.method')} value={1} icon={KeyRound} format={() => 'WebAuthn'} />
      </div>

      <ManagementPanels labels={[t('security.yourPasskeys'), t('security.addPasskey')]}>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('security.yourPasskeys')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {passkeys.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('security.empty')}</p>
          ) : (
            passkeys.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <Fingerprint className="size-4 text-gold-300" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{p.deviceName}</p>
                  <p className="truncate text-xs text-muted-foreground">{t('security.added', { date: new Date(p.createdAt).toLocaleDateString(locale) })}</p>
                </div>
                <Button variant="ghost" size="icon-sm" disabled={busyId === p.id} onClick={() => void onDelete(p.id)}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('security.addPasskey')}</h2>
        <p className="text-sm text-muted-foreground">
          {t('security.addPasskeyHint')}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Label>{t('security.fields.deviceName')}</Label>
            <Input aria-label={t('security.fields.deviceName')} placeholder={t('security.placeholders.deviceName')} value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
          </div>
          <Button size="sm" onClick={() => void onEnroll()} disabled={!isLive || enrolling}>
            {enrolling ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            {t('security.registerPasskey')}
          </Button>
        </div>
      </Card>
      </ManagementPanels>
    </div>
  );
}
