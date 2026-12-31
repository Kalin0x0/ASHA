'use client';

import { apiFetch } from './api/client';
import type { HistoryRow } from './types';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import * as api from '@/lib/api/endpoints';
import type { ApiGroup, MonitoringFilter, MonitoringRange, MonitoringState, RdpFileOptions } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { useAuth } from '@/lib/api/auth-context';
import { getAuth, holdsPermission, setUser } from '@/lib/api/auth-store';
import { deriveDashboard, mapAgent, mapSession, mapUser, mapWorkspace, toMap } from '@/lib/api/map';
import type { ObservationSample } from '@/lib/observation';
import { downloadRdpFile } from '@/lib/rdp';
import { formatRelativeTime } from '@/lib/utils';
import type { ActivityItem, Agent, BugFixRow, BugReportInput, BugReportRow, BugResolveInput, BugStats, BugStatus, CreateFeedbackInput, CreateUserInput, CreateWorkspaceInput, FeedbackItem, MaintenanceRunRow, MaintenanceTaskInput, MaintenanceTaskRow, ManagedImage, RecordingRow, ServerOption, SessionRow, UpdateFeedbackInput, UpdateWorkspaceInput, UserRow, Workspace, Zone } from '@/lib/types';

/** A person's standing on one workspace: an explicit yes, an explicit no, or "ask their groups". */
type WorkspaceAccessState = 'granted' | 'blocked' | 'inherit';

const SESSIONS_KEY = ['sessions'] as const;
const WORKSPACES_KEY = ['workspaces'] as const;
const AGENTS_KEY = ['agents'] as const;
const ZONES_KEY = ['zones'] as const;
const USERS_KEY = ['users'] as const;

// ── Base queries (shared + cached; joins compose them) ───────────────────────

/**
 * The viewers and the portal share these joins with the admin pages. Asked for
 * regardless, the org-wide lists were polled by every open desktop around the
 * clock and refused each time: a third of all requests on a small installation.
 */
function useMayRead(permission: string): boolean {
  return holdsPermission(useAuth().user, permission);
}

function useSessionsQuery() {
  const enabled = useMayRead('SESSION_VIEW_ANY');
  return useQuery({ queryKey: SESSIONS_KEY, queryFn: api.getSessions, refetchInterval: 8_000, enabled });
}
function useWorkspacesQuery() {
  return useQuery({ queryKey: WORKSPACES_KEY, queryFn: api.getWorkspaces });
}
function useAgentsQuery() {
  const enabled = useMayRead('AGENT_VIEW');
  return useQuery({ queryKey: AGENTS_KEY, queryFn: api.getAgents, refetchInterval: 12_000, enabled });
}
function useZonesQuery() {
  const enabled = useMayRead('ZONE_MANAGE');
  return useQuery({ queryKey: ZONES_KEY, queryFn: api.getZones, enabled });
}
function useUsersQuery() {
  const enabled = useMayRead('USER_VIEW');
  return useQuery({ queryKey: USERS_KEY, queryFn: api.getUsers, enabled });
}

// ── Public hooks (match the mock signatures) ─────────────────────────────────

export function useSessions(): SessionRow[] {
  const sessions = useSessionsQuery().data;
  const users = useUsersQuery().data;
  const zones = useZonesQuery().data;
  const agents = useAgentsQuery().data;
  const workspaces = useWorkspacesQuery().data;
  return useMemo(() => {
    if (!sessions) return [];
    const lk = {
      users: toMap(users ?? []),
      zones: toMap(zones ?? []),
      agents: toMap(agents ?? []),
      workspaces: toMap(workspaces ?? []),
    };
    return sessions.map((s) => mapSession(s, lk));
  }, [sessions, users, zones, agents, workspaces]);
}

/**
 * The signed-in user's OWN sessions (server-scoped `/sessions/mine`) — the
 * isolated portal list. Maps with empty lookups: a normal user needn't (and
 * can't) call the admin users/zones/agents endpoints, and mapSession falls back
 * to the session payload's own fields (workspaceName, userId, zoneId, …).
 */
