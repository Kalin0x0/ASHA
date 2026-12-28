'use client';

import { ManagementPanels } from '@/components/composite/management-panels';
import { useAudit, useCopy, LoadNotice, type LoadState } from '@/components/audit-ui';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Network,
  Plus,
  ShieldCheck,
  TestTube2,
  Trash2,
  UserCog,
  Users2,
} from 'lucide-react';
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
  type ApiAuthProvider,
  type ApiGroup,
  type ApiSsoMapping,
  type AuthProviderType,
  createAuthProvider,
  createSsoMapping,
  deleteAuthProvider,
  deleteSsoMapping,
  getAuthProviders,
  getGroups,
  getSsoMappings,
  issueScimToken,
  testLdapProvider,
  updateAuthProvider,
} from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

type ProviderConfigField = { key: string; placeholder?: string; secret?: boolean; multiline?: boolean };

// Provider-specific config templates so admins know what to fill in.
// Field labels resolve via i18n at `access.authentication.configFields.<type>.<key>`.
const CONFIG_FIELDS: Record<Exclude<AuthProviderType, 'LOCAL'>, ProviderConfigField[]> = {
  OIDC: [
    { key: 'issuer', placeholder: 'https://accounts.google.com' },
    { key: 'clientId' },
    { key: 'clientSecret', secret: true },
    { key: 'redirectUri', placeholder: 'https://asha.local/api/v1/auth/oidc/<id>/callback' },
  ],
  SAML: [
    { key: 'entryPoint', placeholder: 'https://idp.example.com/sso' },
    { key: 'issuer', placeholder: 'asha' },
    { key: 'cert', secret: true },
  ],
  LDAP: [
    { key: 'url', placeholder: 'ldaps://dc01.example.com:636' },
    { key: 'bindDN', placeholder: 'CN=svc-asha,CN=Users,DC=example,DC=com' },
    { key: 'bindPassword', secret: true },
    { key: 'baseDN', placeholder: 'DC=example,DC=com' },
    { key: 'userFilter', placeholder: '(sAMAccountName={username})' },
    { key: 'caCert', placeholder: '-----BEGIN CERTIFICATE-----', multiline: true },
  ],
};

