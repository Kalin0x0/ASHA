import { z } from 'zod';

// ── Auth ─────────────────────────────────────────────────────────────────────
export const loginSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
  totp: z.string().optional(),
  orgSlug: z.string().trim().min(1).max(120).optional(),
});
export type LoginDto = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(1) });
export type RefreshDto = z.infer<typeof refreshSchema>;

export const confirmTotpSchema = z.object({
  methodId: z.string().min(1),
  code: z.string().length(6).regex(/^\d{6}$/),
});
export type ConfirmTotpDto = z.infer<typeof confirmTotpSchema>;

export const verifyTotpSchema = z.object({
  code: z.string().length(6).regex(/^\d{6}$/),
});
export type VerifyTotpDto = z.infer<typeof verifyTotpSchema>;

// Backup codes: ten characters from an alphabet without the look-alikes
// (0/o, 1/l/i), shown as `xxxxx-xxxxx`. Typed back with or without the dash,
// in either case, with stray spaces — all of that is noise, not a wrong code.
export const RECOVERY_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const RECOVERY_CODE_LENGTH = 10;

/** The canonical form of a backup code, or null when it cannot be one. */
export function normalizeRecoveryCode(input: string): string | null {
  const s = input.toLowerCase().replace(/[\s-]/g, '');
  if (s.length !== RECOVERY_CODE_LENGTH) return null;
  for (const c of s) if (!RECOVERY_CODE_ALPHABET.includes(c)) return null;
  return s;
}

// Forced enrollment at sign-in: the password was right, the org requires a
// second factor, and the account has none yet. The short-lived setup token from
// that 401 stands in for the password on these two calls only.
export const startTwoFactorSetupSchema = z.object({
  enrollmentToken: z.string().min(1),
});
export type StartTwoFactorSetupDto = z.infer<typeof startTwoFactorSetupSchema>;

export const finishTwoFactorSetupSchema = z.object({
  enrollmentToken: z.string().min(1),
  methodId: z.string().min(1),
  code: z.string().length(6).regex(/^\d{6}$/),
});
export type FinishTwoFactorSetupDto = z.infer<typeof finishTwoFactorSetupSchema>;

// Request a password-reset link. Always answered the same way whether or not
// the address matches an account (the service never reveals which), so the only
// job here is to accept a well-formed address and an optional tenant slug.
export const forgotPasswordSchema = z.object({
  email: z.string().email(),
  orgSlug: z.string().trim().min(1).max(120).optional(),
});
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;

// Redeem a reset or invite token and set the password. The token is the opaque
// hex handed out in the mailed link; `password` matches the 8–200 rule the
// admin user forms already enforce.
export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8).max(200),
});
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;

export const acceptInviteSchema = resetPasswordSchema;
export type AcceptInviteDto = z.infer<typeof acceptInviteSchema>;

// ── Sessions ─────────────────────────────────────────────────────────────────
export const createSessionSchema = z.object({
  workspaceId: z.string().min(1),
  zoneId: z.string().optional(),
  launchValues: z.record(z.unknown()).optional(),
});
export type CreateSessionDto = z.infer<typeof createSessionSchema>;

// ── Workspaces ───────────────────────────────────────────────────────────────
// Data-loss-prevention policy. Each flag grants a capability; absent = denied.
export const dlpPolicySchema = z.object({
  clipboardUp: z.boolean().optional(),
  clipboardDown: z.boolean().optional(),
  uploads: z.boolean().optional(),
  downloads: z.boolean().optional(),
  printing: z.boolean().optional(),
  audioIn: z.boolean().optional(),
  audioOut: z.boolean().optional(),
  pwa: z.boolean().optional(),
  // Geometric / advanced DLP — honoured by DLP-capable KasmVNC images
  // (ASHA_DLP_ENABLED, see infra/workstation). Propagated as KASM_DLP_* env.
  watermark: z
    .object({
      text: z.string().max(120).optional(),
      opacity: z.number().min(0).max(1).optional(),
      tile: z.boolean().optional(),
    })
    .optional(),
  clipboardMaxBytes: z.number().int().min(0).optional(),
  clipboardAllowMimeTypes: z.array(z.string().max(120)).max(20).optional(),
  keyboardRateLimit: z.number().int().min(0).optional(),
  failSecure: z.boolean().optional(),
});
export type DlpPolicyDto = z.infer<typeof dlpPolicySchema>;

// Live in-session stream control (resolution / fps / quality / bitrate / clipboard).
export const streamProfileSchema = z.object({
  resolution: z
    .object({ width: z.number().int().min(320).max(7680), height: z.number().int().min(240).max(4320) })
    .optional(),
  maxFps: z.number().int().min(1).max(120).optional(),
  quality: z.enum(['low', 'medium', 'high', 'lossless']).optional(),
  jpegQuality: z.number().int().min(0).max(100).optional(),
  webpQuality: z.number().int().min(0).max(100).optional(),
  maxBitrateKbps: z.number().int().min(0).max(1_000_000).optional(),
  clipboardSync: z.boolean().optional(),
  // B2: max monitors the viewer may open for this session (multi-monitor).
  maxDisplays: z.number().int().min(1).max(8).optional(),
});
export type StreamProfileDto = z.infer<typeof streamProfileSchema>;

