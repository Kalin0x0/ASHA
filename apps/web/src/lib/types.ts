export type SessionStatus =
  | 'REQUESTED'
  | 'SCHEDULED'
  | 'PROVISIONING'
  | 'RUNNING'
  | 'DEGRADED'
  | 'PAUSED'
  | 'TERMINATING'
  | 'DESTROYED'
  | 'ERROR';

/**
 * Session statuses that count as alive in the UI. Three components each had
 * their own copy, and the portal's two lists omitted REQUESTED — so a session
 * was invisible between clicking launch and the scheduler picking it up, which
 * reads as "nothing happened". Mirrors ACTIVE_SESSION_STATUSES in @asha/contracts.
 */
export const ACTIVE_SESSION_STATUSES: SessionStatus[] = [
  'REQUESTED',
  'SCHEDULED',
  'PROVISIONING',
  'RUNNING',
  'DEGRADED',
  'PAUSED',
];

/**
 * Statuses the portal LISTS. Superset of the active ones: a session that failed
 * still belongs on screen, because otherwise the user has no card and therefore
 * no End button for it — the row is invisible while its connection can still be
 * live, which is exactly what "I can't close it" looks like. ERROR must NOT be
 * in ACTIVE_SESSION_STATUSES though: that set drives licence seats and tariff
 * budget, and a failed session must not be billed.
 */
export const VISIBLE_SESSION_STATUSES: SessionStatus[] = [...ACTIVE_SESSION_STATUSES, 'ERROR'];

export type AgentStatus = 'ONLINE' | 'OFFLINE' | 'DRAINING' | 'UNHEALTHY';

export type WorkspaceType = 'CONTAINER' | 'SERVER' | 'REMOTE_APP' | 'VM' | 'LINK';

/** A registered RDP/VNC/SSH machine the create dialog can bind a workspace to. */
export interface ServerOption {
  id: string;
  hostname: string;
  connectionType: 'RDP' | 'VNC' | 'SSH';
  zoneName: string;
}

export interface UpdateWorkspaceInput {
  friendlyName?: string;
  description?: string;
  category?: string;
  iconUrl?: string;
  type?: WorkspaceType;
  serverId?: string;
  zoneId?: string;
  cores?: number;
  memMb?: number;
  gpu?: number;
  enabled?: boolean;
  /** The whole data-loss policy: the API replaces it as one value. */
  dlp?: Record<string, unknown>;
}

export interface Workspace {
  id: string;
  name: string;
  friendlyName: string;
  description: string;
  category: string;
  iconUrl?: string;
  cores: number;
  memMb: number;
  gpu: number;
  enabled: boolean;
  dockerImage: string;
  protocol: 'KASMVNC' | 'RDP' | 'VNC' | 'SSH';
  /** What the workspace runs on. */
  type: WorkspaceType;
  /** Data-loss policy; `uploads`/`downloads` false switch file transfer off. */
  dlp?: Record<string, unknown>;
  /** For server-backed workspaces: the bound machine's id (for the RDP-client download). */
  serverId?: string;
  /** For server-backed workspaces: the bound machine's hostname. */
  serverName?: string;
  /** Deployment zone name, when set (server zone or preferred zone). */
  zoneName?: string;
  activeSessions: number;
  /** Access grants — empty/undefined on BOTH ⇒ visible to everyone. */
  assignedGroupIds?: string[];
  assignedUserIds?: string[];
  /**
   * People explicitly BLOCKED, overriding any grant they'd inherit from a group.
   * Deliberately separate from `assignedUserIds`: a block is not a grant, and
   * folding the two together would make an ungranted workspace carrying a single
   * block look like it was assigned to the very person it excludes.
   */
  blockedUserIds?: string[];
}

export interface SessionRow {
  id: string;
  kasmId: string;
  user: { id: string; name: string; email: string };
  /** Unclaimed pre-warmed pool session (userId null + stagingId set). Absent = false. */
  staged?: boolean;
  workspaceName: string;
  workspaceIcon?: string;
  zone: string;
  agent: string;
  status: SessionStatus;
  cpuPct: number;
  memMb: number;
  memLimitMb: number;
  /**
   * Who measured cpuPct/memMb: the agent next to a container, or the hypervisor
   * under a fixed server. Absent = nothing measures this session, and the three
   * figures above are placeholders to show as unknown, not as zero.
   */
  usageSource?: 'agent' | 'hypervisor';
  /** False when the guest's memory can't be seen from outside (no balloon driver). */
  memKnown?: boolean;
  /** Runs on a fixed RDP/VNC/SSH server rather than in a container. */
  serverBacked?: boolean;
  serverId?: string;
  uptimeSec: number;
  createdAt: string;
  connectionType: string;
  /**
   * Public URL of the session's KasmVNC web client, embedded by the streaming
   * viewer. Populated once the session reaches RUNNING. Undefined while
   * provisioning, or in mock mode when no demo stream URL is configured.
   */
  connectionUrl?: string;
}

