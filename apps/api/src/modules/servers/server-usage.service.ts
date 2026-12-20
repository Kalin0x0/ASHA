import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { prisma, runUnscoped } from '@asha/db';
import { ProvidersService } from '../providers/providers.service';
import type { GuestUsage } from '../providers/vm-provider.interface';

/** Proxmox refreshes its resource list about every 10 s; asking faster only repeats it. */
const POLL_EVERY_MS = 10_000;
/** One warning per provider per this long, not one every poll while it is down. */
const WARN_EVERY_MS = 10 * 60_000;

/** What a fixed-server session's `resources` holds once the hypervisor has been asked. */
export interface HypervisorResources {
  cpuPct: number | null;
  memMb: number | null;
  memLimitMb: number | null;
  source: 'hypervisor';
  /** When it was read — the viewer treats an old reading as no reading. */
  at: string;
}

/**
 * Container sessions get their CPU and memory from the ASHA agent next to the
 * container. A fixed server has no agent, so its sessions showed 0 % and
 * "0.0 / 0 GB" forever. This asks the VM provider the server is linked to
 * (Server.vmProviderId + vmRef) instead, once per provider per poll, and
 * writes the figures where the agent's would go.
 *
 * The figures are the whole VM's. On a single-user desktop that is the user's
 * own load; on a shared host it is everyone's.
 */
@Injectable()
export class ServerUsageService {
  private readonly logger = new Logger(ServerUsageService.name);
  private busy = false;
  private readonly lastWarn = new Map<string, number>();

  constructor(private readonly providers: ProvidersService) {}

  @Interval('server-usage', POLL_EVERY_MS)
  async tick(): Promise<number> {
    // A provider that hangs until its timeout must not stack polls behind it.
    if (this.busy) return 0;
    this.busy = true;
    try {
      return await this.poll();
    } catch (e) {
      this.logger.warn(`server usage poll failed: ${(e as Error).message}`);
      return 0;
    } finally {
      this.busy = false;
    }
  }

  /** Returns how many sessions got fresh figures. */
  async poll(now = new Date()): Promise<number> {
    return runUnscoped(async () => {
      // RUNNING only: the reaper reads updatedAt on TERMINATING rows, and a
      // write here would keep a stuck one alive.
      const sessions = await prisma.session.findMany({
        where: { status: 'RUNNING', serverId: { not: null } },
        select: { id: true, orgId: true, serverId: true },
      });
      if (!sessions.length) return 0;

      const servers = await prisma.server.findMany({
        where: {
          id: { in: [...new Set(sessions.map((s) => s.serverId as string))] },
          vmProviderId: { not: null },
          vmRef: { not: null },
        },
        select: { id: true, orgId: true, vmProviderId: true, vmRef: true },
      });
      const serverById = new Map(servers.map((s) => [s.id, s]));

      // One call per provider, and only within one org: the provider is looked
      // up under the server's org, and a session only takes figures from a
      // server of its own org.
      const groups = new Map<string, { orgId: string; providerId: string; refs: Set<string> }>();
      for (const s of servers) {
        const key = `${s.orgId}:${s.vmProviderId}`;
        const g = groups.get(key) ?? { orgId: s.orgId, providerId: s.vmProviderId as string, refs: new Set<string>() };
        g.refs.add(s.vmRef as string);
        groups.set(key, g);
      }

      const usage = new Map<string, Map<string, GuestUsage>>();
      await Promise.all(
        [...groups.entries()].map(async ([key, g]) => {
          const driver = await this.providers.usageDriverFor(g.orgId, g.providerId);
          if (!driver?.guestUsage) return;
          try {
            usage.set(key, await driver.guestUsage([...g.refs]));
          } catch (e) {
            // Leave the last figures alone: they age out on the viewer side,
            // which then says there is no reading instead of a wrong one.
            this.warnOnce(g.providerId, `VM provider ${g.providerId} unreachable: ${(e as Error).message}`, now);
          }
        }),
      );

      let written = 0;
      for (const session of sessions) {
        const server = serverById.get(session.serverId as string);
        if (!server || server.orgId !== session.orgId) continue;
        const guests = usage.get(`${server.orgId}:${server.vmProviderId}`);
        if (!guests) continue;
        const resources = toResources(guests.get(server.vmRef as string), now);
        await prisma.session
          .updateMany({ where: { id: session.id, orgId: session.orgId }, data: { resources: resources as object } })
          .then(() => written++)
          .catch(() => undefined);
      }
      return written;
    });
  }

  private warnOnce(providerId: string, message: string, now: Date) {
    const last = this.lastWarn.get(providerId) ?? 0;
    if (now.getTime() - last < WARN_EVERY_MS) return;
    this.lastWarn.set(providerId, now.getTime());
    this.logger.warn(message);
  }
}

/** A guest the provider doesn't list, or one that is off, has no figures — not zeros. */
export function toResources(guest: GuestUsage | undefined, now: Date): HypervisorResources {
  const at = now.toISOString();
  if (!guest || !guest.running) return { cpuPct: null, memMb: null, memLimitMb: null, source: 'hypervisor', at };
  return {
    cpuPct: Math.round(guest.cpuPct * 10) / 10,
    memMb: guest.memUsedMb === null ? null : Math.round(guest.memUsedMb),
    memLimitMb: Math.round(guest.memTotalMb),
    source: 'hypervisor',
    at,
  };
}
