'use client';

import { Link2, Loader2, RefreshCw, ShieldCheck, Unlink, UserRoundCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Skeleton } from '@/components/ui/skeleton';
import {
  type ApiDirectoryMember,
  type ApiDirectoryMembers,
  getDirectoryMembers,
  linkDirectoryAccount,
  syncDirectory,
  unlinkDirectoryAccount,
} from '@/lib/api/endpoints';

const STATE_VARIANT = { linked: 'success', existing: 'warning', new: 'info', disabled: 'outline' } as const;

/**
 * Who is in the directory group and which account each person has. New people
 * get an account by themselves; an account that was here before is tied to its
 * person here, so that it stays the one they use.
 */
export function DirectoryPanel({ providerId, onEdit }: { providerId: string; onEdit: () => void }) {
  const t = useTranslations('access.authentication.directory');
  const tc = useTranslations('common');
  const confirm = useConfirm();
  const [data, setData] = useState<ApiDirectoryMembers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await getDirectoryMembers(providerId));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [providerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key);
    try {
      toast.success(await action());
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('actionFailed'));
    } finally {
      setBusy(null);
    }
  };

  const onSync = () =>
    run('sync', async () => {
      const res = await syncDirectory(providerId);
      if (res.errors.length) throw new Error(res.errors.map((e) => e.error).join(' · '));
      return t('synced', { count: res.created });
    });

  const onLink = (member: ApiDirectoryMember, userId: string) =>
    run(member.username, async () => {
      await linkDirectoryAccount(providerId, { userId, memberId: member.id! });
      return t('linkedToast', { name: member.username });
    });

  const onUnlink = async (member: ApiDirectoryMember) => {
    const account = member.account!;
    const sure = await confirm({
      title: t('unlinkTitle', { account: account.username }),
      description: t('unlinkDescription', { name: member.username }),
      confirmLabel: t('unlink'),
    });
    if (!sure) return;
    await run(member.username, async () => {
      await unlinkDirectoryAccount(providerId, account.id);
      return t('unlinkedToast');
    });
  };

  return (
    <section className="space-y-3" aria-busy={loading}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <UserRoundCheck className="size-4 text-gold-300" /> {t('title')}
        </h3>
        {data?.group && !error && (
          <span className="text-xs text-muted-foreground tabular-nums">{t('count', { count: data.members.length })}</span>
        )}
        <div className="flex-1" />
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => void load()}>
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} /> {tc('actions.refresh')}
        </Button>
        {data?.group && data.enabled && !error && (
          <Button size="sm" disabled={busy !== null} onClick={() => void onSync()}>
            {busy === 'sync' && <Loader2 className="size-3.5 animate-spin" />} {t('syncNow')}
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="break-words rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : !data ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : !data.group ? (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{t('noGroup')}</p>
          <Button variant="secondary" size="sm" onClick={onEdit}>
            {t('setGroup')}
          </Button>
        </div>
      ) : (
        <>
          <p className="max-w-prose text-xs text-muted-foreground">{data.enabled ? t('hintOn') : t('hintOff')}</p>
          {data.members.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('empty')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle/60 rounded-md border border-border-subtle/60">
              {data.members.map((m) => {
                const { account } = m;
                // An account the sync just made and nobody used may still give
                // way to the one the person had before.
                const canLink = !!m.id && (m.state === 'new' || m.state === 'existing' || (m.state === 'linked' && !!account?.unused));
                const suggested = m.state === 'existing' && data.accounts.some((a) => a.id === account?.id) ? account!.id : '';
                const chosen = choice[m.username] ?? suggested;
                const selectId = `link-${providerId}-${m.username}`;
                return (
                  <li key={m.id ?? m.username} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate font-medium">{m.displayName ?? m.username}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        <bdi>{m.username}</bdi> · <bdi>{m.email}</bdi>
                      </p>
                    </div>
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant={STATE_VARIANT[m.state]}>{t(`state.${m.state}`)}</Badge>
                      {m.state === 'linked' && account && (
                        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                          <bdi className="truncate">{account.username}</bdi>
                          {account.isSystemAdmin && <ShieldCheck className="size-3.5 shrink-0 text-gold-300" aria-label={t('systemAdmin')} />}
                        </span>
                      )}
                    </div>
                    {canLink && data.accounts.length > 0 && (
                      <div className="flex min-w-0 items-center gap-2 max-sm:w-full">
                        <label htmlFor={selectId} className="sr-only">
                          {t('chooseFor', { name: m.username })}
                        </label>
                        <select
                          id={selectId}
                          value={chosen}
                          disabled={busy !== null}
                          onChange={(e) => setChoice((c) => ({ ...c, [m.username]: e.target.value }))}
                          className="native-select w-full min-w-0 sm:w-56"
                        >
                          <option value="">{t('choose')}</option>
                          {data.accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.username === a.email ? a.username : `${a.username} (${a.email})`}
                            </option>
                          ))}
                        </select>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="shrink-0 whitespace-nowrap"
                          disabled={!chosen || busy !== null}
                          onClick={() => void onLink(m, chosen)}
                        >
                          {busy === m.username ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" />}
                          {t('link')}
                        </Button>
                      </div>
                    )}
                    {m.state === 'linked' && account?.hasPassword && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy !== null}
                        title={t('unlink')}
                        aria-label={t('unlinkTitle', { account: account.username })}
                        onClick={() => void onUnlink(m)}
                      >
                        <Unlink className="size-4" />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