export function useOwnSessions(): SessionRow[] {
  const { data } = useQuery({ queryKey: ['sessions', 'mine'], queryFn: api.getMySessions, refetchInterval: 8_000 });
  return useMemo(() => {
    const empty = { users: toMap([]), zones: toMap([]), agents: toMap([]), workspaces: toMap([]) };
    return (data ?? []).map((s) => mapSession(s, empty));
  }, [data]);
}

export function useSession(id: string): SessionRow | undefined {
  const users = useUsersQuery().data;
  const zones = useZonesQuery().data;
  const agents = useAgentsQuery().data;
  const workspaces = useWorkspacesQuery().data;
  const { data } = useQuery({
    queryKey: ['session', id],
    queryFn: () => api.getSession(id),
    enabled: Boolean(id),
    // Poll fast while provisioning, slow once the stream is live.
    refetchInterval: (q) => (q.state.data?.status === 'RUNNING' ? 15_000 : 4_000),
  });
  return useMemo(() => {
    if (!data) return undefined;
    const lk = {
      users: toMap(users ?? []),
      zones: toMap(zones ?? []),
      agents: toMap(agents ?? []),
      workspaces: toMap(workspaces ?? []),
    };
    return mapSession(data, lk);
  }, [data, users, zones, agents, workspaces]);
}

const OBSERVATIONS_KEY = ['sessions', 'observations'] as const;

/**
 * Everything the API is currently holding for the wall. The socket delivers new
 * frames as they land; this poll seeds the first paint and is what keeps the
 * tiles filled if the socket never connects.
 */
export function useObservations(): ObservationSample[] {
  const { data } = useQuery({
    queryKey: OBSERVATIONS_KEY,
    queryFn: api.getObservations,
    refetchInterval: 8_000,
  });
  return useMemo(() => data?.items ?? [], [data]);
}

/**
 * Open or renew one hold on a session's observation window. Resolves with the
 * watch token — freshly minted on every call, so a viewer that keeps renewing
 * always has one it can still open a stream with — and with whether this
 * session can be captured at all, so the caller can tell a refusal (org policy,
 * missing permission) from a session that simply has no frame yet.
 *
 * `windowId` names which of the caller's holds this is; each surface passes its
 * own so one closing does not release another's.
 */
export function useStartObservation() {
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, body, windowId }: { id: string; body: api.StartObservationInput; windowId?: string }) =>
      api.startObservation(id, body, windowId),
  });
  return useCallback(
    (id: string, body: api.StartObservationInput, windowId?: string): Promise<api.ApiObservationWindow> =>
      mutateAsync({ id, body, windowId }),
    [mutateAsync],
  );
}

export function useStopObservation() {
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, windowId }: { id: string; windowId?: string }) => api.stopObservation(id, windowId),
  });
  return useCallback(
    async (id: string, windowId?: string) => {
      await mutateAsync({ id, windowId });
    },
    [mutateAsync],
  );
}

export function useAgents(): Agent[] {
  const { data } = useAgentsQuery();
  return useMemo(() => (data ?? []).map(mapAgent), [data]);
}

export function useWorkspaces(): Workspace[] {
  const { data } = useWorkspacesQuery();
  const sessions = useSessionsQuery().data;
  return useMemo(() => {
    const active = new Map<string, number>();
    for (const s of sessions ?? []) {
      // Unclaimed pre-warmed pool sessions aren't user activity — don't count them.
      if (!s.userId && s.stagingId) continue;
      if (s.status === 'RUNNING' || s.status === 'DEGRADED') {
        active.set(s.workspaceId, (active.get(s.workspaceId) ?? 0) + 1);
      }
    }
    return (data ?? []).map((w) => mapWorkspace(w, active.get(w.id) ?? 0));
  }, [data, sessions]);
}

export function useWorkspace(id: string): Workspace | undefined {
  return useWorkspaces().find((w) => w.id === id);
}

const LAUNCHABLE_WORKSPACES_KEY = ['workspaces', 'launchable'] as const;
const GROUPS_KEY = ['groups'] as const;

