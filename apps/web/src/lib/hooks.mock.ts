'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ApiGroup, ApiNativeTicket, MonitoringFilter, MonitoringRange, MonitoringState, RdpFileOptions } from '@/lib/api/endpoints';
import { buildMockMonitoring } from '@/lib/mock/monitoring';
import { store } from '@/lib/mock/store';
import { MOCK_THUMBNAILS } from '@/lib/mock/thumbnails';
import { type ObservationSample, observableSessions } from '@/lib/observation';
import { buildMockRdpFile, downloadRdpFile } from '@/lib/rdp';
import type {
  BugReportInput,
  BugResolveInput,
  BugStatus,
  CreateFeedbackInput,
  CreateUserInput,
  CreateWorkspaceInput,
  MaintenanceRunRow,
  MaintenanceTaskInput,
  MaintenanceTaskRow,
  ManagedImage,
  UpdateFeedbackInput,
  UpdateWorkspaceInput,
  UserRow,
  Workspace,
} from '@/lib/types';
// ServerOption is returned directly from the mock store (see useServers).

const ACTIVE: BugStatus[] = ['OPEN', 'TRIAGED', 'IN_PROGRESS'];

function useVersion(): number {
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getServerVersion);
}

/**
 * Recomputes `select` against the mock store whenever the store emits (tracked
 * by the version counter) or any of `deps` change. The version is the memo's
 * invalidation key — it is deliberately not referenced inside `select`, so
 * exhaustive-deps is disabled for that one line.
 */
function useSnapshot<T>(select: () => T, deps: readonly unknown[] = []): T {
  const v = useVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(select, [v, ...deps]);
}

export function useDashboard() {
  return useSnapshot(() => store.getDashboard());
}

export function useMonitoring(range: MonitoringRange, filter: MonitoringFilter = {}): MonitoringState {
  const { zoneId, agentId } = filter;
  const [tick, setTick] = useState(0);
  // Rebuilt on the store's beat; the timestamp is rounded so a re-render within
  // the same minute hands the charts identical data.
  const data = useSnapshot(() => {
    const { agents, workspaces, zones } = store.getData();
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    return buildMockMonitoring(range, agents, workspaces.map((w) => w.friendlyName), now, { zones, zoneId, agentId });
  }, [range, zoneId, agentId, tick]);
  const refetch = useCallback(() => setTick((n) => n + 1), []);
  return { data, isLoading: false, isFetching: false, isError: false, forbidden: false, updatedAt: Date.parse(data.generatedAt), refetch };
}

export function useSessions() {
  return useSnapshot(() => store.getData().sessions);
}

// Mock has a single (unauthenticated) identity, so "own" sessions == all mock
// sessions; the portal consumers still narrow to the current user client-side.
export function useOwnSessions() {
  return useSnapshot(() => store.getData().sessions);
}

export function useSession(id: string) {
  return useSnapshot(() => store.getData().sessions.find((s) => s.id === id || s.kasmId === id), [id]);
}

// ── Live observation ──────────────────────────────────────────────────────────
// The wall is only worth demoing if the tiles say something, so mock mode makes
// up a plausible focused window per workspace and reuses the seeded workspace
// thumbnail as the captured frame. Workspaces with neither fall through to the
// degraded path on purpose — that is what a third-party image without ffmpeg
// looks like in production.
const MOCK_ACTIVE_WINDOWS: Record<string, { title: string; appClass: string }> = {
  'ws-firefox': { title: 'Quarterly report — Nextcloud — Mozilla Firefox', appClass: '"navigator", "Firefox"' },
  'ws-chrome': { title: 'Asha — Live Sessions — Google Chrome', appClass: '"google-chrome", "Google-chrome"' },
  'ws-vscode': { title: 'sessions.service.ts — asha — Visual Studio Code', appClass: '"code", "Code"' },
  'ws-terminal': { title: 'kasm-user@desktop: ~/src/asha', appClass: '"xfce4-terminal", "Xfce4-terminal"' },
  'ws-kali': { title: 'nmap -sV 10.10.70.0/24 — Terminal', appClass: '"qterminal", "QTerminal"' },
  'ws-gimp': { title: 'brand-mark.xcf-1.0 (RGB, 3 layers) — GIMP', appClass: '"gimp", "Gimp"' },
  'ws-libreoffice': { title: 'Angebot-2026-114.odt — LibreOffice Writer', appClass: '"soffice", "libreoffice-writer"' },
  'ws-postman': { title: 'POST /sessions/observe — Postman', appClass: '"postman", "Postman"' },
};

