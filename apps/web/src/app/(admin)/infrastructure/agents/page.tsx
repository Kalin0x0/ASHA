'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/api/auth-context';
import { canAccessRoute } from '@/lib/nav';
import { useQueryNotice, useAudit, Notice } from '@/components/audit-ui';
import { Cpu, Layers, Server } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { AgentHealthCard } from '@/components/composite/agent-health-card';
import { PageHeader } from '@/components/composite/page-header';
import { StatCard } from '@/components/composite/stat-card';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAgents, useZones } from '@/lib/hooks';

export default function AgentsPage() {
  const queryNotice = useQueryNotice(['agents'], true);
  const ux = useAudit();
  const zoneStatus = useTranslations('common.zoneStatus');
  const { user } = useAuth();
  const canInstall = user && canAccessRoute('/infrastructure/servers', user.permissions, user.isSystemAdmin);
  const t = useTranslations('infrastructure');
  const agents = useAgents();
  const zones = useZones();
  const scrolledTo = useRef('');
  useEffect(() => {
    const hash = location.hash;
    if (!hash.startsWith('#agent-') || hash === scrolledTo.current) return;
    const el = document.getElementById(hash.slice(1));
    if (el) {
      scrolledTo.current = hash;
      el.scrollIntoView({ block: 'center' });
    }
  }, [agents]);

  const online = agents.filter((a) => a.status === 'ONLINE').length;
  const totalSessions = agents.reduce((s, a) => s + a.sessions, 0);
  const avgCpu =
    agents.filter((a) => a.status === 'ONLINE').reduce((s, a) => s + a.cpuPct, 0) / Math.max(1, online);

  if (queryNotice) return queryNotice;
  return (
    <div className="space-y-6">
      <PageHeader title={t('agents.title')} description={t('agents.description')} />

      {agents.length === 0 ? (
        <Notice>
          {ux('noAgents')}{' '}
          {canInstall && (
            <Link className="underline" href="/infrastructure/servers#install-agent">
              {ux('installAgent')}
            </Link>
          )}
        </Notice>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
          <StatCard
            label={t('agents.stats.onlineAgents')}
            value={online}
            suffix={`/ ${agents.length}`}
            icon={Server}
            primary
          />
          <StatCard label={t('agents.stats.hostedSessions')} value={totalSessions} icon={Layers} />
          <StatCard
            label={t('agents.stats.avgCpu')}
            value={Math.round(avgCpu)}
            suffix={online ? '%' : ''}
            icon={Cpu}
            format={(v) => (online ? String(Math.round(v)) : '—')}
          />
        </div>
      )}

      <Card elevation={1}>
        <CardHeader>
          <CardTitle>{t('agents.zonesTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          {zones.map((z) => (
            <div
              key={z.id}
              className="flex min-w-0 flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-[var(--surface-1)] px-4 py-2.5"
            >
              <div>
                <p className="text-sm font-medium [overflow-wrap:anywhere]">{z.name}</p>
                <p className="text-xs text-muted-foreground">{z.region}</p>
              </div>
              <Badge variant={z.status==='offline'?'destructive':z.status==='healthy'?'success':'warning'}>
                {zoneStatus(z.status)}
              </Badge>
              <Badge variant="outline" className="tnum">
                {t('agents.zoneLoad', { agents: z.agents, sessions: z.sessions })}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid-fill gap-4">
        {agents.map((agent) => (
          <div key={agent.id} id={'agent-' + agent.id} className="target:ring-2 target:ring-primary">
            <AgentHealthCard agent={agent} />
          </div>
        ))}
      </div>
    </div>
  );
}