// Hardware H.264 encoding (NVENC/VAAPI). Open-source encoders only.
export const gpuConfigSchema = z.object({
  count: z.number().int().min(0).optional(),
  encoder: z.enum(['none', 'nvenc', 'vaapi']).optional(),
  renderDevice: z.string().optional(),
});
export type GpuConfigDto = z.infer<typeof gpuConfigSchema>;

export const createWorkspaceSchema = z.object({
  name: z.string().min(1),
  friendlyName: z.string().min(1),
  description: z.string().optional(),
  iconUrl: z.string().optional(),
  type: z.enum(['CONTAINER', 'SERVER', 'REMOTE_APP', 'VM', 'LINK']).default('CONTAINER'),
  imageId: z.string().optional(),
  // Convenience: when no imageId is given but a dockerImage is, the manager
  // creates+links a backing Image so the workspace is launchable immediately.
  dockerImage: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
  // Non-container placement: SERVER/VM/REMOTE_APP bind to a registered Server;
  // an optional preferred deployment Zone applies to any type.
  serverId: z.string().optional(),
  zoneId: z.string().optional(),
  categories: z.array(z.string()).default([]),
  coresLimit: z.number().optional(),
  memLimitMb: z.number().optional(),
  gpuCount: z.number().int().min(0).default(0),
  gpu: gpuConfigSchema.optional(),
  dlp: dlpPolicySchema.optional(),
  dockerConfig: z.record(z.unknown()).default({}),
  // Offered to 10-minute demo accounts. Demo users are deny-by-default isolated
  // and granted exactly the isDemo workspaces at sign-up, so without a way to
  // set this outside the seed an operator who builds their own catalog leaves
  // every demo user staring at an empty workspace list.
  isDemo: z.boolean().optional(),
});
export type CreateWorkspaceDto = z.infer<typeof createWorkspaceSchema>;