function mockWindowCount(kasmId: string): number {
  let h = 0;
  for (let i = 0; i < kasmId.length; i++) h = (Math.imul(31, h) + kasmId.charCodeAt(i)) | 0;
  return 1 + (Math.abs(h) % 6);
}

/**
 * Which demo sessions the imaginary agent can capture. There is no API here to
 * ask, so mock mode stands in for one: a fixed server runs no agent, which is
 * what the API answers `no_agent` for. The guess lives here rather than in the
 * wall — the wall must take the answer from whoever knows, and in production
 * the protocol label does not say (a container reached over guacd carries the
 * same one).
 */
const MOCK_FIXED_SERVERS = new Set(['RDP', 'VNC', 'SSH']);

export function useObservations(): ObservationSample[] {
  const sessions = useSnapshot(() => store.getData().sessions);
  const workspaces = useSnapshot(() => store.getData().workspaces);
  // The wall drops any frame older than 30s, so the capture time has to keep
  // moving or every tile would go blank a moment after the page loads.
  const [capturedAt, setCapturedAt] = useState(() => new Date().toISOString());
  useEffect(() => {
    const id = setInterval(() => setCapturedAt(new Date().toISOString()), 5_000);
    return () => clearInterval(id);
  }, []);

  return useMemo(() => {
    const byName = new Map(workspaces.map((w) => [w.friendlyName, w.id]));
    return observableSessions(sessions)
      .filter((s) => !MOCK_FIXED_SERVERS.has(s.connectionType))
      .map((s) => {
        const workspaceId = byName.get(s.workspaceName);
        const win = workspaceId ? MOCK_ACTIVE_WINDOWS[workspaceId] : undefined;
        const thumb = workspaceId ? MOCK_THUMBNAILS[workspaceId] : undefined;
        return {
          sessionId: s.id,
          kasmId: s.kasmId,
          capturedAt,
          windowCount: mockWindowCount(s.kasmId),
          ...(win ? { title: win.title, appClass: win.appClass } : {}),
          ...(thumb ? { image: thumb.dataUrl, imageWidth: 320, imageHeight: 160 } : { degraded: 'missing:ffmpeg' }),
        } satisfies ObservationSample;
      });
  }, [sessions, workspaces, capturedAt]);
}

export function useStartObservation() {
  return useCallback(
    async (
      id: string,
      body: import('@/lib/api/endpoints').StartObservationInput,
      windowId?: string,
    ): Promise<import('@/lib/api/endpoints').ApiObservationWindow> => {
      const session = store.getData().sessions.find((s) => s.id === id);
      // Answered the way the API answers it, so the wall renders the same
      // "no capture on a fixed server" tile here as it does in production.
      const capture = body.intervalMs > 0 && !MOCK_FIXED_SERVERS.has(session?.connectionType ?? '');
      // A container is watched through the capture stream and a fixed server
      // through the proxy — the same split the API makes, so the demo lands on
      // the same two viewers production does.
      const container = !MOCK_FIXED_SERVERS.has(session?.connectionType ?? '');
      return {
        windowId: windowId ?? 'default',
        thumbnails: capture,
        ...(capture ? {} : { reason: body.intervalMs > 0 ? 'no_agent' : 'capture_disabled' }),
        ...(container
          ? { watchKind: 'stream' as const }
          : {
              watchKind: 'guac' as const,
              watchToken: `mock-watch-${id}`,
              watchUrl: `/connect/${session?.kasmId ?? id}?monitor=1`,
            }),
      };
    },
    [],
  );
}

