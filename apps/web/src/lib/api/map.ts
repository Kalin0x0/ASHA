import type {
  Agent,
  DashboardSnapshot,
  SessionRow,
  UserRow,
  Workspace,
  Zone,
} from '@/lib/types';
import type { ApiAgent, ApiSession, ApiUser, ApiWorkspace, ApiZone } from './endpoints';

const flat = (value: number, len = 24): number[] => Array.from({ length: len }, () => Math.round(value));

const PROTOCOL_LABEL: Record<string, string> = {
  KASMVNC: 'KasmVNC',
  GUAC_RDP: 'RDP',
  GUAC_VNC: 'VNC',
  GUAC_SSH: 'SSH',
  RDP: 'RDP',
  VNC: 'VNC',
  SSH: 'SSH',
};

export interface SessionLookups {
  users: Map<string, ApiUser>;
  zones: Map<string, ApiZone>;
  agents: Map<string, ApiAgent>;
  workspaces: Map<string, ApiWorkspace>;
}

export function mapWorkspace(w: ApiWorkspace, activeSessions = 0): Workspace {
  // Protocol comes from the backing image (containers) or the bound server
  // (RDP/VNC/SSH machines, incl. Windows desktops).
  const serverProto = (w.server?.connectionType ?? '').toUpperCase();
  const protocol = (w.image?.protocol ??
    (serverProto === 'RDP' || serverProto === 'VNC' || serverProto === 'SSH' ? serverProto : 'KASMVNC')) as
    Workspace['protocol'];
  return {
    id: w.id,
    name: w.name,
    friendlyName: w.friendlyName,
    description: w.description ?? '',
    category: w.categories[0] ?? 'Other',
    iconUrl: w.iconUrl ?? undefined,
    cores: w.coresLimit ?? 0,
    memMb: w.memLimitMb ?? 0,
    gpu: w.gpuCount,
    enabled: w.enabled,
    dockerImage: w.image?.dockerImage ?? w.server?.hostname ?? '',
    protocol,
    type: w.type ?? 'CONTAINER',
    dlp: w.dlp ?? {},
    serverId: w.serverId ?? undefined,
    serverName: w.server?.hostname,
    zoneName: w.zone?.name ?? w.server?.zone?.name,
    activeSessions,
    assignedGroupIds: (w.groups ?? []).map((g) => g.id),
    assignedUserIds: (w.assignedUsers ?? []).filter((a) => !a.denied).map((a) => a.userId),
    // Blocks are NOT grants: they must not count towards "this workspace is
    // assigned to somebody", or an ungranted workspace with one block would look
    // restricted to exactly the person it excludes.
    blockedUserIds: (w.assignedUsers ?? []).filter((a) => a.denied).map((a) => a.userId),
  };
}

export function mapAgent(a: ApiAgent): Agent {
  return {
    id: a.id,
    hostname: a.hostname,
    zone: a.zone?.name ?? a.zoneId,
    status: a.status,
    version: a.version ?? '—',
    cpuCores: a.cpuCores,
    cpuPct: Math.round(a.loadPercent),
    memTotalMb: a.memTotalMb,
    memUsedMb: Math.max(0, a.memTotalMb - a.memFreeMb),
    gpuPct: null,
    sessions: a.currentSessions,
    maxSessions: a.maxSessions,
  };
}

export function mapUser(u: ApiUser): UserRow {
  return {
    id: u.id,
    name: u.displayName ?? u.username,
    email: u.email,
    username: u.username,
    status: u.status,
    isSystemAdmin: u.isSystemAdmin ?? false,
    groups: (u.groups ?? []).map((g) => g.group.name),
    groupIds: (u.groups ?? []).map((g) => g.group.id),
    twoFactor: u.twoFactor ?? false,
    lastLoginAt: u.lastLoginAt,
    deactivatesAt: u.deactivatesAt ?? null,
  };
}