/** Only the workspaces the CURRENT user may launch (server-side access filter). */
export function useLaunchableWorkspaces(): Workspace[] {
  const { data } = useQuery({ queryKey: LAUNCHABLE_WORKSPACES_KEY, queryFn: api.getLaunchableWorkspaces });
  const sessions = useSessionsQuery().data;
  return useMemo(() => {
    const active = new Map<string, number>();
    for (const s of sessions ?? []) {
      // Unclaimed pre-warmed pool sessions aren't user activity — don't count them.
      if (!s.userId && s.stagingId) continue;
      if (s.status === 'RUNNING' || s.status === 'DEGRADED') {
        active.set(s.workspaceId, (active.get(s.workspaceId) ?? 0) + 1);
      }
    }
    return (data ?? []).map((w) => mapWorkspace(w, active.get(w.id) ?? 0));
  }, [data, sessions]);
}

export function useGroups(): ApiGroup[] {
  const { data } = useQuery({ queryKey: GROUPS_KEY, queryFn: api.getGroups });
  return data ?? [];
}

export function useSetWorkspaceAssignments() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, userIds, groupIds }: { id: string; userIds: string[]; groupIds: string[] }) =>
      api.setWorkspaceAssignments(id, { userIds, groupIds }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
      void qc.invalidateQueries({ queryKey: LAUNCHABLE_WORKSPACES_KEY });
    },
  });
  return useCallback(
    (id: string, userIds: string[], groupIds: string[]) => mutateAsync({ id, userIds, groupIds }),
    [mutateAsync],
  );
}

export function useZones(): Zone[] {
  const zones = useZonesQuery().data;
  const agents = useAgentsQuery().data;
  const sessions = useSessionsQuery().data;
  return useMemo(() => {
    return (zones ?? []).map((z) => {
      const zoneAgents = (agents ?? []).filter((a) => a.zoneId === z.id);
      const online = zoneAgents.filter((a) => a.status === 'ONLINE').length;
      const zoneSessions = (sessions ?? []).filter(
        (s) => s.zoneId === z.id && (s.status === 'RUNNING' || s.status === 'DEGRADED'),
      ).length;
      const status: Zone['status'] =
        zoneAgents.length === 0 ? 'offline' : online === 0 ? 'degraded' : 'healthy';
      return {
        id: z.id,
        name: z.name,
        region: z.region ?? '—',
        agents: zoneAgents.length,
        sessions: zoneSessions,
        status,
      };
    });
  }, [zones, agents, sessions]);
}

export function useUsers(): UserRow[] {
  const { data } = useUsersQuery();
  return useMemo(() => (data ?? []).map(mapUser), [data]);
}

export function useServers(): ServerOption[] {
  const { data } = useQuery({ queryKey: ['servers'], queryFn: api.getServers });
  return useMemo(
    () =>
      (data ?? []).map((s) => ({
        id: s.id,
        hostname: s.hostname,
        connectionType: (s.connectionType as ServerOption['connectionType']) ?? 'RDP',
        zoneName: s.zone?.name ?? '—',
      })),
    [data],
  );
}

export function useCreateUser() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.createUser,
    onSuccess: () => qc.invalidateQueries({ queryKey: USERS_KEY }),
  });
  return useCallback(
    async (input: CreateUserInput): Promise<UserRow> => mapUser(await mutateAsync(input)),
    [mutateAsync],
  );
}

/** Patch a user (status, license expiry, profile). Used by license renew/deactivate. */
export function useUpdateUser() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof api.updateUser>[1] }) =>
      api.updateUser(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: USERS_KEY }),
  });
  return useCallback(
    async (id: string, patch: Parameters<typeof api.updateUser>[1]): Promise<UserRow> =>
      mapUser(await mutateAsync({ id, patch })),
    [mutateAsync],
  );
}

export function useDeleteUser() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: (id: string) => api.deleteUser(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: USERS_KEY }),
  });
  return useCallback(async (id: string): Promise<void> => {
    await mutateAsync(id);
  }, [mutateAsync]);
}

