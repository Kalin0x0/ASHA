'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import { useAudit, LoadNotice, type LoadState } from '@/components/audit-ui';
import { HardDrive, Loader2, MonitorPlay, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AgentInstallCard } from '@/components/composite/agent-install-card';
import { EmptyState } from '@/components/composite/empty-state';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import {
  type ApiServer,
  type ApiVMProvider,
  type ApiZone,
  connectServer,
  createServer,
  deleteServer,
  getServers,
  getVMProviders,
  getZones,
  updateServer,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';
import { desktopApp, useOpenDesktop } from '@/lib/desktop-app';
import { REMOTE_LAYOUTS, type RemoteLayout } from '@/lib/keyboard-layout';

const CONNECTION_TYPES = ['RDP', 'VNC', 'SSH'] as const;
/** '' in a form = leave it unset, i.e. fall back to the installation default. */
const LAYOUT_UNSET = '';
const SELECT = 'native-select w-full';

export default function ServersPage() {
  const ux = useAudit();
  const t = useTranslations('infrastructure.servers');
  const [servers, setServers] = useState<ApiServer[]>([]);
  const [zones, setZones] = useState<ApiZone[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<ApiServer | null>(null);
  const [editForm, setEditForm] = useState({
    address: '',
    maxSessions: 1,
    connectionType: 'RDP' as (typeof CONNECTION_TYPES)[number],
    username: '',
    password: '',
    security: '',
    keyboardLayout: LAYOUT_UNSET,
    vmProviderId: '',
    vmRef: '',
  });
  const [editBusy, setEditBusy] = useState(false);
  // Null until the list has loaded. Listing providers takes PROVIDER_MANAGE;
  // without it the VM link stays hidden and is never sent, so saving a server
  // can't unlink it behind the admin's back.
  const [vmProviders, setVmProviders] = useState<ApiVMProvider[] | null>(null);
  const [deleting, setDeleting] = useState<ApiServer | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [zoneId, setZoneId] = useState('');
  const [hostname, setHostname] = useState('');
  const [address, setAddress] = useState('');
  const [connectionType, setConnectionType] = useState<(typeof CONNECTION_TYPES)[number]>('RDP');
  const [maxSessions, setMaxSessions] = useState(1);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // Default to TLS: the desktops here have the NLA requirement off (domain GPO),
  // so TLS lets guacd draw the real Windows sign-in in the viewer. NLA stays
  // selectable for a host that still demands it (guacd then asks for credentials).
  const [security, setSecurity] = useState('tls');
  const [keyboardLayout, setKeyboardLayout] = useState<string>(LAYOUT_UNSET);
  const [vmProviderId, setVmProviderId] = useState('');
  const [vmRef, setVmRef] = useState('');
  const [creating, setCreating] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const openDesktop = useOpenDesktop();

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      const [s, z, p] = await Promise.all([getServers(), getZones(), getVMProviders().catch(() => null)]);
      setServers(s);
      setZones(z);
      setVmProviders(p);
      if (!zoneId && z.length > 0) setZoneId(z[0]!.id);
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onCreate = async () => {
    if (!zoneId || !hostname || !address) return;
    setCreating(true);
    try {
      await createServer({
        zoneId,
        hostname,
        address,
        connectionType,
        maxSessions,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(connectionType === 'RDP' ? { security: security as 'any' | 'nla' | 'tls' | 'rdp' } : {}),
        ...(connectionType === 'RDP' && keyboardLayout ? { keyboardLayout: keyboardLayout as RemoteLayout } : {}),
        ...(vmProviderId && vmRef.trim() ? { vmProviderId, vmRef: vmRef.trim() } : {}),
      });
      toast.success(t('toasts.added'));
      setHostname('');
      setAddress('');
      setUsername('');
      setPassword('');
      setVmRef('');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add server');
    } finally {
      setCreating(false);
    }
  };

  const onConnect = async (id: string) => {
    setConnectingId(id);
    try {
      const res = await connectServer(id);
      openDesktop(`/connect/${res.kasmId}`);
      if (desktopApp()) setConnectingId(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the session');
      setConnectingId(null);
    }
  };

  const openEdit = (s: ApiServer) => {
    // Credentials are write-only (sealed server-side) — blank fields = unchanged.
    setEditForm({
      address: s.address,
      maxSessions: s.maxSessions,
      connectionType: s.connectionType,
      username: '',
      password: '',
      security: '',
      keyboardLayout: s.keyboardLayout ?? LAYOUT_UNSET,
      vmProviderId: s.vmProviderId ?? '',
      vmRef: s.vmRef ?? '',
    });
    setEditing(s);
  };

  const onSaveEdit = async () => {
    if (!editing) return;
    setEditBusy(true);
    try {
      await updateServer(editing.id, {
        address: editForm.address.trim() || undefined,
        maxSessions: editForm.maxSessions,
        connectionType: editForm.connectionType,
        ...(editForm.username.trim() ? { username: editForm.username.trim() } : {}),
        ...(editForm.password ? { password: editForm.password } : {}),
        ...(editForm.security ? { security: editForm.security as 'nla' } : {}),
        // Sent on every save, null included: '' is the admin clearing it back to
        // the installation default, which only an explicit null can do.
        keyboardLayout: (editForm.keyboardLayout || null) as RemoteLayout | null,
        // Both or neither: a provider without a guest id (or the reverse) reads nothing.
        ...(vmProviders
          ? editForm.vmProviderId && editForm.vmRef.trim()
            ? { vmProviderId: editForm.vmProviderId, vmRef: editForm.vmRef.trim() }
            : { vmProviderId: null, vmRef: null }
          : {}),
      });
      toast.success(t('toasts.updated'));
      setEditing(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update server');
    } finally {
      setEditBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteServer(deleting.id);
      toast.success(t('toasts.removed'));
      setDeleting(null);
      await refresh();
    } catch {
      toast.error(t('toasts.removeFailed'));
    } finally {
      setDeleteBusy(false);
    }
  };

  const zoneName = (id: string) => zones.find((z) => z.id === id)?.name ?? id;

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('title')}
        description={t('description')}
      />

      <details id="install-agent" className="space-y-3"><summary className="cursor-pointer text-sm">{ux('installAgent')}</summary><AgentInstallCard /></details>

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t.rich('liveOnly', {
            code: (chunks) => (
              <code className="code-chip text-xs">{chunks}</code>
            ),
          })}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label={t('stats.servers')} value={servers.length} icon={HardDrive} primary />
        <StatCard label={t('stats.capacity')} value={servers.reduce((a, s) => a + s.maxSessions, 0)} icon={HardDrive} />
        <StatCard label={t('stats.inUse')} value={servers.reduce((a, s) => a + (s.currentSessions ?? 0), 0)} icon={HardDrive} />
      </div>

      <ManagementPanels labels={[t('registeredServers'), t('addServer')]} stacked>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 className="font-display text-lg font-medium">{t('registeredServers')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {servers.length === 0 ? (
            <EmptyState icon={HardDrive} title={t('empty.title')} description={t('empty.description')} />
          ) : (
            servers.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm transition-all duration-150 hover:bg-gold-500/[0.05] hover:shadow-[inset_2px_0_0_rgb(var(--brand-rgb)/0.55)]">
                <HardDrive className="size-4 text-gold-300" />
                <div className="min-w-0 flex-1 max-sm:basis-1/2">
                  <p className="truncate font-medium">{s.hostname}</p>
                  <p className="truncate text-xs text-muted-foreground">{s.address}</p>
                </div>
                <Badge variant="outline">{s.connectionType}</Badge>
                <Badge variant="outline">{s.zone?.name ?? zoneName(s.zoneId)}</Badge>
                <span className="hidden text-xs text-muted-foreground tnum sm:inline">
                  {s.currentSessions ?? 0} / {s.maxSessions}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  loading={connectingId === s.id}
                  disabled={!isLive || connectingId !== null}
                  onClick={() => void onConnect(s.id)}
                >
                  <MonitorPlay className="size-3.5" />
                  Connect
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={t('editServer')} disabled={!isLive} onClick={() => openEdit(s)}>
                  <Pencil className="size-4" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={t('deleteServer')} disabled={!isLive} onClick={() => setDeleting(s)}>
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('addServer')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label>{t('form.hostname')}</Label>
            <Input aria-label={t('form.hostname')} placeholder="win-rdp-01" value={hostname} onChange={(e) => setHostname(e.target.value)} />
          </div>
          <div>
            <Label>{t('form.address')}</Label>
            <Input aria-label={t('form.address')} placeholder="10.0.0.21" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div>
            <Label>{t('form.zone')}</Label>
            <select aria-label={t('form.zone')}
              value={zoneId}
              onChange={(e) => setZoneId(e.target.value)}
              className="native-select w-full"
            >
              {zones.length === 0 && <option value="">{t('form.noZones')}</option>}
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>{t('form.connectionType')}</Label>
            <select aria-label={t('form.connectionType')}
              value={connectionType}
              onChange={(e) => setConnectionType(e.target.value as (typeof CONNECTION_TYPES)[number])}
              className="native-select w-full"
            >
              {CONNECTION_TYPES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>{t('form.maxSessions')}</Label>
            <Input aria-label={t('form.maxSessions')} type="number" min={1} value={maxSessions} onChange={(e) => setMaxSessions(Number(e.target.value))} />
          </div>
          <div>
            <Label>{t('form.username')}</Label>
            <Input aria-label={t('form.username')} placeholder="admin" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
            {connectionType === 'RDP' && (
              <p className="mt-1.5 text-xs text-muted-foreground">{t('form.usernameDomainHelp')}</p>
            )}
          </div>
          <div>
            <Label>{t('form.password')}</Label>
            <Input aria-label={t('form.password')}
              type="password"
              placeholder="••••••••"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <details className="col-span-full space-y-3" hidden={connectionType !== 'RDP'}><summary className="cursor-pointer">RDP · {t('form.rdpSecurity')} / {t('form.keyboardLayout')}</summary>{connectionType === 'RDP' && (
            <div>
              <Label>{t('form.rdpSecurity')}</Label>
              <select aria-label={t('form.rdpSecurity')}
                value={security}
                onChange={(e) => setSecurity(e.target.value)}
                className="native-select w-full"
              >
                <option value="tls">{t('form.rdpSecurityOptions.tls')}</option>
                <option value="any">{t('form.rdpSecurityOptions.any')}</option>
                <option value="nla">{t('form.rdpSecurityOptions.nla')}</option>
                <option value="rdp">{t('form.rdpSecurityOptions.rdp')}</option>
              </select>
            </div>
          )}
          {connectionType === 'RDP' && (
            <div className="sm:col-span-2">
              <Label>{t('form.keyboardLayout')}</Label>
              <LayoutSelect value={keyboardLayout} onChange={setKeyboardLayout} />
              <p className="mt-1.5 text-xs text-muted-foreground">{t('form.keyboardLayoutHelp')}</p>
            </div>
          )}
          </details>
          {vmProviders && <details className="col-span-full"><summary className="cursor-pointer">VM · {ux('details')}</summary><VmLinkFields
              providers={vmProviders}
              providerId={vmProviderId}
              vmRef={vmRef}
              onProvider={setVmProviderId}
              onRef={setVmRef}
            />
          </details>}
        </div>
        <Button size="sm" onClick={() => void onCreate()} disabled={!isLive || !zoneId || !hostname || !address || creating}>
          {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {t('addServer')}
        </Button>
      </Card>
      </ManagementPanels>

      {/* Edit server */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="size-5 text-gold-300" /> {ux('edit')} {editing?.hostname}
            </DialogTitle>
            <DialogDescription>
              {ux('unchanged')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>{t('form.address')}</Label>
              <Input aria-label={t('form.address')}
                dir="ltr"
                value={editForm.address}
                onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
              />
            </div>
            <div>
              <Label>{t('form.connectionType')}</Label>
              <select aria-label={t('form.connectionType')}
                className={SELECT}
                value={editForm.connectionType}
                onChange={(e) => setEditForm((f) => ({ ...f, connectionType: e.target.value as (typeof CONNECTION_TYPES)[number] }))}
              >
                {CONNECTION_TYPES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>{t('form.maxSessions')}</Label>
              <Input aria-label={t('form.maxSessions')}
                type="number"
                min={1}
                value={editForm.maxSessions}
                onChange={(e) => setEditForm((f) => ({ ...f, maxSessions: Number(e.target.value) }))}
              />
            </div>
            <div>
              <Label>{t('form.usernameOptional')}</Label>
              <Input aria-label={t('form.usernameOptional')}
                autoComplete="off"
                placeholder={ux('unchanged')}
                value={editForm.username}
                onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
              />
              {editForm.connectionType === 'RDP' && (
                <p className="mt-1.5 text-xs text-muted-foreground">{t('form.usernameDomainHelp')}</p>
              )}
            </div>
            <div>
              <Label>{t('form.passwordOptional')}</Label>
              <Input aria-label={t('form.passwordOptional')}
                type="password"
                autoComplete="new-password"
                placeholder={ux('unchanged')}
                value={editForm.password}
                onChange={(e) => setEditForm((f) => ({ ...f, password: e.target.value }))}
              />
            </div>
            <details className="col-span-full space-y-3" hidden={editForm.connectionType !== 'RDP'}><summary className="cursor-pointer">RDP · {t('form.rdpSecurity')} / {t('form.keyboardLayout')}</summary>{editForm.connectionType === 'RDP' && (
              <div>
                <Label>{t('form.rdpSecurity')}</Label>
                <select aria-label={t('form.rdpSecurity')}
                  className={SELECT}
                  value={editForm.security}
                  onChange={(e) => setEditForm((f) => ({ ...f, security: e.target.value }))}
                >
                  <option value="">{t('form.keepCurrent')}</option>
                  <option value="nla">{t('form.rdpSecurityOptions.nla')}</option>
                  <option value="any">{t('form.rdpSecurityOptions.any')}</option>
                  <option value="tls">{t('form.rdpSecurityOptions.tls')}</option>
                  <option value="rdp">{t('form.rdpSecurityOptions.rdp')}</option>
                </select>
              </div>
            )}
            {editForm.connectionType === 'RDP' && (
              <div className="sm:col-span-2">
                <Label>{t('form.keyboardLayout')}</Label>
                <LayoutSelect
                  value={editForm.keyboardLayout}
                  onChange={(v) => setEditForm((f) => ({ ...f, keyboardLayout: v }))}
                />
                <p className="mt-1.5 text-xs text-muted-foreground">{t('form.keyboardLayoutHelp')}</p>
              </div>
            )}
            </details>
          {vmProviders && <details className="col-span-full"><summary className="cursor-pointer">VM · {ux('details')}</summary><VmLinkFields
                providers={vmProviders}
                providerId={editForm.vmProviderId}
                vmRef={editForm.vmRef}
                onProvider={(v) => setEditForm((f) => ({ ...f, vmProviderId: v }))}
                onRef={(v) => setEditForm((f) => ({ ...f, vmRef: v }))}
              />
            </details>}
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
              {ux('cancel')}
            </Button>
            <Button size="sm" onClick={() => void onSaveEdit()} disabled={editBusy}>
              {editBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}
              {ux('apply')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation — never delete without asking */}
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="size-5 text-destructive" /> {ux('remove')}
            </DialogTitle>
            <DialogDescription>
              {ux('confirmation')} · {deleting?.hostname} ({deleting?.address})
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>
              {ux('cancel')}
            </Button>
            <Button variant="destructive" size="sm" onClick={() => void confirmDelete()} disabled={deleteBusy}>
              {deleteBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
              {ux('remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Which keyboard THIS host is configured with. The browser sends the character
 * a key produced, so the person's own keyboard is already accounted for by the
 * time anything reaches the RDP bridge; what is left to say is which scancodes
 * reproduce that character on the machine at the other end.
 */
/**
 * Which VM this host is on, so its sessions can show the hypervisor's CPU and
 * memory. Without a provider yet, it points at where to add one.
 */
function VmLinkFields({
  providers,
  providerId,
  vmRef,
  onProvider,
  onRef,
}: {
  providers: ApiVMProvider[];
  providerId: string;
  vmRef: string;
  onProvider: (value: string) => void;
  onRef: (value: string) => void;
}) {
  const t = useTranslations('infrastructure.servers');
  if (providers.length === 0) {
    return (
      <p className="text-xs text-muted-foreground sm:col-span-2">
        {t.rich('form.vmNoProvider', {
          link: (chunks) => (
            <Link href="/infrastructure/vm-providers" className="text-gold-300 underline-offset-2 hover:underline">
              {chunks}
            </Link>
          ),
        })}
      </p>
    );
  }
  return (
    <>
      <div>
        <Label htmlFor="vm-provider">{t('form.vmProvider')}</Label>
        <select id="vm-provider" className={SELECT} value={providerId} onChange={(e) => onProvider(e.target.value)}>
          <option value="">{t('form.vmProviderNone')}</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id} disabled={!p.enabled}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="vm-ref">{t('form.vmRef')}</Label>
        <Input
          id="vm-ref"
          inputMode="text"
          dir="ltr"
          placeholder="102"
          maxLength={64}
          value={vmRef}
          disabled={!providerId}
          onChange={(e) => onRef(e.target.value)}
        />
      </div>
      <p className="-mt-1 text-xs text-muted-foreground sm:col-span-2">{t('form.vmHelp')}</p>
    </>
  );
}

function LayoutSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useTranslations('infrastructure.servers');
  const tc = useTranslations('common');
  return (
    <select aria-label={t('form.keyboardLayout')} className={SELECT} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value={LAYOUT_UNSET}>{t('form.keyboardLayoutUnset')}</option>
      {REMOTE_LAYOUTS.map((layout) => (
        <option key={layout} value={layout}>
          {tc(`keyboardLayouts.${layout}`)}
        </option>
      ))}
    </select>
  );
}