export function mapSession(s: ApiSession, lk: SessionLookups): SessionRow {
  // userId is null for an unclaimed staged pool session — render it as an
  // ownerless "Staged" row. The '' id can never equal a real user id, so
  // own-session filters (=== meId) stay correct.
  const user = s.userId ? lk.users.get(s.userId) : undefined;
  const agent = s.agentId ? lk.agents.get(s.agentId) : undefined;
  const workspace = lk.workspaces.get(s.workspaceId);
  const startedMs = s.startedAt ? Date.parse(s.startedAt) : Date.parse(s.createdAt);
  const uptimeSec = Number.isFinite(startedMs) ? Math.max(0, Math.round((Date.now() - startedMs) / 1000)) : 0;
  const staged = !s.userId && !!s.stagingId;
  return {
    id: s.id,
    kasmId: s.kasmId,
    // name falls back to the raw id (never a hardcoded label) so the UI can
    // translate the staged case at render time via the `staged` flag.
    user: {
      id: s.userId ?? '',
      name: user?.displayName ?? user?.username ?? s.userId ?? '',
      email: user?.email ?? '',
    },
    staged,
    workspaceName: s.workspaceName ?? workspace?.friendlyName ?? 'Workspace',
    // zoneId is null once the session's zone has been deleted (history keeps the row).
    zone: s.zoneId ? (lk.zones.get(s.zoneId)?.name ?? s.zoneId) : '—',
    agent: agent?.hostname ?? '—',
    status: s.status,
    ...mapUsage(s.resources, workspace?.memLimitMb ?? 0, Date.now()),
    serverId: s.serverId ?? undefined,
    serverBacked: !!s.serverId || workspace?.type === 'SERVER',
    uptimeSec,
    createdAt: s.createdAt,
    connectionType: PROTOCOL_LABEL[s.connectionType] ?? s.connectionType,
    connectionUrl: s.connectionUrl ?? undefined,
  };
}

/** A hypervisor reading older than this is no reading: the poll stopped or the provider is down. */
export const HYPERVISOR_STALE_MS = 60_000;

/**
 * The usage half of a session row. The agent's figures stay as they were; the
 * hypervisor's carry their own memory size and a read time, and a missing,
 * stale or unmeasurable value becomes "unknown" rather than 0.
 */
export function mapUsage(
  r: ApiSession['resources'],
  workspaceMemMb: number,
  now: number,
): Pick<SessionRow, 'cpuPct' | 'memMb' | 'memLimitMb' | 'usageSource' | 'memKnown'> {
  if (r?.source === 'hypervisor') {
    const at = r.at ? Date.parse(r.at) : NaN;
    const fresh = Number.isFinite(at) && now - at < HYPERVISOR_STALE_MS;
    if (fresh && typeof r.cpuPct === 'number') {
      return {
        cpuPct: Math.round(r.cpuPct),
        memMb: Math.round(r.memMb ?? 0),
        memLimitMb: r.memLimitMb ?? 0,
        usageSource: 'hypervisor',
        memKnown: typeof r.memMb === 'number',
      };
    }
    return { cpuPct: 0, memMb: 0, memLimitMb: 0, memKnown: false };
  }
  const measured = typeof r?.cpuPct === 'number';
  return {
    cpuPct: Math.round(r?.cpuPct ?? 0),
    memMb: Math.round(r?.memMb ?? 0),
    memLimitMb: workspaceMemMb,
    ...(measured ? { usageSource: 'agent' as const, memKnown: typeof r?.memMb === 'number' } : { memKnown: false }),
  };
}

/** Derives the dashboard snapshot from live sessions + agents (no API endpoint). */
export function deriveDashboard(sessions: SessionRow[], agents: Agent[]): DashboardSnapshot {
  // "Active sessions" is a USER-activity KPI — unclaimed pre-warmed pool
  // sessions are infrastructure and must not inflate it (or the top-workspaces).
  const userSessions = sessions.filter((s) => !s.staged);
  const running = userSessions.filter((s) => s.status === 'RUNNING' || s.status === 'DEGRADED').length;
  const online = agents.filter((a) => a.status === 'ONLINE');
  const cpu = online.length ? Math.round(online.reduce((s, a) => s + a.cpuPct, 0) / online.length) : 0;
  const mem = online.length
    ? Math.round((online.reduce((s, a) => s + a.memUsedMb / Math.max(1, a.memTotalMb), 0) / online.length) * 100)
    : 0;

  const byWorkspace = new Map<string, number>();
  for (const s of userSessions) {
    if (s.status === 'RUNNING' || s.status === 'DEGRADED') {
      byWorkspace.set(s.workspaceName, (byWorkspace.get(s.workspaceName) ?? 0) + 1);
    }
  }
  const topWorkspaces = [...byWorkspace.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, sessions: count }));

  return {
    kpis: {
      activeSessions: { value: running, deltaPct: 0, series: flat(running) },
      onlineAgents: { value: online.length, total: agents.length, series: flat(online.length) },
      cpuUtilization: { value: cpu, deltaPct: 0, series: flat(cpu) },
      memUtilization: { value: mem, deltaPct: 0, series: flat(mem) },
    },
    sessionsOverTime: flat(running).map((value, i) => ({ t: `${i}`, value })),
    topWorkspaces,
    utilization: { cpu, mem, gpu: 0, storage: 0 },
  };
}

export function toMap<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]));
}