export function useResetUserTwoFactor() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: (id: string) => api.resetUserTwoFactor(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: USERS_KEY }),
  });
  return useCallback(async (id: string): Promise<void> => {
    await mutateAsync(id);
  }, [mutateAsync]);
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: (input: CreateWorkspaceInput) =>
      api.createWorkspace({
        name:
          input.name?.trim() ||
          input.friendlyName
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') ||
          'workspace',
        friendlyName: input.friendlyName.trim(),
        description: input.description?.trim() || undefined,
        iconUrl: input.iconUrl?.trim() || undefined,
        // Placement: without these the API defaults type=CONTAINER and ignores
        // the bound server, so a SERVER/RDP workspace would launch a container.
        type: input.type,
        serverId: input.serverId?.trim() || undefined,
        zoneId: input.zoneId?.trim() || undefined,
        categories: input.category?.trim() ? [input.category.trim()] : [],
        coresLimit: input.cores,
        memLimitMb: input.memMb,
        gpuCount: input.gpu,
        dockerImage: input.dockerImage?.trim() || undefined,
        enabled: input.enabled,
        dlp: input.dlp,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: WORKSPACES_KEY }),
  });
  return useCallback(
    async (input: CreateWorkspaceInput): Promise<Workspace> => mapWorkspace(await mutateAsync(input)),
    [mutateAsync],
  );
}

export function useUpdateWorkspace() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: UpdateWorkspaceInput }) =>
      api.updateWorkspace(id, {
        friendlyName: patch.friendlyName?.trim(),
        description: patch.description?.trim(),
        iconUrl: patch.iconUrl?.trim(),
        // Allow re-binding placement on edit (e.g. fix a CONTAINER → SERVER/RDP).
        type: patch.type,
        serverId: patch.serverId?.trim() || undefined,
        zoneId: patch.zoneId?.trim() || undefined,
        categories: patch.category?.trim() ? [patch.category.trim()] : undefined,
        coresLimit: patch.cores,
        memLimitMb: patch.memMb,
        gpuCount: patch.gpu,
        enabled: patch.enabled,
        dlp: patch.dlp,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: WORKSPACES_KEY }),
  });
  return useCallback(
    async (id: string, patch: UpdateWorkspaceInput) => {
      await mutateAsync({ id, patch });
    },
    [mutateAsync],
  );
}

export function useDeleteWorkspace() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.deleteWorkspace,
    onSuccess: () => qc.invalidateQueries({ queryKey: WORKSPACES_KEY }),
  });
  return useCallback(
    async (id: string) => {
      await mutateAsync(id);
    },
    [mutateAsync],
  );
}

/** `throughAsha`: the file opens a session of its own and works from anywhere. False if that did not start. */
export function useDownloadRdp() {
  const launch = useLaunchSession();
  return useCallback(
    async (workspace: Workspace, opts: RdpFileOptions = {}, throughAsha = false): Promise<boolean> => {
      if (!workspace.serverId) throw new Error('This workspace has no bound RDP server');
      let file: api.ApiRdpFile;
      if (throughAsha) {
        const session = await launch(workspace.id);
        if (!session) return false;
        file = await api.createSessionRdpFile(session.id, opts);
      } else {
        file = await api.getServerRdpFile(workspace.serverId, opts);
      }
      downloadRdpFile(file.filename, file.content);
      return true;
    },
    [launch],
  );
}

/** Off until an administrator turns it on. */
export function useNativeClient(wanted = true): boolean {
  const { data } = useQuery({ queryKey: ['native-client'], queryFn: api.getNativeClient, enabled: wanted });
  return data?.enabled ?? false;
}

export function useNativeTicket() {
  return useCallback((sessionId: string) => api.createNativeTicket(sessionId), []);
}

const FEEDBACK_KEY = ['feedback'] as const;

export function useFeedback(status?: string): FeedbackItem[] {
  const { data } = useQuery({
    queryKey: [...FEEDBACK_KEY, status ?? 'all'],
    queryFn: () => api.getFeedback(status),
  });
  return useMemo(
    () =>
      (data ?? []).map((f) => ({
        id: f.id,
        userId: f.userId,
        kind: f.kind,
        message: f.message,
        pageUrl: f.pageUrl,
        screenshot: f.screenshot,
        status: f.status,
        notes: Array.isArray(f.notes) ? f.notes : [],
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
      })),
    [data],
  );
}

export function useCreateFeedback() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.createFeedback,
    onSuccess: () => qc.invalidateQueries({ queryKey: FEEDBACK_KEY }),
  });
  return useCallback(async (input: CreateFeedbackInput) => mutateAsync(input), [mutateAsync]);
}