// Partial update: every field optional, no defaults injected, plus an `enabled`
// toggle. At least one field must be present so a no-op PATCH is rejected.
export const updateWorkspaceSchema = z
  .object({
    name: z.string().min(1),
    friendlyName: z.string().min(1),
    description: z.string(),
    iconUrl: z.string(),
    type: z.enum(['CONTAINER', 'SERVER', 'REMOTE_APP', 'VM', 'LINK']),
    imageId: z.string(),
    serverId: z.string().nullable(),
    zoneId: z.string().nullable(),
    categories: z.array(z.string()),
    coresLimit: z.number(),
    memLimitMb: z.number(),
    gpuCount: z.number().int().min(0),
    gpu: gpuConfigSchema,
    dlp: dlpPolicySchema,
    dockerConfig: z.record(z.unknown()),
    enabled: z.boolean(),
    isDemo: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateWorkspaceDto = z.infer<typeof updateWorkspaceSchema>;

// ── Storage: volume mappings ─────────────────────────────────────────────────
export const createVolumeMappingSchema = z.object({
  name: z.string().min(1),
  hostPath: z.string().min(1),
  destPath: z.string().min(1),
  readOnly: z.boolean().default(false),
  raw: z.record(z.unknown()).default({}),
});
export type CreateVolumeMappingDto = z.infer<typeof createVolumeMappingSchema>;

// Network / object storage mounts (S3, NextCloud, GDrive, …) attached to sessions.
export const createStorageMappingSchema = z.object({
  name: z.string().min(1).max(120),
  kind: z.enum(['DROPBOX', 'GDRIVE', 'NEXTCLOUD', 'ONEDRIVE', 'S3', 'CUSTOM']),
  mountPath: z.string().min(1).max(400),
  readOnly: z.boolean().default(false),
  scope: z.enum(['USER', 'GROUP', 'WORKSPACE']).default('GROUP'),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});
export type CreateStorageMappingDto = z.infer<typeof createStorageMappingSchema>;

export const updateStorageMappingSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    mountPath: z.string().min(1).max(400).optional(),
    readOnly: z.boolean().optional(),
    scope: z.enum(['USER', 'GROUP', 'WORKSPACE']).optional(),
    config: z.record(z.unknown()).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateStorageMappingDto = z.infer<typeof updateStorageMappingSchema>;

export const updateVolumeMappingSchema = z
  .object({
    name: z.string().min(1),
    hostPath: z.string().min(1),
    destPath: z.string().min(1),
    readOnly: z.boolean(),
    raw: z.record(z.unknown()),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateVolumeMappingDto = z.infer<typeof updateVolumeMappingSchema>;

// ── Storage: file mappings ───────────────────────────────────────────────────
export const createFileMappingSchema = z.object({
  name: z.string().min(1),
  target: z.enum(['CONTAINER', 'WINDOWS']).default('CONTAINER'),
  sourcePath: z.string().min(1),
  destPath: z.string().min(1),
  owner: z.string().optional(),
  group: z.string().optional(),
  mode: z
    .string()
    .regex(/^[0-7]{3,4}$/, 'Mode must be octal, e.g. 0644')
    .optional(),
  isHomeProfile: z.boolean().default(false),
  scope: z.enum(['USER', 'GROUP', 'WORKSPACE']).default('WORKSPACE'),
  userId: z.string().optional(),
});
export type CreateFileMappingDto = z.infer<typeof createFileMappingSchema>;

export const updateFileMappingSchema = z
  .object({
    name: z.string().min(1),
    target: z.enum(['CONTAINER', 'WINDOWS']),
    sourcePath: z.string().min(1),
    destPath: z.string().min(1),
    owner: z.string(),
    group: z.string(),
    mode: z.string().regex(/^[0-7]{3,4}$/, 'Mode must be octal, e.g. 0644'),
    isHomeProfile: z.boolean(),
    scope: z.enum(['USER', 'GROUP', 'WORKSPACE']),
    userId: z.string(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateFileMappingDto = z.infer<typeof updateFileMappingSchema>;

// ── Storage: persistent profiles ─────────────────────────────────────────────
export const createPersistentProfileSchema = z.object({
  userId: z.string().optional(),
  workspaceId: z.string().optional(),
  volumeName: z.string().min(1),
  backend: z.enum(['DOCKER_VOLUME', 'S3']).default('DOCKER_VOLUME'),
  sizeLimitMb: z.number().int().positive().optional(),
});
export type CreatePersistentProfileDto = z.infer<typeof createPersistentProfileSchema>;

// ── Session sharing ──────────────────────────────────────────────────────────
export const createShareSchema = z.object({
  allowControl: z.boolean().default(false),
  requireAuth: z.boolean().default(true),
  enableChat: z.boolean().default(true),
  enableAv: z.boolean().default(false),
  /** Minutes until the share link expires; omit for no expiry. */
  expiresInMinutes: z.number().int().positive().max(10080).optional(),
});
export type CreateShareDto = z.infer<typeof createShareSchema>;

export const postChatMessageSchema = z.object({
  body: z.string().min(1).max(2000),
  authorName: z.string().min(1).max(120).optional(),
});
export type PostChatMessageDto = z.infer<typeof postChatMessageSchema>;

export const joinShareSchema = z.object({
  guestName: z.string().min(1).max(120).optional(),
});
export type JoinShareDto = z.infer<typeof joinShareSchema>;

// ── Agent (internal) ─────────────────────────────────────────────────────────
export const agentRegisterSchema = z.object({
  enrollmentToken: z.string().min(1),
  hostname: z.string().min(1),
  zone: z.string().min(1),
  cpuCores: z.number().int().min(1),
  // Optional capacity override (ASHA_AGENT_MAX_SESSIONS on the agent). When
  // absent, the manager derives maxSessions from cpuCores.
  maxSessions: z.number().int().min(1).optional(),
  memTotalMb: z.number().int().min(1),
  version: z.string().default('0.1.0'),
});
export type AgentRegisterDto = z.infer<typeof agentRegisterSchema>;

export const agentHeartbeatSchema = z.object({
  cpuCores: z.number(),
  memTotalMb: z.number(),
  memFreeMb: z.number(),
  loadPercent: z.number(),
  currentSessions: z.number().int(),
  version: z.string(),
});
export type AgentHeartbeatDto = z.infer<typeof agentHeartbeatSchema>;

/**
 * Session statuses that are still ALIVE — the session holds an agent slot, a
 * licence seat and a tariff budget. This was duplicated verbatim in five places
 * (reaper, tariffs, licensing, copilot, and the web profile dialog) and had
 * drifted into four mutually inconsistent variants, so a paused session counted
 * against a licence but not against a staging slot.
 */
export const ACTIVE_SESSION_STATUSES = [
  'REQUESTED',
  'SCHEDULED',
  'PROVISIONING',
  'RUNNING',
  'DEGRADED',
  'PAUSED',
] as const;
export type ActiveSessionStatus = (typeof ACTIVE_SESSION_STATUSES)[number];

/**
 * The staging pool's notion of "alive". Deliberately EXCLUDES `PAUSED`: an
 * unclaimed pre-warmed session can never be paused (SessionsService refuses to
 * control one), so a PAUSED row is by definition already claimed and no longer
 * occupies a pool slot.
 */
export const POOL_ACTIVE_SESSION_STATUSES = [
  'REQUESTED',
  'SCHEDULED',
  'PROVISIONING',
  'RUNNING',
  'DEGRADED',
] as const;

export const sessionStatusSchema = z.object({
  status: z.enum(['PROVISIONING', 'RUNNING', 'DEGRADED', 'PAUSED', 'DESTROYED', 'ERROR']),
  containerId: z.string().optional(),
  internalHost: z.string().optional(),
  host: z.string().optional(),
  port: z.number().optional(),
  traefikRouterName: z.string().optional(),
  error: z.string().optional(),
  // Protocol credentials the agent injects into the container at launch, passed
  // through to the connection-proxy session record (RDP/VNC/SSH bridging).
  sshUser: z.string().optional(),
  sshPassword: z.string().optional(),
  sshPrivateKey: z.string().optional(),
  rdpUser: z.string().optional(),
  rdpPassword: z.string().optional(),
});
export type SessionStatusDto = z.infer<typeof sessionStatusSchema>;

export const sessionStatsSchema = z.object({
  samples: z.array(
    z.object({
      sessionId: z.string(),
      cpuPct: z.number(),
      memMb: z.number(),
      netRxKb: z.number().optional(),
      netTxKb: z.number().optional(),
    }),
  ),
});
export type SessionStatsDto = z.infer<typeof sessionStatsSchema>;

// ── Live observation (an admin watching a running session) ───────────────────
/**
 * Agent → manager. One sample taken inside the session container. Everything
 * beyond kasmId/capturedAt is optional: workspace images are third-party, so a
 * missing helper (ffmpeg, xprop, wmctrl) degrades the sample instead of failing
 * it.
 *
 * `image` is a bare base64 WebP, and the cap is a CHARACTER count while the
 * agent's is a byte count — base64 grows 3 bytes into 4, so 393_216 characters
 * is 294_912 bytes of WebP. That is sized for the live view, not for the wall:
 * the 320 px wall thumbnail measures ~8.4 KB and the 960 px frame the live view
 * asks for ~37 KB, both against a container with a real page on screen (the
 * measured table sits beside OBSERVE_LIVE_* in apps/web/src/lib/observation.ts),
 * so the cap leaves the larger of the two eightfold headroom. It also stays
 * inside the global 512 kB JSON body limit main.ts sets, with the rest of the
 * sample (title, appClass, degraded — about a kilobyte together) counted in.
 */
export const sessionObservationSchema = z.object({
  kasmId: z.string().min(1).max(64),
  title: z.string().max(512).optional(),
  appClass: z.string().max(256).optional(),
  windowCount: z.number().int().min(0).max(9999).optional(),
  image: z.string().max(393_216).optional(),
  imageWidth: z.number().int().min(1).max(4096).optional(),
  imageHeight: z.number().int().min(1).max(4096).optional(),
  capturedAt: z.string().datetime(),
  degraded: z.string().max(256).optional(),
});
export type SessionObservationDto = z.infer<typeof sessionObservationSchema>;

/**
 * Admin → manager. Opens (or renews) an observation window on one session.
 * The window is deliberately short-lived: the agent stops capturing on its own
 * once it is not renewed, so a closed browser tab cannot leave capture running.
 *
 * The bounds span two very different callers. The wall asks for a 320 px frame
 * every five seconds across every tile on screen; the read-only live view asks
 * one session for a 960 px frame every 700 ms, because for a container desktop
 * that stream IS the live view. Those two are what ships — the range around them
 * is headroom — and both are measured rather than chosen: see OBSERVE_LIVE_* in
 * apps/web/src/lib/observation.ts. The agent clamps to the same range and skips
 * a tick whose predecessor is still running, so asking for more than a container
 * can deliver costs frames, never execs.
 */
export const startObservationSchema = z.object({
  /** Sampling cadence. 0 disables capture and leaves metadata only. */
  intervalMs: z.number().int().min(0).max(60_000).default(5_000),
  /** Frame width in pixels; height follows the aspect ratio. */
  thumbWidth: z.number().int().min(160).max(1280).default(320),
});
export type StartObservationDto = z.infer<typeof startObservationSchema>;

/**
 * How the watched user is told they can be observed.
 *
 *  - `live`  — the default. A banner names the observer for as long as they are
 *    watching, on every session. Nothing is assumed about prior consent.
 *  - `ack`   — the user agrees once (a disclosure they accept at sign-in), and
 *    then the per-session banner is dropped. The agreement is real: it is shown,
 *    recorded per user, and the audit trail still names every observation. A
 *    user who has NOT accepted still gets the live banner — consent is the
 *    condition for dropping it, never a default. This is the lawful middle
 *    ground between a banner on every session and silent watching; silent
 *    watching (`observation.notifyUser=false`) is a separate, unsurfaced switch
 *    this mode does not touch.
 */
export const OBSERVATION_NOTICE_MODES = ['live', 'ack'] as const;
export type ObservationNoticeMode = (typeof OBSERVATION_NOTICE_MODES)[number];
export const observationNoticeModeSchema = z.enum(OBSERVATION_NOTICE_MODES);

/**
 * The disclosure the user accepts under `ack` mode. Bump this when the wording
 * changes materially: a user whose recorded version is older is asked again,
 * because a consent to different words is not a consent to these.
 */
export const OBSERVATION_DISCLOSURE_VERSION = 1;

/** Self-service: the user records that they have read and accepted the notice. */
export const acknowledgeObservationSchema = z.object({
  version: z.number().int().min(1).max(1_000_000),
});
export type AcknowledgeObservationDto = z.infer<typeof acknowledgeObservationSchema>;

/**
 * How an org handles an admin asking to control a user's desktop (support).
 *  - `approve` (default) — the user is asked and must allow it first.
 *  - `notify`            — control starts at once and the user is told.
 * Control is never silent in either mode: the banner and the audit row always go.
 */
export const ASSIST_CONSENT_MODES = ['approve', 'notify'] as const;
export type AssistConsentMode = (typeof ASSIST_CONSENT_MODES)[number];
export const assistConsentModeSchema = z.enum(ASSIST_CONSENT_MODES);

/** The user's answer to a control request (approve mode). */
export const controlRespondSchema = z.object({ allow: z.boolean() });
export type ControlRespondDto = z.infer<typeof controlRespondSchema>;

// ── Identity: auth providers (OIDC / SAML / LDAP) ────────────────────────────
export const createAuthConfigSchema = z.object({
  type: z.enum(['LOCAL', 'LDAP', 'SAML', 'OIDC']),
  name: z.string().min(1).max(120),
  enabled: z.boolean().default(false),
  priority: z.number().int().min(0).max(1000).default(100),
  // Provider-specific config. OIDC: { issuer, clientId, clientSecret, scopes }.
  // SAML: { idpMetadataUrl, spEntityId, cert }. LDAP: { url, baseDN, bindDN, ... }.
  config: z.record(z.unknown()).default({}),
});
export type CreateAuthConfigDto = z.infer<typeof createAuthConfigSchema>;

export const updateAuthConfigSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    enabled: z.boolean().optional(),
    priority: z.number().int().min(0).max(1000).optional(),
    config: z.record(z.unknown()).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateAuthConfigDto = z.infer<typeof updateAuthConfigSchema>;

// Federated login (LDAP bind) + LDAP live-test diagnostic.
export const ldapLoginSchema = z.object({
  username: z.string().min(1).max(320),
  password: z.string().min(1).max(1024),
  totp: z.string().max(64).optional(),
});
export type LdapLoginDto = z.infer<typeof ldapLoginSchema>;

export const ldapTestSchema = z.object({
  sampleUsername: z.string().max(320).optional(),
});
export type LdapTestDto = z.infer<typeof ldapTestSchema>;

export const createSsoMappingSchema = z.object({
  authConfigId: z.string().min(1),
  groupId: z.string().min(1),
  attribute: z.string().min(1).max(200),
  value: z.string().min(1).max(400),
});
export type CreateSsoMappingDto = z.infer<typeof createSsoMappingSchema>;

// ── Deployment zones ─────────────────────────────────────────────────────────
export const createZoneSchema = z.object({
  name: z.string().min(1).max(120),
  region: z.string().max(120).optional(),
  isDefault: z.boolean().default(false),
  proxyBaseUrl: z.string().url().optional(),
  settings: z.record(z.unknown()).default({}),
});
export type CreateZoneDto = z.infer<typeof createZoneSchema>;

export const updateZoneSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    region: z.string().max(120).optional(),
    isDefault: z.boolean().optional(),
    proxyBaseUrl: z.string().url().optional(),
    settings: z.record(z.unknown()).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateZoneDto = z.infer<typeof updateZoneSchema>;

// ── Session staging (pre-warmed pools) ───────────────────────────────────────
export const createStagingSchema = z.object({
  workspaceId: z.string().min(1),
  zoneId: z.string().min(1),
  desiredSessions: z.number().int().min(0).max(1000).default(0),
  enabled: z.boolean().default(true),
});
export type CreateStagingDto = z.infer<typeof createStagingSchema>;

export const updateStagingSchema = z
  .object({
    desiredSessions: z.number().int().min(0).max(1000).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateStagingDto = z.infer<typeof updateStagingSchema>;

// ── Casting (public kiosk links) ─────────────────────────────────────────────
export const createCastingSchema = z.object({
  workspaceId: z.string().min(1),
  allowAnonymous: z.boolean().default(false),
  requireAuth: z.boolean().default(true),
  groupId: z.string().optional(),
  errorPageId: z.string().optional(),
  maxConcurrent: z.number().int().positive().optional(),
  enabled: z.boolean().default(true),
});
export type CreateCastingDto = z.infer<typeof createCastingSchema>;

export const updateCastingSchema = z
  .object({
    allowAnonymous: z.boolean().optional(),
    requireAuth: z.boolean().optional(),
    groupId: z.string().optional(),
    errorPageId: z.string().optional(),
    maxConcurrent: z.number().int().positive().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateCastingDto = z.infer<typeof updateCastingSchema>;

// ── Servers (persistent RDP/VNC/SSH hosts) ───────────────────────────────────
/**
 * The keyboard layouts guacd's RDP client accepts, read out of the running
 * image (`strings /opt/guacamole/lib/libguac-client-rdp.a` on
 * asha-guacd-h264:1.5.5) rather than off a documentation page: guacd refuses
 * the whole connection for a name it does not know.
 *
 * This names the layout of the REMOTE machine, not of the person at the
 * browser. The browser sends the character a key produced, so the user's own
 * keyboard is already accounted for; this is how guacd works out which
 * scancodes reproduce that character on the host at the other end.
 *
 * The connection-proxy keeps its own copy (handlers/server-layouts.ts) because
 * it shares no package with the API, and the viewer a third one. Both are
 * checked against this one in server-layouts.test.ts.
 */
export const RDP_SERVER_LAYOUTS = [
  'da-dk-qwerty',
  'de-ch-qwertz',
  'de-de-qwertz',
  'en-gb-qwerty',
  'en-us-qwerty',
  'es-es-qwerty',
  'failsafe',
  'fr-be-azerty',
  'fr-ch-qwertz',
  'fr-fr-azerty',
  'hu-hu-qwertz',
  'it-it-qwerty',
  'ja-jp-qwerty',
  'no-no-qwerty',
  'pl-pl-qwerty',
  'pt-br-qwerty',
  'sv-se-qwerty',
  'tr-tr-qwerty',
] as const;
export type RdpServerLayout = (typeof RDP_SERVER_LAYOUTS)[number];
export const rdpServerLayoutSchema = z.enum(RDP_SERVER_LAYOUTS);

/** A guest id on a VM provider: Proxmox VMIDs are numbers, other providers use names or UUIDs. */
export const vmRefSchema = z.string().trim().min(1).max(64).regex(/^[\w.:-]+$/);

export const createServerSchema = z.object({
  zoneId: z.string().min(1),
  hostname: z.string().min(1).max(253),
  address: z.string().min(1).max(253),
  connectionType: z.enum(['SSH', 'RDP', 'VNC']).default('RDP'),
  authMode: z.enum(['PASSWORD', 'KEY', 'VMWARE_TEMPLATE']).default('PASSWORD'),
  continuity: z.enum(['NONE', 'TMUX', 'SCREEN']).default('NONE'),
  vmTemplate: z.string().optional(),
  vmProviderId: z.string().optional(),
  // Guest id of this host on vmProviderId (Proxmox: the VMID) — lets sessions on
  // the host show the hypervisor's CPU and memory figures.
  vmRef: vmRefSchema.optional(),
  maxSessions: z.number().int().min(1).max(1000).default(1),
  // PASSWORD-auth RDP/VNC/SSH credentials — sealed into Server.credentialRef.
  username: z.string().max(255).optional(),
  password: z.string().max(1024).optional(),
  // RDP security mode passed to guacd (Windows NLA usually needs 'nla'; 'rdp' = no NLA → in-session login screen).
  security: z.enum(['any', 'nla', 'nla-ext', 'tls', 'rdp', 'vmconnect']).optional(),
  // Keyboard layout of the host itself. Omitted = the installation default.
  keyboardLayout: rdpServerLayoutSchema.optional(),
});
export type CreateServerDto = z.infer<typeof createServerSchema>;

export const updateServerSchema = z
  .object({
    address: z.string().min(1).max(253).optional(),
    connectionType: z.enum(['SSH', 'RDP', 'VNC']).optional(),
    authMode: z.enum(['PASSWORD', 'KEY', 'VMWARE_TEMPLATE']).optional(),
    continuity: z.enum(['NONE', 'TMUX', 'SCREEN']).optional(),
    vmTemplate: z.string().optional(),
    // null unlinks the host from its provider / guest; omitted leaves it be.
    vmProviderId: z.string().nullable().optional(),
    vmRef: vmRefSchema.nullable().optional(),
    maxSessions: z.number().int().min(1).max(1000).optional(),
    username: z.string().max(255).optional(),
    password: z.string().max(1024).optional(),
    security: z.enum(['any', 'nla', 'nla-ext', 'tls', 'rdp', 'vmconnect']).optional(),
    // null clears it back to the installation default; omitted leaves it be.
    keyboardLayout: rdpServerLayoutSchema.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateServerDto = z.infer<typeof updateServerSchema>;

// ── Server pools + autoscale ─────────────────────────────────────────────────
export const createPoolSchema = z.object({
  name: z.string().min(1).max(120),
  kind: z.enum(['SERVER', 'AGENT']).default('AGENT'),
  startupScript: z.string().optional(),
  enabled: z.boolean().default(true),
});
export type CreatePoolDto = z.infer<typeof createPoolSchema>;

export const updatePoolSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    startupScript: z.string().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdatePoolDto = z.infer<typeof updatePoolSchema>;

export const upsertAutoscaleSchema = z.object({
  mode: z.enum(['SCHEDULE', 'LOAD', 'ACTIVE_DIRECTORY']).default('SCHEDULE'),
  minStandby: z.number().int().min(0).default(0),
  maxInstances: z.number().int().min(1).default(1),
  perServerSessionLimit: z.number().int().min(1).default(1),
  checkinIntervalSec: z.number().int().min(10).default(60),
  downscaleBackoffSec: z.number().int().min(0).default(300),
  vmProviderId: z.string().optional(),
  dnsProviderId: z.string().optional(),
  schedules: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        hour: z.number().int().min(0).max(23),
        minStandby: z.number().int().min(0).default(0),
        maxInstances: z.number().int().min(1).default(1),
      }),
    )
    .max(168)
    .optional(),
});
export type UpsertAutoscaleDto = z.infer<typeof upsertAutoscaleSchema>;

// ── VM / DNS providers ───────────────────────────────────────────────────────
export const createVMProviderSchema = z.object({
  name: z.string().min(1).max(120),
  provider: z.enum([
    'AWS', 'AZURE', 'DIGITALOCEAN', 'GCP', 'HARVESTER', 'ORACLE',
    'NUTANIX', 'PROXMOX', 'VSPHERE', 'OPENSTACK', 'KUBEVIRT',
  ]),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});
export type CreateVMProviderDto = z.infer<typeof createVMProviderSchema>;

export const createDNSProviderSchema = z.object({
  name: z.string().min(1).max(120),
  provider: z.enum(['AWS', 'AZURE', 'DIGITALOCEAN', 'GCP', 'ORACLE']),
  zoneName: z.string().max(253).optional(),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});
export type CreateDNSProviderDto = z.infer<typeof createDNSProviderSchema>;

export const updateProviderSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    zoneName: z.string().max(253).optional(),
    config: z.record(z.unknown()).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateProviderDto = z.infer<typeof updateProviderSchema>;

// ── Webhooks ─────────────────────────────────────────────────────────────────
export const createWebhookSchema = z.object({
  name: z.string().min(1).max(120),
  url: z.string().url(),
  events: z.array(z.string().min(1)).min(1),
  secret: z.string().min(8).max(200).optional(),
  enabled: z.boolean().default(true),
});
export type CreateWebhookDto = z.infer<typeof createWebhookSchema>;

export const updateWebhookSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    url: z.string().url().optional(),
    events: z.array(z.string().min(1)).min(1).optional(),
    secret: z.string().min(8).max(200).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateWebhookDto = z.infer<typeof updateWebhookSchema>;

// ── Connectivity: connection proxy ────────────────────────────────────────────
export const createConnectionProxySchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['GUACAMOLE']).default('GUACAMOLE'),
  host: z.string().min(1).max(253).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});
export type CreateConnectionProxyDto = z.infer<typeof createConnectionProxySchema>;

export const updateConnectionProxySchema = z
  .object({
    host: z.string().min(1).max(253).optional(),
    port: z.number().int().min(1).max(65535).optional(),
    config: z.record(z.unknown()).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateConnectionProxyDto = z.infer<typeof updateConnectionProxySchema>;

// ── Connectivity: egress gateways ─────────────────────────────────────────────
export const createEgressGatewaySchema = z.object({
  name: z.string().min(1).max(120),
  provider: z.string().min(1).max(80),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});
export type CreateEgressGatewayDto = z.infer<typeof createEgressGatewaySchema>;

export const updateEgressGatewaySchema = z
  .object({
    config: z.record(z.unknown()).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateEgressGatewayDto = z.infer<typeof updateEgressGatewaySchema>;

// ── Connectivity: web filter ───────────────────────────────────────────────────
export const createWebFilterSchema = z.object({
  name: z.string().min(1).max(120),
  categories: z.record(z.unknown()).default({}),
  cacheTtl: z.number().int().min(60).max(86400).default(3600),
  enabled: z.boolean().default(false),
});
export type CreateWebFilterDto = z.infer<typeof createWebFilterSchema>;

export const updateWebFilterSchema = z
  .object({
    categories: z.record(z.unknown()).optional(),
    cacheTtl: z.number().int().min(60).max(86400).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateWebFilterDto = z.infer<typeof updateWebFilterSchema>;

// ── Connectivity: browser isolation ──────────────────────────────────────────
export const createBrowserIsolationSchema = z.object({
  name: z.string().min(1).max(120),
  forwardProxy: z.string().max(80).optional(),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(false),
});
export type CreateBrowserIsolationDto = z.infer<typeof createBrowserIsolationSchema>;

export const updateBrowserIsolationSchema = z
  .object({
    forwardProxy: z.string().max(80).optional(),
    config: z.record(z.unknown()).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateBrowserIsolationDto = z.infer<typeof updateBrowserIsolationSchema>;

// ── Windows / RDS workspaces ──────────────────────────────────────────────────
// RemoteApp entries published from an RDS farm or a single Windows server.
export const createRemoteAppSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().min(1).max(200),
  path: z.string().min(1).max(500),
  args: z.string().max(500).optional(),
});
export type CreateRemoteAppDto = z.infer<typeof createRemoteAppSchema>;

// ── Banners & watermarks ──────────────────────────────────────────────────────
// Session overlay policy (compliance banner + forensic watermark). The viewer
// renders the watermark text — including dynamic tokens like {{user}} — diagonally
// across the stream so screen captures carry an attributable mark.
export const upsertWatermarkSchema = z.object({
  scope: z.enum(['USER', 'GROUP', 'WORKSPACE']).default('WORKSPACE'),
  refId: z.string().min(1).optional(),
  bannerText: z.string().max(200).optional(),
  bannerColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #rrggbb hex color')
    .optional(),
  watermarkText: z.string().max(200).optional(),
  watermarkOpacity: z.number().min(0).max(1).default(0.15),
});
export type UpsertWatermarkDto = z.infer<typeof upsertWatermarkSchema>;

// ── Log forwarding (SIEM) ─────────────────────────────────────────────────────
// Ships audit + container logs to an external collector. The API can render a
// ready-to-run Fluent Bit config for the chosen target (open-source shipper).
export const upsertLogForwarderSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['syslog', 'splunk_hec', 'elasticsearch', 'loki', 'http']),
  endpoint: z.string().url().max(500).optional(),
  // Secret-looking fields (token, password, …) are sealed server-side into the
  // row's `secretRef` column; only a redacted copy is persisted in `config`.
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(false),
});
export type UpsertLogForwarderDto = z.infer<typeof upsertLogForwarderSchema>;

export const updateLogForwarderSchema = upsertLogForwarderSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateLogForwarderDto = z.infer<typeof updateLogForwarderSchema>;

// ── Session control (pause / resume / resize) ─────────────────────────────────
export const resizeSessionSchema = z.object({
  width: z.number().int().min(320).max(7680),
  height: z.number().int().min(240).max(4320),
});
export type ResizeSessionDto = z.infer<typeof resizeSessionSchema>;

// ── Image registries & marketplace ────────────────────────────────────────────
export const createRegistrySchema = z.object({
  name: z.string().min(1).max(120),
  url: z.string().url(),
  type: z.enum(['FIRST_PARTY', 'THIRD_PARTY']).default('THIRD_PARTY'),
  enabled: z.boolean().default(true),
});
export type CreateRegistryDto = z.infer<typeof createRegistrySchema>;

export const updateRegistrySchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    url: z.string().url().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateRegistryDto = z.infer<typeof updateRegistrySchema>;

// Install a registry entry → creates an Image (and optionally a Workspace).
export const installRegistryEntrySchema = z.object({
  createWorkspace: z.boolean().default(false),
  // edit-before-install overrides
  friendlyName: z.string().min(1).max(120).optional(),
  categories: z.array(z.string()).optional(),
  /** Override the docker image (e.g. pick a specific channel/tag). */
  imageOverride: z.string().min(1).max(300).optional(),
});
export type InstallRegistryEntryDto = z.infer<typeof installRegistryEntrySchema>;

// ── Licensing ──────────────────────────────────────────────────────────────────
export const upsertLicenseSchema = z.object({
  type: z.enum(['CONCURRENT', 'NAMED_USER']).default('CONCURRENT'),
  seats: z.number().int().min(1).max(1_000_000).default(5),
  concurrentSessions: z.number().int().min(1).max(1_000_000).default(5),
  issuedTo: z.string().max(200).optional(),
  notBefore: z.coerce.date().optional(),
  notAfter: z.coerce.date().optional(),
  features: z.record(z.unknown()).default({}),
});
export type UpsertLicenseDto = z.infer<typeof upsertLicenseSchema>;

// Activate an Ed25519-signed offline license key.
export const activateLicenseSchema = z.object({
  licenseKey: z.string().min(1).max(8000),
});
export type ActivateLicenseDto = z.infer<typeof activateLicenseSchema>;

// ── Settings: branding + general + config import/export ───────────────────────
export const upsertBrandingSchema = z.object({
  productName: z.string().min(1).max(120).optional(),
  logoUrl: z.string().url().max(1000).optional().or(z.literal('')),
  faviconUrl: z.string().url().max(1000).optional().or(z.literal('')),
  loginBackgroundUrl: z.string().url().max(1000).optional().or(z.literal('')),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #rrggbb hex color').optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a #rrggbb hex color').optional(),
  customCss: z.string().max(20000).optional().or(z.literal('')),
});
export type UpsertBrandingDto = z.infer<typeof upsertBrandingSchema>;

export const upsertSettingsSchema = z.object({
  settings: z.array(z.object({ key: z.string().min(1).max(120), value: z.unknown() })).max(100),
});
export type UpsertSettingsDto = z.infer<typeof upsertSettingsSchema>;

export const importConfigSchema = z.object({
  branding: upsertBrandingSchema.optional(),
  settings: z.array(z.object({ key: z.string().min(1).max(120), value: z.unknown() })).max(100).optional(),
});
export type ImportConfigDto = z.infer<typeof importConfigSchema>;

// ── Host agent: server auto-register + heartbeat (availability) ──────────────
export const registerServerAgentSchema = z.object({
  hostname: z.string().min(1).max(255),
  address: z.string().min(1).max(255),
  connectionType: z.enum(['RDP', 'VNC', 'SSH']).default('RDP'),
  zoneId: z.string().optional(),
  maxSessions: z.number().int().min(1).max(1000).optional(),
  os: z.string().max(255).optional(),
  version: z.string().max(64).optional(),
});
export type RegisterServerAgentDto = z.infer<typeof registerServerAgentSchema>;

export const serverAgentHeartbeatSchema = z.object({
  hostname: z.string().min(1).max(255),
  version: z.string().max(64).optional(),
  sessions: z.number().int().min(0).max(100000).optional(),
});
export type ServerAgentHeartbeatDto = z.infer<typeof serverAgentHeartbeatSchema>;

export const serverAgentTunnelSchema = z.object({
  hostname: z.string().min(1).max(255),
});
export type ServerAgentTunnelDto = z.infer<typeof serverAgentTunnelSchema>;

// ── Feedback / bug reports ───────────────────────────────────────────────────
export const createFeedbackSchema = z.object({
  kind: z.enum(['BUG', 'FEEDBACK']).default('FEEDBACK'),
  message: z.string().min(1).max(5000),
  pageUrl: z.string().max(2000).optional(),
  // Optional screenshot as a data URL (client compresses/resizes first).
  screenshot: z.string().max(8_000_000).optional(),
});
export type CreateFeedbackDto = z.infer<typeof createFeedbackSchema>;

export const updateFeedbackSchema = z
  .object({
    status: z.enum(['OPEN', 'IN_PROGRESS', 'FIXED', 'WONTFIX']).optional(),
    // Appends to the collaboration thread (admins/agents triaging the item).
    note: z.string().min(1).max(5000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
export type UpdateFeedbackDto = z.infer<typeof updateFeedbackSchema>;
