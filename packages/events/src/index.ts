/**
 * Typed Redis pub/sub channels and message shapes shared by the manager, the
 * agent, and the connection proxy. Keeping the wire format here prevents drift
 * between the producers and consumers of every cross-process message.
 */

export const RedisChannels = {
  /** Manager → agents in a zone: provision a session. */
  provision: (zone: string) => `asha:zone:${zone}:provision`,
  /** Manager → agents in a zone: destroy a session. */
  destroy: (zone: string) => `asha:zone:${zone}:destroy`,
  /** Manager → agents in a zone: pause/resume/control an existing session. */
  control: (zone: string) => `asha:zone:${zone}:control`,
  /** Manager → agents in a zone: image lifecycle (remove/pull) — host disk hygiene. */
  image: (zone: string) => `asha:zone:${zone}:image`,
  /** Agent → manager: lifecycle/status updates. */
  agentStatus: 'asha:agent:status',
  /** Agent → manager: batched resource stats. */
  agentStats: 'asha:agent:stats',
  /**
   * Manager → agents (broadcast): host-maintenance commands the API can't run
   * itself because only the agent holds the Docker socket — restart the agent
   * process, restart a sibling service (connection-proxy/guacd), or prune
   * dangling image layers. Every agent subscribes; `target` filters who acts.
   */
  agentCommand: 'asha:agent:command',
  /** Manager fan-out to an org's connected dashboards. */
  orgSessions: (orgId: string) => `asha:org:${orgId}:sessions`,
  /** Session-share chat/control fan-out. */
  share: (shareId: string) => `asha:share:${shareId}`,
} as const;

/**
 * Hardware GPU encoding for the session stream. Open-source encoders only:
 *   • nvenc — NVIDIA NVENC via the nvidia-container-runtime (NVIDIA_VISIBLE_DEVICES).
 *   • vaapi — Intel/AMD VAAPI via the /dev/dri render node.
 * `none` (default) means software x264 encoding inside the image.
 */
export interface GpuConfig {
  count?: number;
  encoder?: 'none' | 'nvenc' | 'vaapi';
  /** Host DRI render node for VAAPI, e.g. "/dev/dri/renderD128". */
  renderDevice?: string;
}

export interface RunConfig {
  dockerImage: string;
  env: Record<string, string>;
  ports: number[];
  shmSize?: string;
  cores?: number;
  memLimitMb?: number;
  gpuCount?: number;
  /** Hardware H.264 encoding configuration (NVENC / VAAPI). */
  gpu?: GpuConfig;
  volumes?: Array<{ source: string; target: string; readOnly?: boolean }>;
  /**
   * Host device paths to pass through into the container.
   * Examples: "/dev/video0" (webcam), "/dev/bus/usb" (USB), "/dev/pcsc" (smartcard).
   * Docker maps these 1:1; Kubernetes mounts them as CharDevice hostPath volumes.
   */
  devices?: string[];
  /** Extra Linux capabilities to add / drop on the session container. */
  capAdd?: string[];
  capDrop?: string[];
  /** Security options, e.g. "seccomp=unconfined" or "apparmor=<profile>". */
  securityOpt?: string[];
  /** Run privileged (admin-gated; avoid unless a workspace truly needs it). */
  privileged?: boolean;
  /** Extra container labels (token-interpolated). System/Traefik labels win. */
  labels?: Record<string, string>;
  /** Container restart policy. Defaults to "no". */
  restartPolicy?: 'no' | 'always' | 'unless-stopped' | 'on-failure';
}

/**
 * Data-Loss-Prevention policy enforced at the session boundary. Each flag is a
 * capability the user is *allowed* to use; a missing/false flag disables it.
 * The agent injects these as container env vars (KasmVNC/Neko honour them) and
 * the viewer reads them back to grey out the matching toolbar controls.
 */