export function useStopObservation() {
  return useCallback(async (_id: string, _windowId?: string) => undefined, []);
}

export function useAgents() {
  return useSnapshot(() => store.getData().agents);
}

export function useZones() {
  return useSnapshot(() => store.getData().zones);
}

export function useServers() {
  return useSnapshot(() => store.getData().servers);
}

export function useWorkspaces() {
  return useSnapshot(() => store.getData().workspaces);
}

export function useWorkspace(id: string) {
  return useSnapshot(() => store.getData().workspaces.find((w) => w.id === id), [id]);
}

// Mock mode has no backend access control — the launchable set is the full set.
export function useLaunchableWorkspaces() {
  return useSnapshot(() => store.getData().workspaces);
}

// Mock groups for the assignment UI (no backend).
export function useGroups(): ApiGroup[] {
  return [
    { id: 'seed-group-all', name: 'All Users', description: null, priority: 1000, isDefault: true },
    { id: 'seed-group-admins', name: 'Administrators', description: null, priority: 1, isDefault: false },
  ];
}

export function useSetWorkspaceAssignments() {
  // No-op in mock mode (no backend to persist grants to).
  return useCallback(async (_id: string, _userIds: string[], _groupIds: string[]) => undefined, []);
}

export function useIsolationDenyByDefault(): boolean {
  // Mock mode mirrors the server's secure default.
  return true;
}

export function useSetWorkspaceUserAccess() {
  return useCallback(
    async (id: string, userId: string, state: 'granted' | 'blocked' | 'inherit') =>
      store.setWorkspaceUserAccess(id, userId, state),
    [],
  );
}

export function useSetWorkspaceGroupAccess() {
  return useCallback(
    async (id: string, groupId: string, granted: boolean) => store.setWorkspaceGroupAccess(id, groupId, granted),
    [],
  );
}

export function useUsers() {
  return useSnapshot(() => store.getData().users);
}

export function useActivity() {
  return useSnapshot(() => store.getData().activity);
}

export function useImages(): ManagedImage[] {
  return useSnapshot(() => {
    const data = store.getData();
    const wsByName = new Map(data.workspaces.map((w) => [w.friendlyName, w] as const));
    return data.images.map((img) => ({
      id: img.id,
      name: img.name,
      friendlyName: img.name,
      dockerImage: img.fullImage,
      protocol: 'KASMVNC',
      digest: null,
      pullPolicy: 'ALWAYS' as const,
      createdAt: img.pulledAt,
      workspaces: img.workspaces.map((name) => {
        const w = wsByName.get(name);
        return { id: w?.id ?? name, friendlyName: name, cores: w?.cores ?? null, memMb: w?.memMb ?? null, gpu: w?.gpu ?? 0 };
      }),
    }));
  });
}

export function useDeleteImage() {
  return useCallback(async (id: string) => {
    store.deleteImage(id);
    return { ok: true as const, hostImageRemoved: true, sharedWithOtherImages: false };
  }, []);
}

export function useReinstallImage() {
  // Reinstall re-pulls onto the agents (a live-backend concept); no-op in mock mode.
  return useCallback(async (id: string) => ({ ok: true as const, imageId: id, dockerImage: '' }), []);
}

export function useSetImagePullPolicy() {
  // Pull policy is a live-backend concept; no-op in mock mode.
  return useCallback(async (_id: string, _policy: ManagedImage['pullPolicy']) => {}, []);
}

export function useSessionHistory() {
  return useSnapshot(() => store.getData().history);
}

export function useRecordings() {
  // No recordings are seeded in mock mode; the page shows its empty state.
  return useSnapshot(() => store.getData().recordings);
}

export function useBugReports() {
  return useSnapshot(() => store.getData().bugReports);
}

export function useBugReport(id: string) {
  return useSnapshot(() => {
    const b = store.getData().bugReports.find((x) => x.id === id);
    if (!b) return undefined;
    // Surface a prior fix from the memory matching the same title.
    const knownFix = !b.fix
      ? store.getData().bugFixes.find((f) => f.title === b.title) ?? null
      : null;
    return { ...b, knownFix };
  }, [id]);
}

