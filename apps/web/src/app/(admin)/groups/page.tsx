'use client';

import Link from 'next/link';
import { useAudit, useQueryNotice } from '@/components/audit-ui';
import { Users as UsersIcon, UsersRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/composite/empty-state';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useUsers } from '@/lib/hooks';

export default function GroupsPage() {
  const queryNotice = useQueryNotice(['users']);
  const ux = useAudit();
  const t = useTranslations('access');
  const users = useUsers();
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const map = new Map<string, number>();
    for (const u of users) for (const g of u.groups) map.set(g, (map.get(g) ?? 0) + 1);
    return [...map.entries()]
      .map(([name, members]) => ({ name, members }))
      .sort((a, b) => b.members - a.members);
  }, [users]);

  const filtered = groups.filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()));
  const assignments = users.reduce((s, u) => s + u.groups.length, 0);

  if (queryNotice) return queryNotice;
  return (
    <div className="space-y-6">
      <PageHeader title={ux('memberGroups')} description={t('groups.description')} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard
          label={t('groups.stats.groups')}
          value={groups.length}
          icon={UsersRound}
          primary
        />
        <StatCard label={t('groups.stats.memberships')} value={assignments} icon={UsersIcon} />
      </div>

      {groups.length > 0 && (
        <div className="filter-control">
          <input
            type="search"
            className="rounded border border-border p-2 text-sm"
            aria-label={ux('memberGroups')}
            placeholder={ux('search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span role="status">{ux('results', { shown: filtered.length, all: groups.length })}</span>
          {!filtered.length && (
            <button className="underline" onClick={() => setQuery('')}>
              {ux('reset')}
            </button>
          )}
        </div>
      )}
      <div className="grid-fill gap-4">
        {filtered.map((g) => (
          <Card key={g.name} elevation={1}>
            <CardContent className="flex items-center justify-between gap-3 p-5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-lg bg-gold-500/10 text-gold-300">
                  <UsersRound className="size-5" />
                </span>
                <div>
                  <Link
                    className="[overflow-wrap:anywhere] font-medium underline underline-offset-4"
                    href={'/users?group=' + encodeURIComponent(g.name)}
                  >
                    {g.name} · {ux('members')}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {t('groups.memberCount', { count: g.members })}
                  </p>
                </div>
              </div>
              <Badge variant="outline" className="tnum">
                {g.members}
              </Badge>
            </CardContent>
          </Card>
        ))}
        {groups.length === 0 && (
          <div className="col-span-full">
            <EmptyState
              icon={UsersRound}
              title={t('groups.empty.title')}
              description={t('groups.empty.description')}
            />
          </div>
        )}
      </div>
    </div>
  );
}