export interface DlpPolicy {
  /** Host → session paste. */
  clipboardUp?: boolean;
  /** Session → host copy. */
  clipboardDown?: boolean;
  /** File upload into the session. */
  uploads?: boolean;
  /** File download out of the session. */
  downloads?: boolean;
  /** Virtual printing (CUPS → PDF → download). */
  printing?: boolean;
  /** Microphone passthrough. */
  audioIn?: boolean;
  /** Speaker/audio-out passthrough. */
  audioOut?: boolean;
  /** Install-as-PWA / open-in-new-tab. */
  pwa?: boolean;
  /** Forensic watermark overlaid on the stream (exfil deterrence). */
  watermark?: { text?: string; opacity?: number; tile?: boolean };
  /** Max bytes per clipboard transfer (0 disables clipboard). */
  clipboardMaxBytes?: number;
  /** Allowed clipboard MIME types (empty ⇒ text/plain only). */
  clipboardAllowMimeTypes?: string[];
  /** Max keyboard events per second (anti-automation / scripted exfil). */
  keyboardRateLimit?: number;
  /** Purge in-session memory if the DLP enforcement process dies (fail-secure). */
  failSecure?: boolean;
}

/**
 * A sidecar container that the agent launches alongside the session container.
 * All sidecars share the session's Docker network (or Pod network in K8s).
 */
export interface SessionSidecar {
  /** Docker/OCI image to run. */
  image: string;
  /** Environment variables. */
  env?: Record<string, string>;
  /** Config files to inject: mountPath → file content. */
  configs?: Record<string, string>;
  /** Linux capabilities to add (e.g. NET_ADMIN for WireGuard). */
  capAdd?: string[];
  /** Container ports (informational; used for K8s containerPort spec). */
  ports?: number[];
  /** Override the image's default command (e.g. rclone mount args). */
  cmd?: string[];
  /** Host devices to pass through (e.g. /dev/fuse for rclone FUSE mounts). */
  devices?: string[];
}

/**
 * Whether a provision command is this agent's to act on.
 *
 * Lives with the contract rather than in the agent so the rule cannot drift from
 * the field it reads. Absent `agentId` means the command predates targeting and
 * every listener should take it — that is what keeps a newly-deployed agent
 * working against a manager that has not been upgraded yet.
 */
export function isProvisionForAgent(cmd: Pick<ProvisionCommand, 'agentId'>, agentId: string): boolean {
  return !cmd.agentId || cmd.agentId === agentId;
}

export interface ProvisionCommand {
  sessionId: string;
  kasmId: string;
  orgId: string;
  workspaceId: string;
  zone: string;
  /**
   * The ONE agent this command is for.
   *
   * The channel is per-zone, so every agent in the zone receives every command.
   * The scheduler, however, picks a single agent by capacity and records it on
   * the session — so without a recipient here, each of N agents in a zone
   * provisioned every session and the N-1 losers' containers were never tracked
   * and never destroyed. Optional so an agent newer than its manager keeps
   * working: absent means "whoever hears this", the pre-targeting behaviour.
   */
  agentId?: string;
  protocol: 'KASMVNC' | 'RDP' | 'VNC' | 'SSH' | 'WEBRTC';
  runConfig: RunConfig;
  /** Data-loss-prevention policy applied to the session container. */
  dlp?: DlpPolicy;
  /** Open-source sidecars to co-launch with the session container. */
  sidecars?: {
    /** Squid (squid-cache.org) web-filter proxy sidecar. */
    squid?: SessionSidecar;
    /** WireGuard (wireguard.com) egress tunnel sidecar. */
    wireguard?: SessionSidecar;
    /** Neko (github.com/m1k1o/neko) isolated-browser sidecar. */
    neko?: SessionSidecar;
    /** PulseAudio-over-WebSocket audio bridge sidecar. */
    audio?: SessionSidecar;
    /** CUPS virtual-printer → PDF sidecar. */
    printing?: SessionSidecar;
    /** Cloud-storage (rclone) mount sidecars — one per enabled cloud StorageMapping. */
    storage?: SessionSidecar[];
  };
}

export interface DestroyCommand {
  sessionId: string;
  containerId?: string;
  reason?: string;
  preserveVolumes?: boolean;
}

/**
 * Manager → agent control message for an already-running session. `resize`
 * carries new screen geometry; pause/resume freeze/thaw the container.
 */