export function useUpdateFeedback() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: UpdateFeedbackInput }) =>
      api.updateFeedback(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: FEEDBACK_KEY }),
  });
  return useCallback(
    async (id: string, patch: UpdateFeedbackInput) => {
      await mutateAsync({ id, patch });
    },
    [mutateAsync],
  );
}

/** Permanently delete a feedback item (admin triage). */
export function useDeleteFeedback() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.deleteFeedback,
    onSuccess: () => qc.invalidateQueries({ queryKey: FEEDBACK_KEY }),
  });
  return useCallback(
    async (id: string) => {
      await mutateAsync(id);
    },
    [mutateAsync],
  );
}

// ── Maintenance / automation scheduler ───────────────────────────────────────

const MAINTENANCE_KEY = ['maintenance'] as const;

export function useMaintenanceTasks(): MaintenanceTaskRow[] {
  const { data } = useQuery({
    queryKey: MAINTENANCE_KEY,
    queryFn: api.getMaintenanceTasks,
    refetchInterval: 15_000,
  });
  return data ?? [];
}

export function useMaintenanceRuns(id: string): MaintenanceRunRow[] {
  const { data } = useQuery({
    queryKey: [...MAINTENANCE_KEY, id, 'runs'],
    queryFn: () => api.getMaintenanceRuns(id),
    enabled: Boolean(id),
    refetchInterval: 10_000,
  });
  return data ?? [];
}

export function useCreateMaintenanceTask() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.createMaintenanceTask,
    onSuccess: () => qc.invalidateQueries({ queryKey: MAINTENANCE_KEY }),
  });
  return useCallback((input: MaintenanceTaskInput) => mutateAsync(input), [mutateAsync]);
}

export function useUpdateMaintenanceTask() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<MaintenanceTaskInput> }) =>
      api.updateMaintenanceTask(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: MAINTENANCE_KEY }),
  });
  return useCallback(
    (id: string, patch: Partial<MaintenanceTaskInput>) => mutateAsync({ id, patch }),
    [mutateAsync],
  );
}

export function useDeleteMaintenanceTask() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.deleteMaintenanceTask,
    onSuccess: () => qc.invalidateQueries({ queryKey: MAINTENANCE_KEY }),
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

export function useRunMaintenanceTask() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.runMaintenanceTask,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MAINTENANCE_KEY });
    },
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

const REGISTRIES_KEY = ['registries'] as const;
const MARKETPLACE_KEY = ['marketplace'] as const;

export function useRegistries() {
  const { data } = useQuery({ queryKey: REGISTRIES_KEY, queryFn: api.getRegistries });
  return data ?? [];
}

export function useMarketplace() {
  const { data } = useQuery({ queryKey: MARKETPLACE_KEY, queryFn: () => api.getMarketplace() });
  return data ?? [];
}

export function useAddRegistry() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: (input: { name: string; url: string }) => api.createRegistry(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: REGISTRIES_KEY });
      qc.invalidateQueries({ queryKey: MARKETPLACE_KEY });
    },
  });
  return useCallback(async (input: { name: string; url: string }) => mutateAsync(input), [mutateAsync]);
}

export function useDeleteRegistry() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.deleteRegistry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: REGISTRIES_KEY });
      qc.invalidateQueries({ queryKey: MARKETPLACE_KEY });
    },
  });
  return useCallback(
    async (id: string) => {
      await mutateAsync(id);
    },
    [mutateAsync],
  );
}

export function useSyncRegistry() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.syncRegistry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: REGISTRIES_KEY });
      qc.invalidateQueries({ queryKey: MARKETPLACE_KEY });
    },
  });
  return useCallback(async (id: string) => mutateAsync(id), [mutateAsync]);
}

export function useInstallEntry() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: (id: string) => api.installMarketplaceEntry(id, true),
    onSuccess: () => qc.invalidateQueries({ queryKey: MARKETPLACE_KEY }),
  });
  return useCallback(
    async (id: string) => {
      await mutateAsync(id);
    },
    [mutateAsync],
  );
}

export function useReinstallEntry() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.reinstallMarketplaceEntry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: MARKETPLACE_KEY });
      qc.invalidateQueries({ queryKey: ['images'] });
      qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
    },
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

export function useUninstallEntry() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.uninstallMarketplaceEntry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: MARKETPLACE_KEY });
      qc.invalidateQueries({ queryKey: ['images'] });
      qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
    },
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