export interface Agent {
  id: string;
  hostname: string;
  zone: string;
  status: AgentStatus;
  version: string;
  cpuCores: number;
  cpuPct: number;
  memTotalMb: number;
  memUsedMb: number;
  gpuPct: number | null;
  sessions: number;
  maxSessions: number;
}

export interface Zone {
  id: string;
  name: string;
  region: string;
  agents: number;
  sessions: number;
  status: 'healthy' | 'degraded' | 'offline';
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  username: string;
  status: 'ACTIVE' | 'DISABLED' | 'INVITED' | 'LOCKED';
  isSystemAdmin: boolean;
  /** Group names, for display. */
  groups: string[];
  /** Group ids, so access can be attributed to the group that actually grants it. */
  groupIds: string[];
  twoFactor: boolean;
  lastLoginAt: string | null;
  /** License/access expiry (ISO). null = perpetual. */
  deactivatesAt: string | null;
}

export interface CreateUserInput {
  email: string;
  username?: string;
  displayName?: string;
  password?: string;
  isSystemAdmin?: boolean;
  locale?: string;
  /** License/access expiry (ISO). null/omitted = perpetual. */
  deactivatesAt?: string | null;
}

export interface CreateWorkspaceInput {
  friendlyName: string;
  name?: string;
  description?: string;
  iconUrl?: string;
  type?: WorkspaceType;
  category?: string;
  dockerImage?: string;
  serverId?: string;
  zoneId?: string;
  cores?: number;
  memMb?: number;
  gpu?: number;
  enabled?: boolean;
  dlp?: Record<string, unknown>;
}

export interface ActivityItem {
  id: string;
  kind: 'session' | 'auth' | 'admin' | 'agent' | 'alert';
  actor: string;
  message: string;
  at: string;
}

/** An installed image with its linked workspaces' resource limits (manageable). */
export interface ManagedImageWorkspace {
  id: string;
  friendlyName: string;
  cores: number | null;
  memMb: number | null;
  gpu: number;
}
export interface ManagedImage {
  id: string;
  name: string;
  friendlyName: string;
  dockerImage: string;
  protocol: string;
  digest: string | null;
  pullPolicy: 'ALWAYS' | 'IF_NOT_PRESENT' | 'NEVER';
  createdAt: string;
  workspaces: ManagedImageWorkspace[];
}

export interface ImageRow {
  id: string;
  fullImage: string;
  registry: string;
  name: string;
  tag: string;
  workspaces: string[];
  sizeMb: number;
  pulledAt: string;
  status: 'available' | 'pulling' | 'error';
}

export interface RecordingRow {
  id: string;
  sessionId: string;
  workspaceName: string;
  user: string;
  protocol: 'KASMVNC' | 'RDP' | 'VNC' | 'SSH';
  status: 'RECORDING' | 'FINALIZING' | 'AVAILABLE' | 'FAILED';
  sizeMb: number;
  durationSec: number;
  startedAt: string;
}

export type SessionEndReason = 'UNKNOWN' | 'USER' | 'TIMEOUT' | 'ADMIN' | 'ERROR';

export interface HistoryRow {
  id: string;
  user: { id: string; name: string; email: string };
  workspaceName: string;
  zone: string;
  agent: string;
  startedAt: string;
  endedAt: string;
  durationSec: number;
  endReason: SessionEndReason;
  connectionType: string;
}

// ── Bug reporting + fix memory ────────────────────────────────────────────────

export type BugSource = 'USER' | 'AUTOMATIC';
export type BugSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type BugStatus =
  | 'OPEN'
  | 'TRIAGED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'CLOSED'
  | 'WONT_FIX'
  | 'DUPLICATE';

export interface BugFixRow {
  id: string;
  title: string;
  rootCause: string;
  resolution: string;
  prevention: string | null;
  filesTouched: string[];
  commitRef: string | null;
  authoredBy: 'AI' | 'HUMAN';
  authorName: string | null;
  tags: string[];
  reusedCount: number;
  createdAt: string;
  /** How many reports reference this fix (live API only). */
  reportCount?: number;
}

export interface BugReportRow {
  id: string;
  source: BugSource;
  status: BugStatus;
  severity: BugSeverity;
  title: string;
  description: string;
  errorCode: string | null;
  errorName: string | null;
  stackTrace: string | null;
  component: string | null;
  route: string | null;
  httpStatus: number | null;
  reporterEmail: string | null;
  occurrences: number;
  createdAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  fix: BugFixRow | null;
  /** A prior fix matched by fingerprint — the "we've solved this before" signal. */
  knownFix?: BugFixRow | null;
}