/** Live stream-control profile applied to a running session. */
export interface StreamProfile {
  resolution?: { width: number; height: number };
  /** Target max frames/sec. */
  maxFps?: number;
  /** Encoder quality preset. */
  quality?: 'low' | 'medium' | 'high' | 'lossless';
  /** JPEG quality 0–100 (lossy tiles). */
  jpegQuality?: number;
  /** WebP quality 0–100 (lossy tiles). */
  webpQuality?: number;
  /** Soft cap on stream bitrate. */
  maxBitrateKbps?: number;
  /** Two-way clipboard sync. */
  clipboardSync?: boolean;
  /** B2: max monitors the viewer may open for this session (multi-monitor). */
  maxDisplays?: number;
}

export interface SessionControlCommand {
  sessionId: string;
  containerId?: string;
  action:
    | 'PAUSE'
    | 'RESUME'
    | 'RESIZE'
    | 'STREAM'
    | 'RECORD_START'
    | 'RECORD_STOP'
    // OBSERVE_STOP is sent when the LAST observer let go, never when one of
    // several did: the agent reads it as "nobody is watching any more" and
    // closes the capture loop.
    | 'OBSERVE_START'
    | 'OBSERVE_STOP';
  /** For RESIZE. */
  width?: number;
  height?: number;
  /** For STREAM. */
  streamProfile?: StreamProfile;
  /** For RECORD_START / RECORD_STOP. */
  recordingId?: string;
  /**
   * OBSERVE_START only. `kasmId` addresses the container, `intervalMs` is how
   * often to sample and `ttlMs` is the dead-man switch: the agent stops on its
   * own once no OBSERVE_START has been renewed within it, so an admin closing
   * the tab can never leave capture running.
   */
  kasmId?: string;
  intervalMs?: number;
  ttlMs?: number;
  thumbWidth?: number;
}

/**
 * Manager → agent image-lifecycle command. `REMOVE` deletes the cached Docker
 * image from the host so the filesystem space is reclaimed (uninstall); `PULL`
 * (re-)fetches it so a re-installed image is ready before the next launch.
 */
export interface ImageCommand {
  action: 'REMOVE' | 'PULL';
  dockerImage: string;
  /** REMOVE only: also prune dangling layers left behind. Defaults to true. */
  prune?: boolean;
}

/**
 * Manager → agent host-maintenance command (broadcast on {@link RedisChannels.agentCommand}).
 * Used by the maintenance scheduler for actions that require the Docker socket
 * the API doesn't have:
 *   • RESTART_SELF     — the agent exits cleanly; its `restart: unless-stopped`
 *                        policy brings it back fresh (re-enrolls on boot).
 *   • RESTART_SERVICE  — `docker restart` sibling containers, resolved by their
 *                        compose-service label (e.g. connection-proxy, guacd).
 *   • PRUNE_IMAGES     — reclaim DANGLING image layers only (never a full prune).
 * `target` scopes which agent acts: a specific agentId, or '*' for all agents.
 * RESTART_SERVICE must target a SINGLE agent so a co-located service is not
 * restarted N times by N agents on the same host.
 */
export interface AgentCommand {
  action: 'RESTART_SELF' | 'RESTART_SERVICE' | 'PRUNE_IMAGES';
  /** Agent id to act, or '*' for every agent. */
  target: string;
  /** RESTART_SERVICE: compose-service name(s) to `docker restart`. */
  services?: string[];
  /** Correlation id for cross-process logging. */
  nonce?: string;
}

export type SessionLifecycleStatus =
  | 'PROVISIONING'
  | 'RUNNING'
  | 'DEGRADED'
  | 'PAUSED'
  | 'DESTROYED'
  | 'ERROR';

export interface SessionStatusUpdate {
  sessionId: string;
  status: SessionLifecycleStatus;
  containerId?: string;
  internalHost?: string;
  host?: string;
  port?: number;
  traefikRouterName?: string;
  error?: string;
}

export interface SessionStatSample {
  sessionId: string;
  cpuPct: number;
  memMb: number;
  netRxKb?: number;
  netTxKb?: number;
}

/**
 * One observation sample of a running session, taken inside the container by the
 * agent. Everything is optional but `kasmId`/`capturedAt`: session images are
 * third-party, so a missing helper degrades the sample rather than failing it.
 *
 * For a container desktop this sample IS the live view — there is no second
 * stream and no viewer credential — so the wall and the read-only viewer differ
 * only in the cadence and the frame width they ask for.
 */