export function useBugFixes() {
  return useSnapshot(() => store.getData().bugFixes);
}

export function useBugStats() {
  return useSnapshot(() => {
    const reports = store.getData().bugReports;
    const isActive = (s: BugStatus) => ACTIVE.includes(s);
    return {
      open: reports.filter((b) => isActive(b.status)).length,
      critical: reports.filter((b) => b.severity === 'CRITICAL' && isActive(b.status)).length,
      automatic: reports.filter((b) => b.source === 'AUTOMATIC').length,
      resolved: reports.filter((b) => b.status === 'RESOLVED').length,
      knowledgeEntries: store.getData().bugFixes.length,
    };
  });
}

export function useSubmitBug() {
  return useCallback(async (input: BugReportInput) => {
    store.submitBug(input);
  }, []);
}

export function useUpdateBug() {
  return useCallback(
    async (id: string, patch: { status?: BugStatus; severity?: BugReportInput['severity'] }) => {
      store.updateBug(id, patch);
    },
    [],
  );
}

export function useResolveBug() {
  return useCallback(async (id: string, input: BugResolveInput) => {
    store.resolveBug(id, input);
  }, []);
}

export function useDeleteBug() {
  return useCallback(async (_id: string) => {
    /* mock: no-op */
  }, []);
}

export function useTerminateSession() {
  // Async to match the live signature — callers await it and branch on failure.
  return useCallback(async (id: string) => store.terminateSession(id), []);
}

export function usePauseSession() {
  return useCallback((id: string) => store.pauseSession(id), []);
}

export function useResumeSession() {
  return useCallback(async (id: string) => store.resumeSession(id), []);
}

export function useLaunchSession() {
  return useCallback(async (workspaceId: string) => store.launchSession(workspaceId), []);
}

export function useCreateUser() {
  return useCallback(async (input: CreateUserInput) => store.createUser(input), []);
}

export function useUpdateUser() {
  return useCallback(
    async (
      id: string,
      patch: {
        username?: string;
        displayName?: string | null;
        locale?: string;
        isSystemAdmin?: boolean;
        status?: UserRow['status'];
        password?: string;
        deactivatesAt?: string | null;
      },
    ): Promise<UserRow> => {
      const u = store.getData().users.find((x) => x.id === id);
      if (!u) throw new Error('User not found');
      if (patch.status !== undefined) u.status = patch.status;
      if (patch.deactivatesAt !== undefined) u.deactivatesAt = patch.deactivatesAt;
      return u;
    },
    [],
  );
}

export function useDeleteUser() {
  return useCallback(async (id: string): Promise<void> => store.deleteUser(id), []);
}

export function useResetUserTwoFactor() {
  return useCallback(async (id: string): Promise<void> => store.resetUserTwoFactor(id), []);
}

export function useCreateWorkspace() {
  return useCallback(async (input: CreateWorkspaceInput) => store.createWorkspace(input), []);
}

export function useUpdateWorkspace() {
  return useCallback(async (id: string, patch: UpdateWorkspaceInput) => store.updateWorkspace(id, patch), []);
}

export function useDeleteWorkspace() {
  return useCallback(async (id: string) => {
    store.deleteWorkspace(id);
  }, []);
}

export function useDownloadRdp() {
  return useCallback(async (workspace: Workspace, opts: RdpFileOptions = {}, _throughAsha = false): Promise<boolean> => {
    const host = workspace.serverName ?? workspace.name;
    downloadRdpFile(`${host}.rdp`, buildMockRdpFile(host, 'Administrator', opts));
    return true;
  }, []);
}

export function useNativeClient(wanted = true): boolean {
  return wanted;
}

export function useNativeTicket() {
  return useCallback(async (_sessionId: string): Promise<ApiNativeTicket> => {
    throw new Error('The demo has no desktops behind it');
  }, []);
}

export function useFeedback(status?: string) {
  return useSnapshot(() => store.getFeedback(status), [status]);
}

export function useCreateFeedback() {
  return useCallback(async (input: CreateFeedbackInput) => store.createFeedback(input), []);
}