export interface BugStats {
  open: number;
  critical: number;
  automatic: number;
  resolved: number;
  knowledgeEntries: number;
}

/** Payload a user submits from the report-a-bug dialog. */
export interface BugReportInput {
  title: string;
  description: string;
  severity: BugSeverity;
  route?: string;
}

/** Payload an operator/AI submits when resolving a bug into the fix memory. */
export interface BugResolveInput {
  rootCause: string;
  resolution: string;
  prevention?: string;
  filesTouched?: string[];
  commitRef?: string;
  authoredBy?: 'AI' | 'HUMAN';
  authorName?: string;
  tags?: string[];
}

/** Shape captured automatically by the web error boundary / window handlers. */
export interface ClientErrorInput {
  errorName?: string;
  message: string;
  stack?: string;
  route?: string;
  component?: string;
  severity?: BugSeverity;
}

export interface KpiSeriesPoint {
  t: string;
  value: number;
}

// ── Feedback / bug reports (and the shared triage "memory") ──────────────────

export type FeedbackKind = 'BUG' | 'FEEDBACK';
export type FeedbackStatus = 'OPEN' | 'IN_PROGRESS' | 'FIXED' | 'WONTFIX';

/** One entry in the collaboration thread admins/agents use to triage an item. */
export interface FeedbackNote {
  author: string;
  body: string;
  at: string;
}

export interface FeedbackItem {
  id: string;
  userId: string | null;
  kind: FeedbackKind;
  message: string;
  pageUrl: string | null;
  /** Optional screenshot captured with a bug report (data URL). */
  screenshot: string | null;
  status: FeedbackStatus;
  notes: FeedbackNote[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateFeedbackInput {
  kind: FeedbackKind;
  message: string;
  pageUrl?: string;
  screenshot?: string;
}

export interface UpdateFeedbackInput {
  status?: FeedbackStatus;
  note?: string;
}

export interface DashboardSnapshot {
  kpis: {
    activeSessions: { value: number; deltaPct: number; series: number[] };
    onlineAgents: { value: number; total: number; series: number[] };
    cpuUtilization: { value: number; deltaPct: number; series: number[] };
    memUtilization: { value: number; deltaPct: number; series: number[] };
  };
  sessionsOverTime: KpiSeriesPoint[];
  topWorkspaces: { name: string; sessions: number; icon?: string }[];
  utilization: { cpu: number; mem: number; gpu: number; storage: number };
}

// ── Maintenance / automation scheduler ───────────────────────────────────────

export type MaintenanceTaskType =
  | 'REAP_DEAD_SESSIONS'
  | 'REAP_ABANDONED_SESSIONS'
  | 'PRUNE_DEAD_AGENTS'
  | 'RESTART_AGENTS'
  | 'RESTART_CONNECTION_PROXY'
  | 'PRUNE_AGENT_IMAGES';
export type ScheduleKind = 'INTERVAL' | 'DAILY' | 'WEEKLY';
export type MaintenanceRunStatus = 'RUNNING' | 'OK' | 'FAILED' | 'SKIPPED';
export type MaintenanceTrigger = 'SCHEDULE' | 'MANUAL';

export interface MaintenanceRunRow {
  id: string;
  taskId: string;
  status: MaintenanceRunStatus;
  trigger: MaintenanceTrigger;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  summary: string | null;
  affected: number | null;
  error: string | null;
  actorUserId: string | null;
}

export interface MaintenanceTaskRow {
  id: string;
  name: string;
  type: MaintenanceTaskType;
  enabled: boolean;
  scheduleKind: ScheduleKind;
  intervalMinutes: number | null;
  atMinuteOfDay: number | null;
  weekday: number | null;
  params: Record<string, unknown>;
  lastRunAt: string | null;
  lastStatus: MaintenanceRunStatus | null;
  lastSummary: string | null;
  lastError: string | null;
  nextRunAt: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
  /** Recent runs (present on detail / list-with-last-run responses). */
  runs?: MaintenanceRunRow[];
}

export interface MaintenanceTaskInput {
  name: string;
  type: MaintenanceTaskType;
  enabled?: boolean;
  scheduleKind: ScheduleKind;
  intervalMinutes?: number;
  atMinuteOfDay?: number;
  weekday?: number;
  params?: Record<string, unknown>;
}

export interface MaintenanceCatalogEntry {
  type: MaintenanceTaskType;
  category: 'CLEANUP' | 'RESTART';
  dispatch: boolean;
}

export interface MaintenanceRunResult {
  run?: string;
  status: string;
  affected: number;
  summary: string;
}
