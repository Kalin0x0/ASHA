import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ACTIVE_SESSION_STATUSES } from '@asha/contracts';
import { prisma } from '@asha/db';

const SAMPLE_EVERY_MS = 5 * 60_000;
const KEEP_DAYS = 35;

/**
 * Writes one fleet-wide sample per org every five minutes (scope `system`):
 * cpu/mem across online agents, gpu share in use, active sessions and online
 * agents. Each online agent also gets its own cpu/mem/gpu sample (scope
 * `agent`), which the dashboard reads when it is narrowed to a zone or agent.
 */
@Injectable()
export class MetricSamplerService {
  private readonly logger = new Logger(MetricSamplerService.name);

  @Interval('metric-sampler', SAMPLE_EVERY_MS)
  async tick(): Promise<number> {
    try {
      const written = await this.sample();
      await this.prune();
      return written;
    } catch (e) {
      this.logger.warn(`metric sample failed: ${(e as Error).message}`);
      return 0;
    }
  }

  async sample(now = new Date()): Promise<number> {
    const [agents, gpus, sessions] = await Promise.all([
      prisma.agent.findMany({
        select: { id: true, orgId: true, status: true, loadPercent: true, memTotalMb: true, memFreeMb: true },
      }),
      prisma.gpuDevice.findMany({ select: { agentId: true, inUse: true, agent: { select: { orgId: true, status: true } } } }),
      prisma.session.groupBy({
        by: ['orgId'],
        where: { status: { in: [...ACTIVE_SESSION_STATUSES] } },
        _count: { _all: true },
      }),
    ]);

    const orgIds = new Set<string>([...agents.map((a) => a.orgId), ...sessions.map((s) => s.orgId)]);
    const rows: { orgId: string; scope: string; refId: string | null; metric: string; value: number; sampledAt: Date }[] = [];
    const push = (orgId: string, metric: string, value: number, refId: string | null = null) =>
      rows.push({
        orgId,
        scope: refId ? 'agent' : 'system',
        refId,
        metric,
        value: Math.round(value * 100) / 100,
        sampledAt: now,
      });
    const memPct = (a: { memTotalMb: number; memFreeMb: number }) => (1 - a.memFreeMb / a.memTotalMb) * 100;
    const cpuPct = (a: { loadPercent: number }) => Math.min(100, Math.max(0, a.loadPercent));

    for (const orgId of orgIds) {
      const online = agents.filter((a) => a.orgId === orgId && a.status === 'ONLINE');
      push(orgId, 'agents_online', online.length);
      push(orgId, 'sessions', sessions.find((s) => s.orgId === orgId)?._count._all ?? 0);
      if (online.length) {
        push(orgId, 'cpu', online.reduce((sum, a) => sum + cpuPct(a), 0) / online.length);
        const withMem = online.filter((a) => a.memTotalMb > 0);
        if (withMem.length) push(orgId, 'mem', withMem.reduce((sum, a) => sum + memPct(a), 0) / withMem.length);
      }
      const orgGpus = gpus.filter((g) => g.agent.orgId === orgId && g.agent.status === 'ONLINE');
      if (orgGpus.length) push(orgId, 'gpu', (orgGpus.filter((g) => g.inUse).length / orgGpus.length) * 100);

      for (const a of online) {
        push(orgId, 'cpu', cpuPct(a), a.id);
        if (a.memTotalMb > 0) push(orgId, 'mem', memPct(a), a.id);
        const own = orgGpus.filter((g) => g.agentId === a.id);
        if (own.length) push(orgId, 'gpu', (own.filter((g) => g.inUse).length / own.length) * 100, a.id);
      }
    }

    if (rows.length) await prisma.metricSample.createMany({ data: rows });
    return rows.length;
  }

  async prune(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 24 * 3_600_000);
    const { count } = await prisma.metricSample.deleteMany({
      where: { scope: { in: ['system', 'agent'] }, sampledAt: { lt: cutoff } },
    });
    return count;
  }
}