export interface SessionObservationSample {
  kasmId: string;
  /** Title of the focused window, e.g. "New Tab - Google Chrome". */
  title?: string;
  /** WM_CLASS of the focused window, e.g. "google-chrome". */
  appClass?: string;
  /** How many top-level windows are open (wmctrl -l). */
  windowCount?: number;
  /** WebP thumbnail as a bare base64 payload (no data: prefix). */
  image?: string;
  imageWidth?: number;
  imageHeight?: number;
  capturedAt: string;
  /** Set when a helper was missing, so the UI can say why a tile is bare. */
  degraded?: string;
}

export interface AgentHeartbeat {
  agentId: string;
  cpuCores: number;
  memTotalMb: number;
  memFreeMb: number;
  loadPercent: number;
  currentSessions: number;
  version: string;
}

export interface ShareChatEvent {
  shareId: string;
  sessionId: string;
  messageId: string;
  authorName: string;
  body: string;
  at: string;
}

export interface ShareParticipantEvent {
  shareId: string;
  sessionId: string;
  participantId: string;
  name: string;
  joined: boolean;
}

/**
 * Sent into `session:<sessionId>` so the person at the desktop is told an
 * administrator is watching. Silent observation is not a supported mode.
 */
export interface SessionObservedEvent {
  sessionId: string;
  /** Display name of the observer, for the banner. */
  observerName: string;
  /** ISO timestamp the observation started. */
  since: string;
  /** False once the last observer leaves. */
  active: boolean;
}

/**
 * Support control (RustDesk-style): an administrator sharing keyboard and mouse
 * on a user's desktop. Unlike observation this is never silent — the cursor
 * moves — so the state travels two ways: to the user at the desktop (the request
 * to approve, the banner while it is live), and back to the admin's own room
 * (the outcome of a request, and the route to open once it is granted).
 *
 *  - `requested` → the user is asked to allow it (approve mode only).
 *  - `active`    → control is live; the user sees a banner they cannot dismiss.
 *  - `ended`     → it stopped (the admin, the user, or a lapse).
 *  - `denied`    → the user refused the request (reaches the admin only).
 *  - `granted`   → approved/started; carries the route, and reaches the admin only.
 */
export interface SessionControlEvent {
  sessionId: string;
  state: 'requested' | 'active' | 'ended' | 'denied' | 'granted';
  /** Display name of the administrator asking for or holding control. */
  controllerName: string;
  /** The admin who is controlling — lets a viewer address its own request. */
  controllerUserId: string;
  /** ISO timestamp control started; present for `active`. */
  since?: string;
  /** Where the admin opens the control viewer; present for `granted` only. */
  watchUrl?: string;
}

/**
 * Redis list the connection-proxy pushes a FileTransferEvent onto for every file
 * moved through a desktop's ASHA drive. The proxy holds no database, so the API
 * drains the list into the audit log.
 */
export const FILE_TRANSFER_AUDIT_KEY = 'asha:audit:file-transfer';

/** One file moved between a browser and a remote desktop, or refused. */
export interface FileTransferEvent {
  orgId: string;
  sessionId: string;
  kasmId: string;
  /** Who moved it: the owner, or an administrator holding a control grant. */
  userId: string | null;
  direction: 'upload' | 'download';
  name: string;
  mimetype: string;
  /** Bytes that went through, also for a transfer that did not finish. */
  bytes: number;
  status: 'completed' | 'refused' | 'too_large' | 'cancelled' | 'failed';
  reason?: string;
  /** ISO timestamp. */
  at: string;
}

/** Realtime events pushed to dashboards over the WebSocket gateway. */
export type WsServerEvent =
  | { type: 'session.status'; payload: SessionStatusUpdate }
  | { type: 'session.stats'; payload: SessionStatSample }
  | { type: 'session.ready'; payload: { sessionId: string; connectionUrl: string } }
  | { type: 'agent.health'; payload: AgentHeartbeat & { status: string } }
  | { type: 'alert.new'; payload: { level: 'info' | 'warn' | 'error'; message: string } }
  | { type: 'share.chat'; payload: ShareChatEvent }
  | { type: 'share.participant'; payload: ShareParticipantEvent }
  | { type: 'session.observation'; payload: SessionObservationSample & { sessionId: string } }
  | { type: 'session.observed'; payload: SessionObservedEvent }
  | { type: 'session.control'; payload: SessionControlEvent };