export function useDashboard() {
  const sessions = useSessions();
  const agents = useAgents();
  return useMemo(() => deriveDashboard(sessions, agents), [sessions, agents]);
}

export function useMonitoring(range: MonitoringRange, filter: MonitoringFilter = {}): MonitoringState {
  const { zoneId, agentId } = filter;
  const q = useQuery({
    queryKey: ['monitoring', range, zoneId ?? null, agentId ?? null],
    queryFn: () => api.getMonitoring(range, { zoneId, agentId }),
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
    retry: (count, err) => !(err instanceof ApiError && err.status === 403) && count < 1,
  });
  const { refetch } = q;
  return {
    data: q.data,
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    isError: q.isError,
    forbidden: q.error instanceof ApiError && q.error.status === 403,
    updatedAt: q.dataUpdatedAt,
    refetch: useCallback(() => void refetch(), [refetch]),
  };
}

const ACTIVITY_MESSAGE: Record<string, string> = {
  'session.create': 'launched a workspace',
  'session.terminate': 'terminated a session',
  'session.delete': 'terminated a session',
  'session.pause': 'paused a session',
  'session.resume': 'resumed a session',
  'server.connect': 'connected to a server',
  'server.rdp-file': 'downloaded an RDP file',
  'session.native_connect': 'connected with the Windows app',
  'session.file_upload': 'uploaded a file to a desktop',
  'session.file_download': 'downloaded a file from a desktop',
  'registry.sync': 'synced a registry',
  'image.promote': 'pinned an image digest',
  'image.pull_policy': 'changed an image pull policy',
  'feedback.create': 'filed feedback',
  'feedback.update': 'updated a feedback report',
  'user.create': 'created a user',
  'workspace.create': 'created a workspace',
  'workspace.update': 'updated a workspace',
  'workspace.delete': 'deleted a workspace',
};

function activityKind(action: string): ActivityItem['kind'] {
  if (action.startsWith('session') || action.startsWith('server.connect')) return 'session';
  if (action.startsWith('agent')) return 'agent';
  if (action.startsWith('auth') || action.includes('login') || action.startsWith('user')) return 'auth';
  return 'admin';
}

export function useActivity(): ActivityItem[] {
  // Recent audit-log entries drive the live activity feed.
  const { data } = useQuery({
    queryKey: ['audit-log', 'activity'],
    queryFn: () => api.getAuditLog(25),
    refetchInterval: 20_000,
  });
  const users = useUsersQuery().data;
  return useMemo(() => {
    const byId = new Map((users ?? []).map((u) => [u.id, u.displayName || u.username || u.email] as const));
    return (data ?? []).map((e) => ({
      id: e.id,
      kind: activityKind(e.action),
      actor: e.actorUserId ? byId.get(e.actorUserId) ?? 'A user' : 'System',
      message: ACTIVITY_MESSAGE[e.action] ?? e.action.replace(/[._]/g, ' '),
      at: formatRelativeTime(e.createdAt),
    }));
  }, [data, users]);
}

export function useImages(): ManagedImage[] {
  const { data } = useQuery({ queryKey: ['images'], queryFn: api.getImages });
  return useMemo(
    () =>
      (data ?? []).map((i) => ({
        id: i.id,
        name: i.name,
        friendlyName: i.friendlyName,
        dockerImage: i.dockerImage,
        protocol: i.protocol,
        digest: i.digest,
        pullPolicy: i.pullPolicy,
        createdAt: i.createdAt,
        workspaces: i.workspaces.map((w) => ({
          id: w.id,
          friendlyName: w.friendlyName,
          cores: w.coresLimit,
          memMb: w.memLimitMb,
          gpu: w.gpuCount,
        })),
      })),
    [data],
  );
}

export function useDeleteImage() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.deleteImageEntry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['images'] });
      qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
      qc.invalidateQueries({ queryKey: ['marketplace'] });
    },
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

export function useReinstallImage() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.reinstallImageEntry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['images'] });
      qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
      qc.invalidateQueries({ queryKey: ['marketplace'] });
    },
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