export function useUpdateFeedback() {
  return useCallback(
    async (id: string, patch: UpdateFeedbackInput) => store.updateFeedback(id, patch),
    [],
  );
}

export function useDeleteFeedback() {
  return useCallback(async (_id: string) => {
    /* mock: no-op */
  }, []);
}

// ── Maintenance / automation scheduler (isolated dev-only mock store) ─────────

const mtListeners = new Set<() => void>();
let mtVersion = 0;
let mtSeq = 1;
const mtNow = () => new Date().toISOString();
const mtEmit = () => {
  mtVersion += 1;
  for (const l of mtListeners) l();
};
const mtSubscribe = (cb: () => void) => {
  mtListeners.add(cb);
  return () => {
    mtListeners.delete(cb);
  };
};
const mtGetVersion = () => mtVersion;
const mtNextId = (prefix: string) => {
  mtSeq += 1;
  return `${prefix}-${mtSeq}`;
};

let mtTasks: MaintenanceTaskRow[] = [
  {
    id: 'mt-seed-1',
    name: 'Nightly dead-session cleanup',
    type: 'REAP_DEAD_SESSIONS',
    enabled: true,
    scheduleKind: 'DAILY',
    intervalMinutes: null,
    atMinuteOfDay: 3 * 60,
    weekday: null,
    params: {},
    lastRunAt: null,
    lastStatus: null,
    lastSummary: null,
    lastError: null,
    nextRunAt: mtNow(),
    runCount: 0,
    createdAt: mtNow(),
    updatedAt: mtNow(),
    runs: [],
  },
];

