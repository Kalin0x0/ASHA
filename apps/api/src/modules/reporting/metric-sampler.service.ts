import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ACTIVE_SESSION_STATUSES } from '@asha/contracts';
import { prisma } from '@asha/db';

const SAMPLE_EVERY_MS = 5 * 60_000;
const KEEP_DAYS = 35;

/**
 * Writes one fleet-wide sample per org every five minutes (scope `system`):
 * cpu/mem across online agents, gpu share in use, active sessions and online
 * agents. The monitoring dashboard reads these for its resource trends.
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
        select: { orgId: true, status: true, loadPercent: true, memTotalMb: true, memFreeMb: true },
      }),
      prisma.gpuDevice.findMany({ select: { inUse: true, agent: { select: { orgId: true, status: true } } } }),
      prisma.session.groupBy({
        by: ['orgId'],
        where: { status: { in: [...ACTIVE_SESSION_STATUSES] } },
        _count: { _all: true },
      }),
    ]);

    const orgIds = new Set<string>([...agents.map((a) => a.orgId), ...sessions.map((s) => s.orgId)]);
    const rows: { orgId: string; scope: string; metric: string; value: number; sampledAt: Date }[] = [];
    const push = (orgId: string, metric: string, value: number) =>
      rows.push({ orgId, scope: 'system', metric, value: Math.round(value * 100) / 100, sampledAt: now });

    for (const orgId of orgIds) {
      const online = agents.filter((a) => a.orgId === orgId && a.status === 'ONLINE');
      push(orgId, 'agents_online', online.length);
      push(orgId, 'sessions', sessions.find((s) => s.orgId === orgId)?._count._all ?? 0);
      if (online.length) {
        push(orgId, 'cpu', online.reduce((sum, a) => sum + Math.min(100, Math.max(0, a.loadPercent)), 0) / online.length);
        const withMem = online.filter((a) => a.memTotalMb > 0);
        if (withMem.length) {
          const used = withMem.reduce((sum, a) => sum + (1 - a.memFreeMb / a.memTotalMb) * 100, 0);
          push(orgId, 'mem', used / withMem.length);
        }
      }
      const orgGpus = gpus.filter((g) => g.agent.orgId === orgId && g.agent.status === 'ONLINE');
      if (orgGpus.length) push(orgId, 'gpu', (orgGpus.filter((g) => g.inUse).length / orgGpus.length) * 100);
    }

    if (rows.length) await prisma.metricSample.createMany({ data: rows });
    return rows.length;
  }

  async prune(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 24 * 3_600_000);
    const { count } = await prisma.metricSample.deleteMany({ where: { scope: 'system', sampledAt: { lt: cutoff } } });
    return count;
  }
}