export function useSetImagePullPolicy() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, policy }: { id: string; policy: ManagedImage['pullPolicy'] }) =>
      api.setImagePullPolicy(id, policy),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['images'] }),
  });
  return useCallback(
    async (id: string, policy: ManagedImage['pullPolicy']) => {
      await mutateAsync({ id, policy });
    },
    [mutateAsync],
  );
}

export function useSessionHistory() {
  const {data} = useQuery({queryKey:['sessions','history'],queryFn:()=>apiFetch<HistoryRow[]>('/sessions/history')});
  return data ?? [];
}

export function useRecordings(): RecordingRow[] {
  const { data } = useQuery({ queryKey: ['recordings'], queryFn: api.getRecordings, refetchInterval: 15_000 });
  return useMemo(
    () =>
      (data ?? []).map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        workspaceName: r.session?.workspaceName || 'ID · ' + r.sessionId,
        user: r.session?.user?.displayName || r.session?.user?.username || '—',
        protocol: r.protocol,
        status: r.status,
        sizeMb: Math.round(Number(r.bytes) / (1024 * 1024)),
        durationSec: r.durationSec,
        startedAt: r.startedAt,
      })),
    [data],
  );
}

// ── Bug reports + fix memory ──────────────────────────────────────────────────

const BUGS_KEY = ['bug-reports'] as const;
const BUG_FIXES_KEY = ['bug-fixes'] as const;
const BUG_STATS_KEY = ['bug-stats'] as const;

export function useBugReports(): BugReportRow[] {
  const { data } = useQuery({ queryKey: BUGS_KEY, queryFn: () => api.getBugReports(), refetchInterval: 15_000 });
  return data ?? [];
}

export function useBugReport(id: string): BugReportRow | undefined {
  const { data } = useQuery({
    queryKey: ['bug-report', id],
    queryFn: () => api.getBugReport(id),
    enabled: Boolean(id),
  });
  return data ?? undefined;
}

export function useBugFixes(): BugFixRow[] {
  const { data } = useQuery({ queryKey: BUG_FIXES_KEY, queryFn: () => api.getBugKnowledge() });
  return data ?? [];
}

export function useBugStats(): BugStats {
  const { data } = useQuery({ queryKey: BUG_STATS_KEY, queryFn: api.getBugStats, refetchInterval: 15_000 });
  return data ?? { open: 0, critical: 0, automatic: 0, resolved: 0, knowledgeEntries: 0 };
}

function useInvalidateBugs() {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: BUGS_KEY });
    void qc.invalidateQueries({ queryKey: BUG_FIXES_KEY });
    void qc.invalidateQueries({ queryKey: BUG_STATS_KEY });
  }, [qc]);
}

export function useSubmitBug() {
  const invalidate = useInvalidateBugs();
  const { mutateAsync } = useMutation({ mutationFn: api.submitBugReport, onSuccess: invalidate });
  return useCallback(async (input: BugReportInput) => {
    await mutateAsync(input);
  }, [mutateAsync]);
}

export function useUpdateBug() {
  const invalidate = useInvalidateBugs();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { status?: BugStatus; severity?: BugReportInput['severity'] } }) =>
      api.updateBugReport(id, patch),
    onSuccess: invalidate,
  });
  return useCallback(
    async (id: string, patch: { status?: BugStatus; severity?: BugReportInput['severity'] }) => {
      await mutateAsync({ id, patch });
    },
    [mutateAsync],
  );
}

export function useResolveBug() {
  const invalidate = useInvalidateBugs();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, input }: { id: string; input: BugResolveInput }) => api.resolveBugReport(id, input),
    onSuccess: invalidate,
  });
  return useCallback(async (id: string, input: BugResolveInput) => {
    await mutateAsync({ id, input });
  }, [mutateAsync]);
}

/** Permanently delete a bug report (admin triage). */
export function useDeleteBug() {
  const invalidate = useInvalidateBugs();
  const { mutateAsync } = useMutation({ mutationFn: api.deleteBugReport, onSuccess: invalidate });
  return useCallback(async (id: string) => {
    await mutateAsync(id);
  }, [mutateAsync]);
}

/**
 * Ending a session RETURNS A PROMISE so callers can tell success from failure.
 * It used to be fire-and-forget `mutate`, and every caller toasted "session
 * ended" the moment it was called — so a 403/500 looked exactly like success,
 * the row stayed on screen, and the End button appeared to do nothing.
 */