function useMt<T>(select: () => T): T {
  const v = useSyncExternalStore(mtSubscribe, mtGetVersion, () => 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(select, [v]);
}

export function useMaintenanceTasks(): MaintenanceTaskRow[] {
  return useMt(() => mtTasks);
}

export function useMaintenanceRuns(id: string): MaintenanceRunRow[] {
  return useMt(() => mtTasks.find((t) => t.id === id)?.runs ?? []);
}

export function useCreateMaintenanceTask() {
  return useCallback(async (input: MaintenanceTaskInput) => {
    const now = mtNow();
    const task: MaintenanceTaskRow = {
      id: mtNextId('mt'),
      name: input.name,
      type: input.type,
      enabled: input.enabled ?? true,
      scheduleKind: input.scheduleKind,
      intervalMinutes: input.intervalMinutes ?? null,
      atMinuteOfDay: input.atMinuteOfDay ?? null,
      weekday: input.weekday ?? null,
      params: input.params ?? {},
      lastRunAt: null,
      lastStatus: null,
      lastSummary: null,
      lastError: null,
      nextRunAt: now,
      runCount: 0,
      createdAt: now,
      updatedAt: now,
      runs: [],
    };
    mtTasks = [...mtTasks, task];
    mtEmit();
    return task;
  }, []);
}

export function useUpdateMaintenanceTask() {
  return useCallback(async (id: string, patch: Partial<MaintenanceTaskInput>) => {
    let updated = mtTasks.find((t) => t.id === id) ?? mtTasks[0];
    mtTasks = mtTasks.map((t) => {
      if (t.id !== id) return t;
      updated = { ...t, ...patch, params: patch.params ?? t.params, updatedAt: mtNow() };
      return updated;
    });
    mtEmit();
    return updated;
  }, []);
}

export function useDeleteMaintenanceTask() {
  return useCallback(async (id: string) => {
    mtTasks = mtTasks.filter((t) => t.id !== id);
    mtEmit();
    return { ok: true as const };
  }, []);
}

export function useRunMaintenanceTask() {
  return useCallback(async (id: string) => {
    const now = mtNow();
    const run: MaintenanceRunRow = {
      id: mtNextId('run'),
      taskId: id,
      status: 'OK',
      trigger: 'MANUAL',
      startedAt: now,
      finishedAt: now,
      durationMs: 12,
      summary: 'Mock run complete',
      affected: 0,
      error: null,
      actorUserId: null,
    };
    mtTasks = mtTasks.map((t) =>
      t.id === id
        ? {
            ...t,
            lastRunAt: now,
            lastStatus: 'OK',
            lastSummary: run.summary,
            runCount: t.runCount + 1,
            runs: [run, ...(t.runs ?? [])].slice(0, 20),
          }
        : t,
    );
    mtEmit();
    return { run: run.id, status: 'OK', affected: 0, summary: run.summary };
  }, []);
}

export function useRegistries() {
  return useSnapshot(() => store.getRegistries());
}

export function useMarketplace() {
  return useSnapshot(() => store.getMarketplace());
}

export function useAddRegistry() {
  return useCallback(async (input: { name: string; url: string }) => store.addRegistry(input), []);
}

export function useDeleteRegistry() {
  return useCallback(async (id: string) => {
    store.deleteRegistry(id);
  }, []);
}

export function useSyncRegistry() {
  return useCallback(async (id: string) => store.syncRegistry(id), []);
}

export function useInstallEntry() {
  return useCallback(async (id: string) => {
    store.installEntry(id);
  }, []);
}

export function useReinstallEntry() {
  // Reinstall re-pulls onto the agents (live-backend concept); re-mark installed in mock.
  return useCallback(async (id: string) => {
    store.installEntry(id);
    return { ok: true as const, imageId: id, dockerImage: '' };
  }, []);
}

export function useUninstallEntry() {
  return useCallback(async (id: string) => {
    store.deleteImage(id);
    return { ok: true as const, hostImageRemoved: true, sharedWithOtherImages: false };
  }, []);
}

/** Mock tariff budget — a monthly "Standard" plan with ~12h left, for the chip. */
export function useMyTariff(): import('@/lib/api/endpoints').ApiMyTariff | null {
  return {
    tariffId: 'mock-standard',
    name: 'Standard',
    period: 'MONTH',
    budgetMinutes: 1200,
    maxSessionMinutes: 120,
    maxConcurrent: 3,
    assignmentId: 'mock',
    remainingSeconds: 742 * 60,
  };
}

// ── Self-service account (isolated mock mini-store) ───────────────────────────
type MockAccount = import('@/lib/api/endpoints').ApiAccount;
let mockAccount: MockAccount = {
  id: 'mock-user',
  email: 'user@asha.local',
  username: 'user',
  displayName: 'Sam Meridian',
  avatarUrl: null,
  status: 'ACTIVE',
  isSystemAdmin: false,
  locale: 'en',
  lastLoginAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  isLocalAccount: true,
  hasPassword: true,
  twoFactorEnabled: false,
  groups: ['All Users'],
  // Mock mode runs in `live` notice mode: the banner shows on every session, so
  // nothing to acknowledge and the sign-in dialog never appears.
  observationDisclosure: { required: false, version: 1 },
};
const acctListeners = new Set<() => void>();
const acctStore = {
  subscribe(fn: () => void) {
    acctListeners.add(fn);
    return () => acctListeners.delete(fn);
  },
  snapshot: () => mockAccount,
  emit() {
    for (const l of acctListeners) l();
  },
};

export function useAccount(): MockAccount | null {
  return useSyncExternalStore(acctStore.subscribe, acctStore.snapshot, acctStore.snapshot);
}

export function useUpdateAccount() {
  return useCallback(async (input: import('@/lib/api/endpoints').UpdateAccountInput) => {
    mockAccount = {
      ...mockAccount,
      ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
      ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      ...(input.email !== undefined ? { email: input.email.toLowerCase() } : {}),
    };
    acctStore.emit();
    return mockAccount;
  }, []);
}

export function useChangePassword() {
  return useCallback(async (_input: { currentPassword?: string; newPassword: string }) => {
    mockAccount = { ...mockAccount, hasPassword: true };
    acctStore.emit();
    return { ok: true as const };
  }, []);
}

export function useAcknowledgeObservation() {
  return useCallback(async (version: number) => {
    mockAccount = { ...mockAccount, observationDisclosure: { required: false, version } };
    acctStore.emit();
    return { ok: true as const, version };
  }, []);
}