export default function AuthenticationPage() {
  const ux = useAudit();
  const copy = useCopy();
  const t = useTranslations('access');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [providers, setProviders] = useState<ApiAuthProvider[]>([]);
  const [groups, setGroups] = useState<ApiGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mappingsFor, setMappingsFor] = useState<string | null>(null);

  // New-provider form state
  const [newType, setNewType] = useState<Exclude<AuthProviderType, 'LOCAL'>>('OIDC');
  const [newName, setNewName] = useState('');
  const [newConfig, setNewConfig] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  // SCIM token reveal
  const [scimToken, setScimToken] = useState<string | null>(null);
  const [scimBusy, setScimBusy] = useState(false);

  const [loadState,setLoadState]=useState<LoadState>(isLive?'pending':'ready');
  const refresh = useCallback(async () => {
    if (!isLive) return;
    setLoading(true);
    try {
      const [ps, gs] = await Promise.all([getAuthProviders(), getGroups()]);
      setProviders(ps);
      setGroups(gs);
      setLoadState('ready');
    } catch {
      setLoadState(previous=>previous==='ready'||previous==='stale'?'stale':'failed');
      toast.error(t('authentication.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onCreate = async () => {
    if (!newName) return;
    setCreating(true);
    try {
      await createAuthProvider({ type: newType, name: newName, enabled: false, config: newConfig });
      toast.success(t('authentication.toasts.providerAdded', { type: t(`authentication.providerType.${newType}`) }), {
        description: t('authentication.toasts.providerAddedDescription'),
      });
      setNewName('');
      setNewConfig({});
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('authentication.toasts.createFailed'));
    } finally {
      setCreating(false);
    }
  };

  const onToggle = async (p: ApiAuthProvider) => {
    setBusyId(p.id);
    try {
      await updateAuthProvider(p.id, { enabled: !p.enabled });
      await refresh();
    } catch {
      toast.error(t('authentication.toasts.updateFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const onDelete = async (id: string) => {
    const provider = providers.find((p) => p.id === id);
    if (!(await confirm({ title: tc('confirm.deleteNamed', { name: provider?.name ?? '' }) }))) return;
    setBusyId(id);
    try {
      await deleteAuthProvider(id);
      toast.success(t('authentication.toasts.providerRemoved'));
      await refresh();
    } catch {
      toast.error(t('authentication.toasts.removeFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const onTestLdap = async (id: string) => {
    setBusyId(id);
    try {
      // A failed bind comes back as an error, so reaching here means it worked.
      const res = await testLdapProvider(id);
      toast.success(t('authentication.toasts.ldapTestSucceeded'), { description: res.url });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('authentication.toasts.ldapTestFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const onIssueScim = async () => {
    setScimBusy(true);
    try {
      const { token } = await issueScimToken();
      setScimToken(token);
      toast.success(t('authentication.toasts.scimTokenIssued'), {
        description: t('authentication.toasts.scimTokenIssuedDescription'),
      });
    } catch {
      toast.error(t('authentication.toasts.scimTokenFailed'));
    } finally {
      setScimBusy(false);
    }
  };

  const enabledCount = providers.filter((p) => p.enabled).length;

  if(loadState==='pending'||loadState==='failed')return <LoadNotice state={loadState} retry={()=>void refresh()}/>;
  return (
    <div className="space-y-6">
      {loadState==='stale' && <LoadNotice state={loadState} retry={()=>void refresh()}/>}
      <PageHeader
        title={t('authentication.title')}
        description={t('authentication.description')}
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t('authentication.liveOnlyNotice')}{' '}
          <code className="code-chip text-xs">NEXT_PUBLIC_API_MODE=live</code>.
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label={t('authentication.stats.providers')} value={providers.length} icon={KeyRound} primary />
        <StatCard label={tc('labels.enabled')} value={enabledCount} icon={ShieldCheck} />
        <StatCard label={t('authentication.stats.scim')} value={0} icon={UserCog} format={() => ux('unchecked')} />
      </div>

      <nav className="flex flex-wrap gap-4 text-sm underline">
        <a href="#providers">{t('authentication.identityProviders.title')}</a>
        <a href="#provisioning">{t('authentication.scim.title')}</a>
      </nav>
      <ManagementPanels labels={[t('authentication.identityProviders.title'), t('authentication.addProvider.title')]} stacked>
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle p-4">
          <h2 id="providers" className="scroll-mt-24 font-display text-lg font-medium">{t('authentication.identityProviders.title')}</h2>
          {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <div className="divide-y divide-border-subtle/60">
          {providers.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{t('authentication.identityProviders.empty')}</p>
          ) : (
            providers.map((p) => (
              <div key={p.id}>
                <div className="flex items-center gap-3 px-5 py-3 text-sm">
                  <Network className="size-4 text-gold-300" />
                  <div className="min-w-0 flex-1 max-sm:basis-1/2">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {String((p.config as Record<string, unknown>).issuer ?? (p.config as Record<string, unknown>).url ?? (p.config as Record<string, unknown>).entryPoint ?? '—')}
                    </p>
                  </div>
                  <Badge variant={p.type === 'OIDC' ? 'gold' : 'outline'}>{t(`authentication.providerType.${p.type}`)}</Badge>
                  <Badge variant={p.enabled ? 'success' : 'outline'}>{p.enabled ? tc('labels.enabled') : tc('labels.disabled')}</Badge>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title={t('authentication.mappings.title')}
                    onClick={() => setMappingsFor(mappingsFor === p.id ? null : p.id)}
                  >
                    <Users2 className={`size-4 ${mappingsFor === p.id ? 'text-gold-300' : ''}`} />
                  </Button>
                  {p.type === 'LDAP' && (
                    <Button variant="ghost" size="icon-sm" disabled={busyId === p.id} onClick={() => void onTestLdap(p.id)} title={t('authentication.identityProviders.testLdap')}>
                      {busyId === p.id ? <Loader2 className="size-4 animate-spin" /> : <TestTube2 className="size-4" />}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" disabled={busyId === p.id} onClick={() => void onToggle(p)}>
                    {p.enabled ? tc('actions.disable') : tc('actions.enable')}
                  </Button>
                  <Button variant="ghost" size="icon-sm" disabled={busyId === p.id} onClick={() => void onDelete(p.id)} aria-label={tc('actions.delete')}>
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
                {mappingsFor === p.id && (
                  <div className="border-t border-border-subtle/60 bg-anthracite-950/30 px-5 py-4">
                    <MappingPanel providerId={p.id} groups={groups} />
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Add provider */}
      <Card elevation={1} className="space-y-4 p-5">
        <h2 className="font-display text-lg font-medium">{t('authentication.addProvider.title')}</h2>
        <div className="flex flex-wrap gap-2">
          {(['OIDC', 'SAML', 'LDAP'] as const).map((pt) => (
            <button
              key={pt}
              onClick={() => {
                setNewType(pt);
                setNewConfig({});
              }}
              className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                newType === pt
                  ? 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                  : 'border-border-subtle text-muted-foreground hover:bg-secondary'
              }`}
            >
              {t(`authentication.providerType.${pt}`)}
            </button>
          ))}
        </div>

        <div>
          <Label>{t('authentication.addProvider.displayName')}</Label>
          <Input aria-label={t('authentication.addProvider.displayName')}
            placeholder={t('authentication.addProvider.displayNamePlaceholder', { type: t(`authentication.providerType.${newType}`) })}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CONFIG_FIELDS[newType].map((f) => (
            <div key={f.key} className={f.multiline ? 'sm:col-span-2' : undefined}>
              <Label htmlFor={`provider-${f.key}`}>{t(`authentication.configFields.${newType}.${f.key}`)}</Label>
              {f.multiline ? (
                <textarea
                  id={`provider-${f.key}`}
                  rows={5}
                  spellCheck={false}
                  placeholder={f.placeholder}
                  value={newConfig[f.key] ?? ''}
                  onChange={(e) => setNewConfig((c) => ({ ...c, [f.key]: e.target.value }))}
                  className="w-full rounded-md border border-input bg-[var(--surface-1)] p-3 font-mono text-xs placeholder:text-muted-foreground/70 focus-visible:border-gold-500/50 focus-visible:shadow-[var(--gold-glow)] focus-visible:outline-none"
                />
              ) : (
                <Input
                  id={`provider-${f.key}`}
                  type={f.secret ? 'password' : 'text'}
                  autoComplete={f.secret ? 'new-password' : 'off'}
                  placeholder={f.placeholder}
                  value={newConfig[f.key] ?? ''}
                  onChange={(e) => setNewConfig((c) => ({ ...c, [f.key]: e.target.value }))}
                />
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => void onCreate()} disabled={!isLive || !newName || creating}>
            {creating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            {t('authentication.addProvider.title')}
          </Button>
          <Badge variant="info">{t('authentication.addProvider.createdDisabledNote')}</Badge>
        </div>
      </Card>
      </ManagementPanels>

      {/* SCIM provisioning */}
      <Card elevation={1} className="space-y-4 p-5">
        <div className="flex items-center gap-2">
          <UserCog className="size-5 text-gold-300" />
          <h2 id="provisioning" className="scroll-mt-24 font-display text-lg font-medium">{t('authentication.scim.title')}</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          RFC 7644 · {t('authentication.scim.description')}{' '}
          <code className="code-chip text-xs">/scim/v2/&lt;orgId&gt;/Users</code>.
        </p>
        {scimToken ? (
          <div className="flex items-center gap-2 rounded-lg border border-gold-500/30 bg-gold-500/5 p-3">
            <input readOnly dir="ltr" aria-label={ux('copy')} value={scimToken} className="min-w-0 flex-1 bg-transparent font-mono text-xs" onFocus={e=>e.currentTarget.select()}/>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void copy(scimToken)}
            >
              <Copy className="size-3.5" /> {tc('actions.copy')}
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={ux('again')} onClick={() => { if(window.confirm(ux('again'))) setScimToken(null); }}>
              <Check className="size-4" />
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => void onIssueScim()} disabled={!isLive || scimBusy}>
            {scimBusy ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
            {t('authentication.scim.issueToken')}
          </Button>
        )}
      </Card>
    </div>
  );
}

/**
 * Per-provider SSO group-mapping editor: maps an IdP assertion attribute/value
 * (e.g. groups = "admins") onto a Asha group. Memberships in mapped groups
 * are reconciled on every federated login.
 */
function MappingPanel({ providerId, groups }: { providerId: string; groups: ApiGroup[] }) {
  const t = useTranslations('access');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [mappings, setMappings] = useState<ApiSsoMapping[]>([]);
  const [loading, setLoading] = useState(false);
  const [groupId, setGroupId] = useState('');
  const [attribute, setAttribute] = useState('groups');
  const [value, setValue] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMappings(await getSsoMappings(providerId));
    } catch {
      toast.error(t('authentication.toasts.mappingsLoadFailed'));
    } finally {
      setLoading(false);
    }
  }, [providerId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? id;

  const onAdd = async () => {
    if (!groupId || !attribute || !value) return;
    setAdding(true);
    try {
      await createSsoMapping({ authConfigId: providerId, groupId, attribute, value });
      setValue('');
      toast.success(t('authentication.toasts.mappingAdded'));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('authentication.toasts.mappingAddFailed'));
    } finally {
      setAdding(false);
    }
  };

  const onRemove = async (id: string) => {
    const mapping = mappings.find((m) => m.id === id);
    if (
      !(await confirm({
        title: tc('confirm.deleteNamed', { name: mapping ? groupName(mapping.groupId) : '' }),
      }))
    )
      return;
    try {
      await deleteSsoMapping(id);
      await load();
    } catch {
      toast.error(t('authentication.toasts.mappingRemoveFailed'));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Users2 className="size-4 text-gold-300" /> {t('authentication.mappings.title')}
        {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      </div>

      {mappings.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('authentication.mappings.empty')}</p>
      ) : (
        <div className="space-y-1.5">
          {mappings.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border-subtle/60 px-3 py-2 text-xs">
              <code className="code-chip">{m.attribute}</code>
              <span className="text-muted-foreground">=</span>
              <code className="code-chip">{m.value}</code>
              <span className="text-muted-foreground">→</span>
              <Badge variant="gold">{groupName(m.groupId)}</Badge>
              <div className="flex-1" />
              <Button variant="ghost" size="icon-sm" onClick={() => void onRemove(m.id)}>
                <Trash2 className="size-3.5 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[8rem]">
          <Label className="text-xs">{t('authentication.mappings.attribute')}</Label>
          <Input aria-label={t('authentication.mappings.attribute')} value={attribute} onChange={(e) => setAttribute(e.target.value)} placeholder="groups" />
        </div>
        <div className="min-w-[8rem]">
          <Label className="text-xs">{t('authentication.mappings.value')}</Label>
          <Input aria-label={t('authentication.mappings.value')} value={value} onChange={(e) => setValue(e.target.value)} placeholder="admins" />
        </div>
        <div className="min-w-[10rem]">
          <Label className="text-xs">{t('authentication.mappings.ashaGroup')}</Label>
          <select aria-label={t('authentication.mappings.ashaGroup')}
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className="native-select w-full"
          >
            <option value="">{t('authentication.mappings.selectGroup')}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
        <Button size="sm" onClick={() => void onAdd()} disabled={!groupId || !value || adding}>
          {adding ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {tc('actions.add')}
        </Button>
      </div>
    </div>
  );
}