export function useTerminateSession() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.terminateSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
  return useCallback(async (id: string) => mutateAsync(id), [mutateAsync]);
}

/**
 * Whether the org runs deny-by-default (a user sees ONLY what is granted to
 * them) or the legacy open model (an ungranted workspace is visible to
 * everyone). Absent ⇒ ON, matching the server's own reading of the setting;
 * getting this backwards would make the assignments screen label workspaces
 * nobody is granted as "nobody has this" when in fact everybody does.
 */
export function useIsolationDenyByDefault(): boolean {
  const { data } = useQuery({ queryKey: ['settings', 'general'], queryFn: api.getGeneralSettings });
  const row = data?.find((s) => s.key === 'isolation.denyByDefault');
  return row?.valueJson !== false;
}

/**
 * Toggle ONE person's or ONE group's access to a workspace. Single-pair on the
 * wire so the assignments screen can flip a row without resending the roster.
 */
export function useSetWorkspaceUserAccess() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, userId, state }: { id: string; userId: string; state: WorkspaceAccessState }) =>
      api.setWorkspaceUserAccess(id, userId, state),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
      void qc.invalidateQueries({ queryKey: LAUNCHABLE_WORKSPACES_KEY });
    },
  });
  return useCallback(
    (id: string, userId: string, state: WorkspaceAccessState) => mutateAsync({ id, userId, state }),
    [mutateAsync],
  );
}

export function useSetWorkspaceGroupAccess() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: ({ id, groupId, granted }: { id: string; groupId: string; granted: boolean }) =>
      api.setWorkspaceGroupAccess(id, groupId, granted),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: WORKSPACES_KEY });
      void qc.invalidateQueries({ queryKey: LAUNCHABLE_WORKSPACES_KEY });
    },
  });
  return useCallback(
    (id: string, groupId: string, granted: boolean) => mutateAsync({ id, groupId, granted }),
    [mutateAsync],
  );
}

export function usePauseSession() {
  const qc = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: api.pauseSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
  return useCallback((id: string) => mutate(id), [mutate]);
}

export function useResumeSession() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.resumeSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
  return useCallback((id: string) => mutateAsync(id), [mutateAsync]);
}

export function useLaunchSession() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.createSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });
  return useCallback(
    async (workspaceId: string): Promise<SessionRow | null> => {
      try {
        const s = await mutateAsync(workspaceId);
        return mapSession(s, {
          users: new Map(),
          zones: new Map(),
          agents: new Map(),
          workspaces: new Map(),
        });
      } catch {
        return null;
      }
    },
    [mutateAsync],
  );
}

/** The signed-in user's own tariff budget (null = unlimited / no tariff). */
export function useMyTariff(): api.ApiMyTariff | null {
  const { data } = useQuery({ queryKey: ['tariff', 'me'], queryFn: api.getMyTariff, refetchInterval: 30_000 });
  return data ?? null;
}

// ── Self-service account ──────────────────────────────────────────────────────
const ACCOUNT_KEY = ['account'] as const;

export function useAccount(): api.ApiAccount | null {
  const { data } = useQuery({ queryKey: ACCOUNT_KEY, queryFn: api.getAccount });
  return data ?? null;
}

export function useUpdateAccount() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.updateAccount,
    onSuccess: (acct) => {
      qc.invalidateQueries({ queryKey: ACCOUNT_KEY });
      // Reflect avatar / name changes in the shared auth user immediately.
      const current = getAuth().user;
      if (current) setUser({ ...current, displayName: acct.displayName, avatarUrl: acct.avatarUrl, locale: acct.locale, email: acct.email });
    },
  });
  return useCallback((input: api.UpdateAccountInput) => mutateAsync(input), [mutateAsync]);
}

/** Record that the signed-in user accepted the live-observation disclosure. */
export function useAcknowledgeObservation() {
  const qc = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationFn: api.acknowledgeObservationDisclosure,
    onSuccess: () => qc.invalidateQueries({ queryKey: ACCOUNT_KEY }),
  });
  return useCallback((version: number) => mutateAsync(version), [mutateAsync]);
}

export function useChangePassword() {
  return useCallback((input: { currentPassword?: string; newPassword: string }) => api.changePassword(input), []);
}
