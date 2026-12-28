'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/api/auth-context';
import { getUsers } from '@/lib/api/endpoints';
import { useRef } from 'react';
import { useAudit, Notice } from '@/components/audit-ui';
import { Loader2, RefreshCw, ScrollText, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/composite/empty-state';
import { PageHeader } from '@/components/composite/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { type ApiAuditEntry, getAuditLog } from '@/lib/api/endpoints';
import { isLive } from '@/lib/api/mode';

export default function AuditLogPage() {
  const ux = useAudit();
  const t = useTranslations('observability');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const { user } = useAuth();
  const { data: people = [] } = useQuery({
    queryKey: ['users'],
    queryFn: getUsers,
    enabled: isLive && !!(user?.isSystemAdmin || user?.permissions?.includes('USER_VIEW')),
  });
  const names = new Map(people.map((person) => [person.id, person.displayName || person.username]));
  const [entries, setEntries] = useState<ApiAuditEntry[]>([]);
  const [loading, setLoading] = useState(isLive);
  const [filter, setFilter] = useState('');

  const requests = useRef({ version: 0 });
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    if (!isLive) return;
    const id = ++requests.current.version;
    setLoading(true);
    setFailed(false);
    try {
      const response = await getAuditLog(200, filter.trim() || undefined);
      if (requests.current.version === id) setEntries(response);
    } catch {
      if (requests.current.version === id) {
        setFailed(true);
        toast.error(t('auditLog.loadError'));
      }
    } finally {
      if (requests.current.version === id) setLoading(false);
    }
  }, [filter, t]);
  useEffect(() => {
    const pending = requests.current;
    const timer = setTimeout(() => void refresh(), 250);
    return () => {
      clearTimeout(timer);
      pending.version++;
    };
  }, [refresh]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('auditLog.title')}
        description={t('auditLog.description')}
        actions={
          <Button variant="secondary" size="sm" onClick={() => void refresh()} disabled={!isLive || loading}>
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {tCommon('actions.refresh')}
          </Button>
        }
      />

      {!isLive && (
        <Card elevation={1} className="p-4 text-sm text-muted-foreground">
          {t('auditLog.liveOnlyNotice')} <code className="code-chip text-xs">NEXT_PUBLIC_API_MODE=live</code>.
        </Card>
      )}

      {failed && <Notice retry={() => void refresh()}>{ux('failed')}</Notice>}
      {!loading && !failed && entries.length > 0 && (
        <p className="text-sm">
          {new Date(entries[entries.length - 1]!.createdAt).toLocaleString(locale)} –{' '}
          {new Date(entries[0]!.createdAt).toLocaleString(locale)} · {entries.length}
        </p>
      )}
      <Card elevation={1} className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border-subtle p-4">
          <Search className="size-4 text-muted-foreground" />
          <Input
            type="search" placeholder={t('auditLog.filterPlaceholder')}
            value={filter}
            aria-label={t('auditLog.filterPlaceholder')}
            onChange={(e) => {
              if (isLive) setLoading(true);
              setFilter(e.target.value);
            }}
            className="max-w-md"
          />
        </div>
        <div className="divide-y divide-border-subtle/60">
          {loading ? (
            <Notice>{ux('loading')}</Notice>
          ) : failed ? null : entries.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={isLive ? t('auditLog.noEntriesTitle') : t('auditLog.backendNotConnectedTitle')}
              description={
                isLive ? t('auditLog.noEntriesDescription') : t('auditLog.backendNotConnectedDescription')
              }
            />
          ) : (
            entries.map((e) => (
              <div
                key={e.id}
                className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm transition-all duration-150 hover:bg-gold-500/[0.05] hover:shadow-[inset_2px_0_0_rgb(var(--brand-rgb)/0.55)]"
              >
                <ScrollText className="size-4 shrink-0 text-gold-300" />
                <Badge variant="outline" className="font-mono text-[11px]">
                  {e.action}
                </Badge>
                <div className="min-w-[45%] flex-1 break-all">
                  <p className="break-all font-medium">
                    {ux('actor')} ·{' '}
                    <bdi>
                      {(e.actorUserId && names.get(e.actorUserId)) ||
                        e.actorUserId ||
                        e.actorApiKeyId ||
                        ux('unknown')}
                    </bdi>
                  </p>
                  {(e.targetId || e.targetType) && (
                    <details className="mt-1 px-2 py-1 text-xs text-muted-foreground">
                      <summary className="cursor-pointer">{e.targetType || ux('details')}</summary>
                      <code dir="ltr">{e.targetId || '—'}</code>
                    </details>
                  )}
                </div>
                {e.ip && (
                  <span className="break-all font-mono text-xs text-muted-foreground">{e.ip}</span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground tnum">
                  {new Date(e.createdAt).toLocaleString(locale)}
                </span>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
