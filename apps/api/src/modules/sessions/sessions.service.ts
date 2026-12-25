import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '@asha/config';
import { ENV } from '../../common/env.module';
import { type CreateSessionDto, OBSERVATION_DISCLOSURE_VERSION } from '@asha/contracts';
import { prisma } from '@asha/db';
import {
  type DlpPolicy,
  type GpuConfig,
  type ProvisionCommand,
  RedisChannels,
  type RunConfig,
  type SessionControlCommand,
  type SessionObservedEvent,
  type SessionSidecar,
  type StreamProfile,
} from '@asha/events';
import { AuditService } from '../../common/audit.service';
import type { AuthUser } from '../../common/decorators';
import { fileTransferFromDlp, type FileTransferSwitches } from '../../common/file-transfer';
import { guacJoinKey, PROXY_RECORD_TTL_SEC, proxyRecordKey } from '../../common/proxy-record';
import { workspaceAccessWhere } from '../workspaces/workspace-access.where';
import { RbacService } from '../../common/rbac.service';
import { RedisService } from '../../common/redis.service';
import { resolveTokens, type TokenContext } from '../../common/tokens';
import { ConnectivityRenderService } from '../connectivity/connectivity-render.service';
import { LicensingService } from '../licensing/licensing.service';
import { TariffsService } from '../tariffs/tariffs.service';
import { ServersService } from '../servers/servers.service';
import { StorageService } from '../storage/storage.service';
import { WatermarksService } from '../watermarks/watermarks.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { SchedulerService } from './scheduler.service';

const SESSION_STATUSES = new Set([
  'REQUESTED', 'SCHEDULED', 'PROVISIONING', 'RUNNING', 'DEGRADED', 'PAUSED', 'TERMINATING', 'DESTROYED', 'ERROR',
]);

/**
 * One entry of `asha:obs:watch:<kasmId>`, as ObservationService writes it. Read
 * here rather than imported: ObservationService already depends on this service,
 * and a shared type would only be worth a module cycle if it were bigger.
 */
interface ObservationHold {
  observerUserId: string;
  observerName: string;
  since: string;
  expiresAt: number;
}

@Injectable()
export class SessionsService {
  constructor(
    private readonly scheduler: SchedulerService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    @Optional() private readonly render?: ConnectivityRenderService,
    // Optional so unit tests can construct the service without the webhook deps;
    // when present, domain events fan out to subscribed webhooks.
    @Optional() private readonly webhooks?: WebhooksService,
    // Optional so unit tests can construct the service without licensing;
    // when present, the per-org session cap is enforced before launch.
    @Optional() private readonly licensing?: LicensingService,
    // Optional: when present, enabled cloud StorageMappings mount via rclone sidecars.
    @Optional() private readonly storage?: StorageService,
    // Optional: opens server-backed (RDP/VNC/SSH) sessions for non-container
    // workspaces by reusing the fixed-server connect path.
    @Optional() private readonly servers?: ServersService,
    // Optional: per-user time tariffs gate launch + cap session duration.
    @Optional() private readonly tariffs?: TariffsService,
    // Optional (kept LAST so positional unit-test construction is unaffected):
    // resolves a caller's effective permissions for the owner-vs-any terminate
    // check the route guard can't make (it has no row-level session context).
    @Optional() private readonly rbac?: RbacService,
    // Optional, and after `rbac` so positional unit-test construction is
    // unaffected: mints the short-lived stream token handed to the browser.
    @Optional() private readonly jwt?: JwtService,
    @Optional() @Inject(ENV) private readonly env?: Env,
    // Optional, and last for the same reason: resolves the banner/watermark the
    // viewer paints over the desktop (see `notice`).
    @Optional() private readonly watermarks?: WatermarksService,
  ) {}

  /**
   * Hand the caller a connection URL whose stream token is valid NOW.
   *
   * The token is minted once, when the agent reports the session RUNNING, and
   * stored inside `connectionUrl`. It lives for SESSION_TOKEN_TTL (120s by
   * default), which was harmless while the Traefik gate accepted everything —
   * but the gate validates the token now, so the stored URL stops working two
   * minutes after launch and every later visit to a still-running desktop is
   * refused. Re-signing when the viewer asks to connect keeps the token
   * short-lived without tying the life of the desktop to it.
   */
  private async withFreshStreamToken<T extends { id: string; kasmId: string | null; connectionUrl: string | null }>(
    session: T,
  ): Promise<T> {
    if (!session.connectionUrl || !this.jwt || !this.env) return session;
    if (!session.connectionUrl.includes('token=')) return session;
    try {
      const token = await this.jwt.signAsync(
        { sid: session.id, kasmId: session.kasmId },
        { secret: this.env.SESSION_TOKEN_SECRET, expiresIn: this.env.SESSION_TOKEN_TTL },
      );
      // Swap the token in place rather than rebuilding the URL: URL/searchParams
      // re-encodes everything it round-trips, and `path=session/<id>/websockify`
      // — which the KasmVNC client reads to find its websocket — would come back
      // percent-escaped.
      return {
        ...session,
        connectionUrl: session.connectionUrl.replace(/([?&]token=)[^&]*/, `$1${encodeURIComponent(token)}`),
      };
    } catch {
      // A malformed stored URL must not make the session unreadable.
      return session;
    }
  }

  async create(user: AuthUser, dto: CreateSessionDto) {
    // License gate first — refuse before we allocate any resources.
    await this.licensing?.assertCanLaunch(user.orgId, user.sub);
    // Tariff gate — refuse when the user's time budget is used up or their
    // plan's concurrency cap is hit, before we allocate any resources.
    await this.tariffs?.assertWithinTariff(user);
    // Per-group concurrency gate — refuse if the user's most restrictive group
    // cap would be exceeded, before we allocate any resources.
    await this.assertWithinGroupConcurrencyLimit(user.sub, user.orgId);

    const workspace = await prisma.workspace.findUnique({
      where: { id: dto.workspaceId },
      include: { image: true },
    });
    if (!workspace || !workspace.enabled) throw new NotFoundException('Workspace not available');

    // The catalog endpoint filters by access grant, but the workspace id travels
    // in the request body — so filtering only the list lets any user launch a
    // workspace they were never granted simply by naming its id. Apply the same
    // grant rule here, where it actually gates the resource.
    await this.assertWorkspaceGranted(user, workspace.id);

    // Server-backed workspaces (Windows desktops, etc.) connect to a fixed
    // RDP/VNC/SSH host via the connection-proxy — NOT a container. Reuse the
    // server connect path so "launch from My Workspace" behaves like a Static
    // Server. (A missing type is legacy = container.)
    if (workspace.type && workspace.type !== 'CONTAINER') {
      if (!workspace.serverId) {
        throw new BadRequestException('This workspace has no server configured. Edit it and choose a server.');
      }
      if (!this.servers) throw new BadRequestException('Server connections are unavailable.');
      const conn = await this.servers.connect(user, workspace.serverId, { dlp: workspace.dlp });
      // `servers.connect` knows nothing about workspaces or tariffs, so it
      // creates the session without a lifetime cap. Stamp the same caps a
      // container launch gets — otherwise maxDurationMinutes, the tariff's
      // maxSessionMinutes and the remaining budget are ALL silently ignored for
      // every server-backed workspace, and only the idle reaper ever ends it.
      const serverExpiresAt = await this.launchExpiry(user, workspace);
      if (serverExpiresAt) {
        await prisma.session.update({ where: { id: conn.sessionId }, data: { expiresAt: serverExpiresAt } });
      }
      await this.webhooks?.dispatch(user.orgId, 'session.created', {
        sessionId: conn.sessionId,
        workspaceId: workspace.id,
        userId: user.sub,
      });
      return prisma.session.findUnique({ where: { id: conn.sessionId } });
    }

    // Zone precedence: explicit request → the workspace's preferred zone → a zone
    // that currently has a LIVE agent → the org default → any zone. Every lookup
    // is scoped to the launching user's org (tenant isolation) so a launch can
    // never resolve to another org's — or a stale/junk — zone.
    //
    // Preferring a zone with a live agent is what stops the recurring failure:
    // historically a workspace with no explicit zone fell back to whichever zone
    // was flagged `isDefault`, and if an admin (or a bad seed) left that flag on a
    // zone with no online agent, the session was created there, no agent ever
    // picked it up, and it silently sat until the reaper failed it with the
    // opaque "Launch timed out before the workspace became ready".
    const orgId = user.orgId;
    const zonePref = dto.zoneId ?? workspace.zoneId ?? null;
    const zone =
      (zonePref
        ? await prisma.deploymentZone.findFirst({ where: { id: zonePref, orgId } })
        : ((await this.scheduler.pickZoneWithLiveAgent(orgId)) ??
          (await prisma.deploymentZone.findFirst({ where: { orgId, isDefault: true } })))) ??
      (await prisma.deploymentZone.findFirst({ where: { orgId } }));
    if (!zone) throw new BadRequestException('No deployment zone available');

    const protocol = workspace.image?.protocol ?? 'KASMVNC';
    const connectionType =
      protocol === 'KASMVNC' ? 'KASMVNC'
      : protocol === 'WEBRTC' ? 'NEKO_WEBRTC'
      : 'GUAC_RDP';
    const expiresAt = await this.launchExpiry(user, workspace);

    // Instant delivery: hand over a pre-warmed (staged) RUNNING session instead
    // of a cold provision when one is ready. Placed AFTER every launch gate
    // (license/tariff/group) so claiming can never bypass a quota, and after the
    // zone resolution so an explicitly requested zone is honoured.
    const claimed = await this.claimStagedSession(user, workspace.id, dto, zone.id, expiresAt);
    if (claimed) return claimed;

    const session = await prisma.session.create({
      data: {
        orgId: user.orgId,
        userId: user.sub,
        workspaceId: workspace.id,
        imageId: workspace.imageId,
        zoneId: zone.id,
        status: 'REQUESTED',
        connectionType,
        workspaceName: workspace.friendlyName,
        imageName: workspace.image?.friendlyName,
        launchValues: (dto.launchValues ?? {}) as object,
        expiresAt,
        lastKeepaliveAt: new Date(),
      },
    });

    const agent = await this.scheduler.pickAgent(zone.id);
    if (agent) {
      // The scheduler may spill over to another zone (cross-zone fallback) when
      // the requested zone has no fresh agent with spare capacity. An agent only
      // subscribes to ITS OWN zone's Redis channels, so we MUST align the session
      // and the provision/destroy/control channel to the chosen agent's zone —
      // otherwise the provision command is published to `provision(<requested
      // zone>)`, which no agent is listening on, and the launch hangs until the
      // reaper fails it ("Launch timed out before the workspace became ready").
      let provisionZoneName = zone.name;
      const scheduleData: { status: 'SCHEDULED'; agentId: string; zoneId?: string } = {
        status: 'SCHEDULED',
        agentId: agent.id,
      };
      if (agent.zoneId && agent.zoneId !== zone.id) {
        const agentZone = await prisma.deploymentZone.findUnique({
          where: { id: agent.zoneId },
          select: { name: true },
        });
        if (agentZone) {
          provisionZoneName = agentZone.name;
          scheduleData.zoneId = agent.zoneId;
        }
      }
      await prisma.session.update({ where: { id: session.id }, data: scheduleData });
      const tokenCtx: TokenContext = {
        username: user.email.split('@')[0],
        email: user.email,
        customAttributes: (dto.launchValues ?? {}) as Record<string, unknown>,
      };
      await this.dispatchProvision(session.id, provisionZoneName, workspace, protocol, tokenCtx, user.sub);
    } else {
      // No ONLINE agent in ANY of the org's zones could take this session. Fail
      // LOUDLY and immediately instead of leaving it REQUESTED to time out after
      // minutes with the opaque "Launch timed out before the workspace became
      // ready": mark it ERROR with an actionable reason and surface a 503 so the
      // user — and the UI — know exactly what's wrong and what to do.
      const reason =
        'No deployment agent is online to run this workspace. Ask an administrator to ' +
        'check that an agent is connected and healthy, then launch again.';
      await prisma.session.update({
        where: { id: session.id },
        data: { status: 'ERROR', errorMessage: reason },
      });
      await this.audit.record({
        orgId: user.orgId,
        actorUserId: user.sub,
        action: 'session.create',
        targetType: 'Session',
        targetId: session.id,
        metadata: { workspace: workspace.name, outcome: 'no-agent-available' },
      });
      throw new ServiceUnavailableException(reason);
    }

    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.sub,
      action: 'session.create',
      targetType: 'Session',
      targetId: session.id,
      metadata: { workspace: workspace.name },
    });

    await this.webhooks?.dispatch(user.orgId, 'session.created', {
      sessionId: session.id,
      workspaceId: workspace.id,
      userId: user.sub,
    });

    return prisma.session.findUnique({ where: { id: session.id } });
  }

  /**
   * Enforce the launching user's GROUP-level `maxConcurrentSessions` cap. A user
   * may belong to several groups; the effective limit is the MOST RESTRICTIVE
   * (minimum) positive `maxConcurrentSessions` across their memberships. If no
   * group sets a positive limit, there is no group cap and the check is skipped
   * (the API only accepts positive/null, so a stray 0 from a direct DB write is
   * treated as "no cap" rather than a permanent lockout). The per-org license
   * cap is enforced separately in `create()`.
   */
  /**
   * Refuse to launch a workspace the caller was not granted. The predicate is
   * shared with `WorkspacesService.launchableForUser`, which filters the catalog
   * — see `workspace-access.where` for the rules. It used to be a second copy of
   * the same conditions here, which is how a guard drifts away from the listing
   * it is supposed to mirror. System admins bypass, as everywhere else.
   */
  private async assertWorkspaceGranted(user: AuthUser, workspaceId: string) {
    if (user.isSystemAdmin) return;

    const [memberships, isolation] = await Promise.all([
      prisma.userGroup.findMany({ where: { userId: user.sub }, select: { groupId: true } }),
      prisma.setting.findUnique({
        where: {
          scope_orgId_zoneId_key: {
            scope: 'ORG',
            orgId: user.orgId,
            zoneId: '',
            key: 'isolation.denyByDefault',
          },
        },
        select: { valueJson: true },
      }),
    ]);

    const granted = await prisma.workspace.findFirst({
      where: {
        id: workspaceId,
        ...workspaceAccessWhere({
          userId: user.sub,
          groupIds: memberships.map((m) => m.groupId),
          denyByDefault: isolation?.valueJson !== false,
        }),
      },
      select: { id: true },
    });
    // Same shape as an unknown id, so this cannot be used to probe which
    // workspaces exist in the org.
    if (!granted) throw new NotFoundException('Workspace not available');
  }

  private async assertWithinGroupConcurrencyLimit(userId: string, orgId: string) {
    const memberships = await prisma.userGroup.findMany({
      where: { userId, orgId },
      select: { group: { select: { maxConcurrentSessions: true } } },
    });
    const limits = memberships
      .map((m) => m.group?.maxConcurrentSessions)
      .filter((v): v is number => typeof v === 'number' && v > 0);
    if (limits.length === 0) return; // no group sets a cap → no group-level limit

    const effectiveLimit = Math.min(...limits);
    // Scope the count by orgId too — matches the licensing service convention and
    // is correct even if a user identity ever spans tenants.
    const activeCount = await prisma.session.count({
      where: { orgId, userId, status: { notIn: ['DESTROYED', 'TERMINATING', 'ERROR'] } },
    });
    if (activeCount >= effectiveLimit) {
      throw new ForbiddenException(
        `Concurrent session limit reached: your group allows at most ${effectiveLimit} active session${effectiveLimit === 1 ? '' : 's'}.`,
      );
    }
  }

  /**
   * Try to hand the launching user a pre-warmed (staged) session instead of a
   * cold provision. Runs strictly AFTER the license/tariff/group gates in
   * create() so a claim can never bypass a quota. Only unclaimed (userId null)
   * RUNNING pool sessions qualify; the claim is an atomic conditional update so
   * two users can never win the same session. On claim the user's clock starts
   * fresh: expiresAt from THEIR caps, startedAt/consumedSeconds reset so the
   * warm-up period is never billed to them.
   *
   * Zone semantics: an explicitly requested zone (dto.zoneId) is honoured
   * strictly; otherwise any ready session qualifies, preferring the zone the
   * cold launch would have targeted.
   */
  private async claimStagedSession(
    user: AuthUser,
    workspaceId: string,
    dto: CreateSessionDto,
    resolvedZoneId: string,
    expiresAt: Date | null,
  ) {
    const candidates = await prisma.session.findMany({
      where: {
        orgId: user.orgId,
        workspaceId,
        userId: null,
        stagingId: { not: null },
        status: 'RUNNING',
        // Never hand out a session whose agent has gone dark — its container is
        // unreachable, so the user would get a broken desktop. The reconciler
        // retires these; here we simply skip them.
        agent: { status: 'ONLINE' },
        ...(dto.zoneId ? { zoneId: dto.zoneId } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 5,
    });
    if (candidates.length === 0) return null;
    candidates.sort(
      (a, b) => Number(b.zoneId === resolvedZoneId) - Number(a.zoneId === resolvedZoneId),
    );

    const now = new Date();
    for (const c of candidates) {
      const { count } = await prisma.session.updateMany({
        where: { id: c.id, userId: null, status: 'RUNNING' },
        data: {
          userId: user.sub,
          expiresAt,
          startedAt: now,
          consumedSeconds: 0,
          lastKeepaliveAt: now,
          launchValues: (dto.launchValues ?? {}) as object,
        },
      });
      if (count === 0) continue; // raced by a concurrent claimer — next candidate

      // Refresh the connection-proxy record: its 3600s TTL (set at RUNNING) may
      // have lapsed while the session sat warm, and the claimer should be
      // stamped on it. Read-modify-write keeps agent-supplied fields (RDP/SSH
      // credentials) we can't reconstruct from the session row.
      const key = proxyRecordKey(c.kasmId);
      const rec = await this.redis.get<Record<string, unknown>>(key);
      if (rec) {
        await this.redis.set(key, { ...rec, userId: user.sub }, PROXY_RECORD_TTL_SEC);
      } else if (c.internalHost) {
        const claimed = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { dlp: true } });
        await this.redis.set(
          key,
          {
            sessionId: c.id,
            kasmId: c.kasmId,
            orgId: c.orgId,
            userId: user.sub,
            protocol:
              c.connectionType === 'GUAC_RDP' ? 'RDP'
              : c.connectionType === 'GUAC_VNC' ? 'VNC'
              : c.connectionType === 'GUAC_SSH' ? 'SSH'
              : 'KASMVNC',
            internalHost: c.internalHost,
            internalPort: c.port ?? undefined,
            status: 'RUNNING',
            fileTransfer: fileTransferFromDlp(claimed?.dlp),
          },
          PROXY_RECORD_TTL_SEC,
        );
      }

      await this.audit.record({
        orgId: user.orgId,
        actorUserId: user.sub,
        action: 'session.create',
        targetType: 'Session',
        targetId: c.id,
        metadata: { staged: true, stagingId: c.stagingId },
      });
      await this.webhooks?.dispatch(user.orgId, 'session.created', {
        sessionId: c.id,
        workspaceId,
        userId: user.sub,
      });
      return prisma.session.findUnique({ where: { id: c.id } });
    }
    return null;
  }

  /**
   * Provision one pre-warmed pool session for a SessionStaging rule (called by
   * the StagingReconcilerService). Mirrors the container path of create() minus
   * the user gates: the session is created with userId NULL (unclaimed) and
   * stagingId set, expiresAt null (the claimer's caps apply at claim), and the
   * container's env/label tokens resolve against a neutral "staged" identity —
   * per-user token interpolation is inherently unavailable for pre-warmed
   * sessions (the future owner is unknown at provision time).
   *
   * Never leaves an ERROR row behind: on a failed dispatch the just-created row
   * is deleted so the reconciler's counts stay clean, and the failure reason is
   * returned for the rule's lastError.
   */
  async createStaged(rule: {
    id: string;
    orgId: string;
    workspaceId: string;
    zoneId: string;
  }): Promise<{ ok: true; sessionId: string } | { ok: false; reason: string }> {
    const workspace = await prisma.workspace.findFirst({
      where: { id: rule.workspaceId, orgId: rule.orgId },
      include: { image: true },
    });
    if (!workspace || !workspace.enabled) return { ok: false, reason: 'Workspace not available' };
    if (workspace.type && workspace.type !== 'CONTAINER') {
      return { ok: false, reason: 'Only container workspaces can be staged' };
    }
    const zone = await prisma.deploymentZone.findFirst({
      where: { id: rule.zoneId, orgId: rule.orgId },
    });
    if (!zone) return { ok: false, reason: 'Zone not found' };

    // A pre-warmed container is provisioned under a neutral "staged" identity —
    // the future owner is unknown. If the org mounts per-user paths (tokenised
    // {username}/{email}/{custom_attribute_*} in a volume/file mapping, or a
    // user-scoped file mapping), the same host path would be shared across every
    // claimer (data leak) and per-user files would be silently missing. Refuse
    // to stage such a workspace instead of shipping a cross-user hazard.
    const mountBlock = await this.stagingMountConflict(rule.orgId);
    if (mountBlock) return { ok: false, reason: mountBlock };

    const protocol = workspace.image?.protocol ?? 'KASMVNC';
    const connectionType =
      protocol === 'KASMVNC' ? 'KASMVNC'
      : protocol === 'WEBRTC' ? 'NEKO_WEBRTC'
      : 'GUAC_RDP';

    const session = await prisma.session.create({
      data: {
        orgId: rule.orgId,
        userId: null,
        stagingId: rule.id,
        workspaceId: workspace.id,
        imageId: workspace.imageId,
        zoneId: zone.id,
        status: 'REQUESTED',
        connectionType,
        workspaceName: workspace.friendlyName,
        imageName: workspace.image?.friendlyName,
        expiresAt: null,
        lastKeepaliveAt: new Date(),
      },
    });

    const agent = await this.scheduler.pickAgent(zone.id);
    if (!agent) {
      // No capacity — remove the seconds-old row instead of parking an ERROR.
      await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      return { ok: false, reason: `No ONLINE agent available in zone "${zone.name}"` };
    }

    // Same cross-zone alignment as create(): the agent only listens on its own
    // zone's channels.
    let provisionZoneName = zone.name;
    const scheduleData: { status: 'SCHEDULED'; agentId: string; zoneId?: string } = {
      status: 'SCHEDULED',
      agentId: agent.id,
    };
    if (agent.zoneId && agent.zoneId !== zone.id) {
      const agentZone = await prisma.deploymentZone.findUnique({
        where: { id: agent.zoneId },
        select: { name: true },
      });
      if (agentZone) {
        provisionZoneName = agentZone.name;
        scheduleData.zoneId = agent.zoneId;
      }
    }
    await prisma.session.update({ where: { id: session.id }, data: scheduleData });

    const tokenCtx: TokenContext = {
      username: 'staged',
      email: 'staged@asha.local',
      customAttributes: {},
    };
    try {
      await this.dispatchProvision(session.id, provisionZoneName, workspace, protocol, tokenCtx, '');
    } catch (e) {
      // dispatchProvision marked the row ERROR (bus down) — retire it entirely
      // and release the slot the scheduler reserved.
      await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      await prisma.agent.updateMany({
        where: { id: agent.id, currentSessions: { gt: 0 } },
        data: { currentSessions: { decrement: 1 } },
      });
      return { ok: false, reason: (e as Error).message };
    }

    await this.audit.record({
      orgId: rule.orgId,
      actorUserId: 'system',
      action: 'session.stage',
      targetType: 'Session',
      targetId: session.id,
      metadata: { stagingId: rule.id, workspace: workspace.name },
    });
    return { ok: true, sessionId: session.id };
  }

  /**
   * Detect whether an org's mounts are per-user, which makes its workspaces
   * unsafe to pre-warm under a shared identity. Returns an actionable reason
   * string when staging must be refused, or null when the org's mounts are
   * user-agnostic. Also used by StagingService before it accepts a rule so the
   * admin sees the problem at configuration time, not just in the reconciler log.
   */
  async stagingMountConflict(orgId: string): Promise<string | null> {
    const TOKEN = /\{[a-zA-Z0-9_]+\}/;
    const [volumes, fileMappings] = await Promise.all([
      prisma.volumeMapping.findMany({ where: { orgId }, select: { hostPath: true, destPath: true } }),
      prisma.fileMapping.findMany({
        where: { orgId, target: 'CONTAINER' },
        select: { sourcePath: true, destPath: true, userId: true },
      }),
    ]);
    if (volumes.some((v) => TOKEN.test(v.hostPath) || TOKEN.test(v.destPath))) {
      return 'This org uses per-user volume mounts ({username}/{email}/…), which cannot be shared across pre-warmed sessions. Remove the tokens or disable staging for these workspaces.';
    }
    if (fileMappings.some((f) => f.userId !== null)) {
      return 'This org has user-scoped file mappings that a pre-warmed session cannot carry. Disable staging for affected workspaces.';
    }
    if (fileMappings.some((f) => TOKEN.test(f.sourcePath) || TOKEN.test(f.destPath))) {
      return 'This org uses per-user file mounts ({username}/{email}/…), which cannot be shared across pre-warmed sessions. Remove the tokens or disable staging.';
    }
    return null;
  }

  /** Build rclone mount sidecars from the org's enabled cloud StorageMappings (E2). */
  private async resolveStorageSidecars(orgId: string, tokenCtx: TokenContext): Promise<SessionSidecar[]> {
    if (!this.storage) return [];
    const typeByKind: Record<string, string> = {
      S3: 's3',
      DROPBOX: 'dropbox',
      GDRIVE: 'drive',
      NEXTCLOUD: 'webdav',
      ONEDRIVE: 'onedrive',
    };
    const mappings = await prisma.storageMapping.findMany({ where: { orgId, enabled: true } });
    const sidecars: SessionSidecar[] = [];
    for (const m of mappings) {
      const cfg = ((await this.storage.resolveStorageConfig(orgId, m.id)) ?? {}) as Record<string, unknown>;
      const type = typeByKind[m.kind] ?? String(cfg.type ?? '');
      if (!type) continue;
      // rclone reads RCLONE_CONFIG_<REMOTE>_<KEY> env to define remote "REMOTE".
      const env: Record<string, string> = { RCLONE_CONFIG_REMOTE_TYPE: type };
      for (const [k, v] of Object.entries(cfg)) {
        if (v == null || typeof v === 'object') continue;
        if (['bucket', 'path', 'remotePath', 'type'].includes(k)) continue;
        env[`RCLONE_CONFIG_REMOTE_${k.toUpperCase()}`] = String(v);
      }
      const sub = String(cfg.bucket ?? cfg.path ?? cfg.remotePath ?? '');
      const mountPath = resolveTokens({ p: m.mountPath }, tokenCtx).p;
      sidecars.push({
        image: process.env.ASHA_RCLONE_IMAGE ?? 'rclone/rclone:latest',
        env,
        cmd: ['mount', `REMOTE:${sub}`, mountPath, '--allow-other', '--vfs-cache-mode', 'writes', '--no-modtime'],
        capAdd: ['SYS_ADMIN'],
        devices: ['/dev/fuse'],
      });
    }
    return sidecars;
  }

  private async dispatchProvision(
    sessionId: string,
    zoneName: string,
    workspace: {
      id: string;
      orgId: string;
      image: { dockerImage: string; runConfigDefaults: unknown; protocol?: string } | null;
      dockerConfig: unknown;
      coresLimit: number | null;
      memLimitMb: number | null;
      gpuCount: number;
      gpu?: unknown;
      dlp?: unknown;
      webFilterId?: string | null;
      egressGatewayId?: string | null;
      browserIsolationId?: string | null;
    },
    protocol: 'KASMVNC' | 'RDP' | 'VNC' | 'SSH' | 'WEBRTC',
    tokenCtx: TokenContext,
    userId: string,
  ) {
    const session = await prisma.session.findUnique({ where: { id: sessionId } });
    if (!session) return;

    const defaults = (workspace.image?.runConfigDefaults ?? {}) as { ports?: number[] };
    const dockerCfg = (workspace.dockerConfig ?? {}) as {
      shmSize?: string;
      /** Host device paths to pass through, e.g. "/dev/video0", "/dev/bus/usb", "/dev/pcsc". */
      devices?: string[];
      audioImage?: string;
      printerImage?: string;
      env?: Record<string, string>;
      labels?: Record<string, string>;
      capAdd?: string[];
      capDrop?: string[];
      securityOpt?: string[];
      privileged?: boolean;
      restartPolicy?: 'no' | 'always' | 'unless-stopped' | 'on-failure';
    };
    const gpu = (workspace.gpu ?? {}) as GpuConfig;
    const dlp = (workspace.dlp ?? {}) as DlpPolicy;
    // Neko (WEBRTC) listens on 8080; all other images use the image's default (6901).
    const defaultPort = protocol === 'WEBRTC' ? 8080 : 6901;
    // Admin-defined container env + labels are token-interpolated against the
    // launching user ({username}, {email}, {custom_attribute_*}).
    const customEnv = resolveTokens(dockerCfg.env ?? {}, tokenCtx);
    const customLabels = resolveTokens(dockerCfg.labels ?? {}, tokenCtx);
    // E1/E4: propagate admin-defined host volume + file mappings into the session.
    // hostPath/sourcePath/destPath support {username}/{email}/{custom_attribute_*} tokens.
    const [volumeMappings, fileMappings] = await Promise.all([
      prisma.volumeMapping.findMany({ where: { orgId: workspace.orgId } }),
      // E3: org-wide (userId null) + user-scoped file mappings for the launching user.
      prisma.fileMapping.findMany({
        where: { orgId: workspace.orgId, target: 'CONTAINER', OR: [{ userId: null }, { userId }] },
      }),
    ]);
    const storageVolumes = [
      ...volumeMappings.map((m) => {
        const i = resolveTokens({ s: m.hostPath, t: m.destPath }, tokenCtx);
        return { source: i.s, target: i.t, readOnly: m.readOnly };
      }),
      // E4: a file mapping binds one host file → container path; home-profile files
      // are writable, everything else is mounted read-only.
      ...fileMappings.map((m) => {
        const i = resolveTokens({ s: m.sourcePath, t: m.destPath }, tokenCtx);
        return { source: i.s, target: i.t, readOnly: !m.isHomeProfile };
      }),
    ];
    const runConfig: RunConfig = {
      dockerImage: workspace.image?.dockerImage ?? 'kasmweb/firefox:1.16.0',
      // DLP flags are surfaced to KasmVNC/Neko as env vars the image honours;
      // admin env layers on top (DLP wins on key collisions for safety).
      env: { ...customEnv, ...dlpEnv(dlp) },
      ports: defaults.ports ?? [defaultPort],
      shmSize: dockerCfg.shmSize ?? (protocol === 'WEBRTC' ? '2g' : '1g'),
      cores: workspace.coresLimit ?? undefined,
      memLimitMb: workspace.memLimitMb ?? undefined,
      gpuCount: gpu.count ?? workspace.gpuCount,
      ...(gpu.encoder && gpu.encoder !== 'none' ? { gpu } : {}),
      ...(dockerCfg.devices?.length ? { devices: dockerCfg.devices } : {}),
      ...(Object.keys(customLabels).length ? { labels: customLabels } : {}),
      ...(dockerCfg.capAdd?.length ? { capAdd: dockerCfg.capAdd } : {}),
      ...(dockerCfg.capDrop?.length ? { capDrop: dockerCfg.capDrop } : {}),
      ...(dockerCfg.securityOpt?.length ? { securityOpt: dockerCfg.securityOpt } : {}),
      ...(dockerCfg.privileged ? { privileged: true } : {}),
      ...(dockerCfg.restartPolicy ? { restartPolicy: dockerCfg.restartPolicy } : {}),
      ...(storageVolumes.length ? { volumes: storageVolumes } : {}),
    };

    // Resolve open-source sidecar descriptors from workspace connectivity policy.
    const sidecars: NonNullable<ProvisionCommand['sidecars']> = {};
    if (this.render) {
      if (workspace.webFilterId) {
        sidecars.squid = await this.render
          .resolveSquidSidecar(workspace.orgId, workspace.webFilterId)
          .catch(() => undefined);
      }
      if (workspace.egressGatewayId) {
        sidecars.wireguard = await this.render
          .resolveWireGuardSidecar(workspace.orgId, workspace.egressGatewayId)
          .catch(() => undefined);
      }
      if (workspace.browserIsolationId) {
        // If a Squid sidecar is present, auto-wire its hostname as the forward proxy.
        const squidUrl = workspace.webFilterId
          ? `http://asha-squid-${session.kasmId}:3128`
          : undefined;
        sidecars.neko = await this.render
          .resolveNekoSidecar(workspace.orgId, workspace.browserIsolationId, squidUrl)
          .catch(() => undefined);
      }
      // DLP-gated capability sidecars (open-source PulseAudio / CUPS).
      if (dlp.audioOut) sidecars.audio = this.render.resolveAudioSidecar(dockerCfg.audioImage);
      if (dlp.printing) sidecars.printing = this.render.resolvePrintingSidecar(dockerCfg.printerImage);
    }
    // E2: mount the org's enabled cloud StorageMappings via rclone sidecars.
    const storageSidecars = await this.resolveStorageSidecars(workspace.orgId, tokenCtx);
    if (storageSidecars.length) sidecars.storage = storageSidecars;

    const command: ProvisionCommand = {
      sessionId,
      kasmId: session.kasmId,
      orgId: session.orgId,
      workspaceId: workspace.id,
      zone: zoneName,
      // The scheduler already reserved capacity on ONE agent and wrote it to the
      // session before we got here. Name it: the channel is zone-wide, so every
      // other agent in the zone is about to read this too.
      ...(session.agentId ? { agentId: session.agentId } : {}),
      protocol,
      runConfig,
      ...(Object.keys(dlp).length > 0 ? { dlp } : {}),
      ...(Object.keys(sidecars).length > 0 ? { sidecars } : {}),
    };
    const published = await this.redis.publish(RedisChannels.provision(zoneName), command);
    if (!published) {
      // The message bus is down — the agent will NEVER receive this command.
      // Fail loudly now so the caller gets a 503 instead of the session sitting
      // in SCHEDULED until the launch-timeout reaper fails it minutes later.
      await prisma.session.update({
        where: { id: sessionId },
        data: {
          status: 'ERROR',
          errorMessage: 'Provisioning is temporarily unavailable (message bus down). Please try again shortly.',
        },
      });
      throw new ServiceUnavailableException('Provisioning is temporarily unavailable. Please try again shortly.');
    }
    await prisma.session.update({ where: { id: sessionId }, data: { status: 'PROVISIONING' } });
  }

  async history(orgId: string) {
    const rows = await prisma.session.findMany({
      where: { orgId, userId: { not: null }, status: { in: ['DESTROYED', 'ERROR'] } },
      orderBy: { updatedAt: 'desc' },
      take: 500,
      select: {
        id: true, workspaceName: true, status: true, createdAt: true, startedAt: true,
        destroyedAt: true, updatedAt: true, terminationReason: true, connectionType: true,
        user: { select: { id: true, displayName: true, username: true, email: true } },
        zone: { select: { name: true } }, agent: { select: { hostname: true } },
      },
    });
    return rows.map(s => {
      const startedAt = s.startedAt ?? s.createdAt;
      const endedAt = s.destroyedAt ?? s.updatedAt;
      const reason = s.terminationReason ?? '';
      return {
        id: s.id, workspaceName: s.workspaceName ?? '—', startedAt, endedAt,
        connectionType: s.connectionType, zone: s.zone?.name ?? '—', agent: s.agent?.hostname ?? '—',
        user: {id:s.user?.id ?? '', name:s.user?.displayName || s.user?.username || '—', email:s.user?.email ?? ''},
        durationSec: Math.max(0, Math.floor((endedAt.getTime()-startedAt.getTime()) / 1000)),
        endReason: s.status === 'ERROR' ? 'ERROR' : /timeout|idle|expired/i.test(reason) ? 'TIMEOUT' :
          /admin/i.test(reason) ? 'ADMIN' : /user/i.test(reason) ? 'USER' : 'UNKNOWN',
      };
    });
  }

  async list(filters: { status?: string; userId?: string; excludeUnclaimed?: boolean } = {}) {
    // Validate the caller-supplied status against the enum; an unknown value
    // would otherwise reach Prisma as an invalid enum and 500. Fall back to the
    // default "everything except DESTROYED" filter.
    const statusFilter = filters.status && SESSION_STATUSES.has(filters.status) ? filters.status : undefined;
    return prisma.session.findMany({
      where: {
        status: statusFilter ? (statusFilter as never) : { notIn: ['DESTROYED'] },
        ...(filters.userId ? { userId: filters.userId } : {}),
        // The Developer API and other external surfaces pass excludeUnclaimed so
        // infrastructure-only staged pool rows (userId null) never leak into a
        // public listing or break a consumer expecting a string userId. The
        // admin web UI omits it — it intentionally renders staged rows.
        ...(filters.excludeUnclaimed ? { userId: { not: null } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async get(id: string, user: AuthUser) {
    const session = await this.findInOrg(id, user.orgId);
    await this.assertSessionScope(session, user, 'SESSION_VIEW_ANY');
    // Deliberately the STORED url: the portal polls this row every 15 seconds,
    // and a token that changed on every poll would swap the stream's src and
    // reload the desktop under the user. Fresh tokens come from connection().
    return session;
  }

  /**
   * Row-level authorization the route guard can't do (it has no session context):
   * the OWNER may always act on their own session; system admins and holders of
   * the given "…_ANY" permission may act on anyone's. Shared by view + terminate.
   * Falls back to owner/admin-only if the RBAC service isn't wired (unit tests).
   */
  private async assertSessionScope(
    session: { userId: string | null },
    user: AuthUser,
    anyPermission: 'SESSION_VIEW_ANY' | 'SESSION_TERMINATE_ANY',
  ) {
    if (user.isSystemAdmin) return;
    if (session.userId && session.userId === user.sub) return;
    const granted = this.rbac ? await this.rbac.effectivePermissions(user.sub) : new Set<string>();
    if (granted.has(anyPermission) || granted.has('*')) return;
    throw new ForbiddenException('You do not have access to this session');
  }

  /** Load a session scoped to the caller's org — enforces tenant isolation. */
  private async findInOrg(id: string, orgId: string) {
    const session = await prisma.session.findFirst({ where: { id, orgId } });
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  /**
   * Gate per-session access: the owning user or a system admin may proceed;
   * anyone else is forbidden. Closes the leak where any authenticated user
   * could read another user's connection URL / control their session by id.
   */
  private assertCanAccess(session: { userId: string | null }, user: AuthUser) {
    if (user.isSystemAdmin) return;
    if (session.userId && session.userId === user.sub) return;
    throw new ForbiddenException('You do not have access to this session');
  }

  async terminate(id: string, user: AuthUser) {
    const session = await this.findInOrg(id, user.orgId);
    await this.assertSessionScope(session, user, 'SESSION_TERMINATE_ANY');
    // Distinguish an owner ending their own desktop from an admin/operator
    // terminating someone else's — surfaces correctly in the audit trail.
    const reason = user.isSystemAdmin || session.userId !== user.sub ? 'admin_terminate' : 'user_ended';
    await this.destroy(session, reason, user.sub);
    return { ok: true };
  }

  /**
   * Tear down a session and notify the owning agent. Shared by admin-initiated
   * termination and the automated reaper; `actorUserId` is omitted for
   * system-initiated reasons (expiry / idle).
   *
   * If there is a running container on a live agent, the session goes to
   * TERMINATING and waits for that agent to actually stop+remove the container
   * and ack DESTROYED. If there is nothing to tear down — no container was ever
   * provisioned, or the assigned agent is offline and will never receive the
   * destroy event — the session is finalized to DESTROYED immediately so it
   * doesn't linger in TERMINATING forever (and pile up in the sessions list).
   */
  async destroy(
    session: { id: string; orgId: string; zoneId: string | null; containerId: string | null; kasmId?: string; agentId?: string | null },
    reason: string,
    actorUserId?: string,
    opts?: {
      /**
       * Proceed only while the session is still an UNCLAIMED staged pool
       * session. The staging reconciler retires surplus with this precondition
       * folded into the same atomic update the claim races against — so a user
       * who claims the session a moment before the retire lands keeps it, and
       * the retire becomes a no-op instead of killing their fresh desktop.
       */
      onlyIfUnclaimed?: boolean;
    },
  ): Promise<boolean> {
    // Idempotent: only the first transition into TERMINATING proceeds, so two
    // reaper passes (expired + paused) can't double-destroy / double-audit.
    const { count } = await prisma.session.updateMany({
      where: {
        id: session.id,
        status: { notIn: ['TERMINATING', 'DESTROYED'] },
        ...(opts?.onlyIfUnclaimed ? { userId: null } : {}),
      },
      data: { status: 'TERMINATING', terminationReason: reason },
    });
    if (count === 0) return false;
    await this.redis.publish(RedisChannels.destroy(await this.zoneNameFor(session.zoneId)), {
      sessionId: session.id,
      containerId: session.containerId ?? undefined,
      reason,
    });
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: actorUserId ?? 'system',
      action: 'session.terminate',
      targetType: 'Session',
      targetId: session.id,
      metadata: { reason },
    });
    // A retired staged pool session (onlyIfUnclaimed) never emitted
    // session.created — firing session.terminated for it would leave webhook
    // subscribers with an unmatched lifecycle event on every scale-down.
    if (!opts?.onlyIfUnclaimed) {
      await this.webhooks?.dispatch(session.orgId, 'session.terminated', { sessionId: session.id, reason });
    }

    // Decide whether a live agent will actually process the destroy event. If
    // not, finalize now — otherwise the session is stuck in TERMINATING with no
    // one to ack it. A null containerId means no container was ever started; an
    // offline/absent agent means the published event falls on deaf ears.
    const agentLive = session.agentId
      ? await prisma.agent.findFirst({ where: { id: session.agentId, status: 'ONLINE' }, select: { id: true } })
      : null;
    if (!session.containerId || !agentLive) {
      await this.finalizeDestroyed(session);
    }
    return true;
  }

  /**
   * Move a session into the terminal DESTROYED state and run the same cleanup
   * an agent's DESTROYED ack would: release the scheduler slot it held and drop
   * the proxy cache entry. Used when no agent will tear the session down (see
   * `destroy`) and by the reaper backstop for sessions stuck in TERMINATING.
   * Idempotent — a no-op once the row is already DESTROYED.
   */
  async finalizeDestroyed(session: { id: string; kasmId?: string; agentId?: string | null }) {
    const { count } = await prisma.session.updateMany({
      where: { id: session.id, status: { not: 'DESTROYED' } },
      data: { status: 'DESTROYED', destroyedAt: new Date() },
    });
    if (count === 0) return;
    if (session.agentId) {
      await prisma.agent.updateMany({
        where: { id: session.agentId, currentSessions: { gt: 0 } },
        data: { currentSessions: { decrement: 1 } },
      });
    }
    if (session.kasmId) {
      // NB: the key prefix is `asha:` — it MUST match what the agent/servers
      // write and the connection-proxy reads (see agents.service / session-store).
      // A stale legacy key prefix here meant terminated sessions' proxy records
      // were never deleted and lingered until their TTL.
      await this.redis.del(`asha:proxy:session:${session.kasmId}`).catch(() => undefined);
    }
  }

  /**
   * Fail a launch that never reached RUNNING within the launch timeout. Marks
   * the session ERROR with a reason so the viewer can show a clear failure
   * instead of spinning forever (no agent available, slow image pull on a weak
   * link, or an agent that never reported back). Idempotent: only a session
   * still in a pre-RUNNING state transitions. A container is only torn down if
   * one was actually started — we never blindly destroy.
   */
  async failStuckLaunch(
    session: { id: string; orgId: string; zoneId: string | null; containerId: string | null; kasmId?: string | null },
    reason = 'launch_timeout',
  ) {
    const { count } = await prisma.session.updateMany({
      where: { id: session.id, status: { in: ['REQUESTED', 'SCHEDULED', 'PROVISIONING'] } },
      data: {
        status: 'ERROR',
        terminationReason: reason,
        errorMessage: 'Launch timed out before the workspace became ready.',
      },
    });
    if (count === 0) return; // already RUNNING / terminal — nothing to fail
    // The session is now ERROR. The connection-proxy resolves its record at
    // connect time and never re-checks status, so leaving it behind keeps a
    // failed launch dialable for the record's full hour TTL.
    if (session.kasmId) await this.redis.del(`asha:proxy:session:${session.kasmId}`);
    if (session.containerId) {
      await this.redis.publish(RedisChannels.destroy(await this.zoneNameFor(session.zoneId)), {
        sessionId: session.id,
        containerId: session.containerId,
        reason,
      });
    }
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: 'system',
      action: 'session.launch_timeout',
      targetType: 'Session',
      targetId: session.id,
      metadata: { reason },
    });
  }

  async keepalive(id: string, user: AuthUser) {
    const session = await this.findInOrg(id, user.orgId);
    this.assertCanAccess(session, user);
    await prisma.session.update({ where: { id: session.id }, data: { lastKeepaliveAt: new Date() } });
    // An open stream outlives the proxy's records, a dropped one cannot come
    // back without them: both have to last as long as somebody is there.
    await this.holdProxyRecord(session, user);
    if (session.kasmId) await this.redis.expire(guacJoinKey(session.kasmId), PROXY_RECORD_TTL_SEC);
    return { ok: true };
  }

  /**
   * Keep a running fixed-server session dialable: renew its proxy record, or
   * write it again if it is gone. A container's record carries credentials only
   * its agent knew, so that one can be renewed but not rebuilt.
   */
  private async holdProxyRecord(
    session: { id: string; orgId: string; userId: string | null; kasmId: string; serverId: string | null; status: string },
    user: AuthUser,
  ) {
    if (!session.kasmId || !['RUNNING', 'DEGRADED'].includes(session.status)) return;
    if (await this.redis.expire(proxyRecordKey(session.kasmId), PROXY_RECORD_TTL_SEC)) return;
    if (!session.serverId || !this.servers) return;
    // Writing it anew is connecting anew, so it takes the right to launch.
    if (!user.isSystemAdmin) {
      const granted = this.rbac ? await this.rbac.effectivePermissions(user.sub) : new Set<string>();
      if (!granted.has('SESSION_LAUNCH') && !granted.has('*')) return;
    }
    await this.servers.restoreProxyRecord(session);
  }

  async connection(id: string, user: AuthUser) {
    const session = await this.findInOrg(id, user.orgId);
    this.assertCanAccess(session, user);
    // Before the switches are read back from it further down.
    await this.holdProxyRecord(session, user);
    const workspace = session.workspaceId
      ? await prisma.workspace.findUnique({ where: { id: session.workspaceId } })
      : null;
    const fresh = await this.withFreshStreamToken(session);
    return {
      connectionUrl: fresh.connectionUrl,
      status: session.status,
      // Populated when a launch failed/timed out so the viewer can show the
      // reason instead of a generic disconnect.
      errorMessage: session.errorMessage ?? null,
      // The viewer reads the DLP policy back to grey out disallowed controls.
      dlp: (workspace?.dlp ?? {}) as DlpPolicy,
      // Which way the ASHA drive of an RDP desktop lets files move. A server
      // session has no workspace row to read, so the switches come from the
      // record the proxy enforces them from.
      fileTransfer: await this.fileTransferFor(session.kasmId, workspace?.dlp),
      // The viewer applies the stream profile client-side (KasmVNC quality/fps/clipboard).
      streamProfile: (session.streamProfile ?? {}) as unknown as StreamProfile,
      // Overlay policy: the configured banner/watermark and whether someone is
      // watching right now. It rides on the call the viewer already makes before
      // the first frame — a route of its own would put the notice a round trip
      // behind the picture it is meant to accompany.
      notice: await this.notice(session),
    };
  }

  private async fileTransferFor(kasmId: string | null, dlp: unknown): Promise<FileTransferSwitches> {
    const rec = kasmId
      ? await this.redis
          .get<{ fileTransfer?: Partial<FileTransferSwitches> }>(`asha:proxy:session:${kasmId}`)
          .catch(() => null)
      : null;
    const fromWorkspace = fileTransferFromDlp(dlp);
    return {
      upload: fromWorkspace.upload && rec?.fileTransfer?.upload !== false,
      download: fromWorkspace.download && rec?.fileTransfer?.download !== false,
    };
  }

  /**
   * What the viewer must render on top of the desktop: the resolved
   * banner/watermark config, plus the live observation notice. Observation is
   * never silent, and a viewer that reloads mid-observation has no event to
   * replay — so the current watcher is read back here rather than left to the
   * `session.observed` push alone.
   */
  private async notice(session: { orgId: string; userId: string | null; workspaceId: string | null; kasmId: string | null }) {
    let watermark: Awaited<ReturnType<WatermarksService['resolveForSession']>> = null;
    if (this.watermarks && session.userId) {
      const memberships = await prisma.userGroup.findMany({
        where: { userId: session.userId },
        select: { groupId: true },
      });
      watermark = await this.watermarks.resolveForSession(session.orgId, {
        userId: session.userId,
        groupIds: memberships.map((m) => m.groupId),
        // Fixed-server sessions have no workspace; only GROUP/USER scope applies.
        workspaceId: session.workspaceId ?? '',
      });
    }
    return { watermark, observedBy: await this.observedBy(session) };
  }

  /**
   * The observation notice as it stands right now, in the event shape the viewer
   * already handles.
   *
   * `session.observed` is emitted on the transitions — the first observer
   * arriving, the last one leaving — so a viewer that was not connected for one
   * never hears about it: it reloaded, its socket dropped for a moment, the API
   * restarted and took its process-local rooms with it. The gateway replays this
   * into every socket that joins a session room, which puts the banner right a
   * moment after the socket is back instead of leaving it wrong — in either
   * direction — for the rest of the observation. A retraction carries no
   * observer because there is none; the viewer reads neither field when
   * `active` is false.
   */
  async observedState(session: { id: string; orgId: string; kasmId: string | null; userId: string | null }): Promise<SessionObservedEvent> {
    const observedBy = await this.observedBy(session);
    return {
      sessionId: session.id,
      observerName: observedBy?.observerName ?? '',
      since: observedBy?.since ?? new Date().toISOString(),
      active: Boolean(observedBy),
    };
  }

  /**
   * Who is watching, for the banner: the observer who has been there longest and
   * how many there are, so a second one joining cannot pass unmentioned.
   *
   * Null when nobody is watching, and null as well when the org switched the
   * notice off — the observation is then audited as unannounced, and a payload
   * that told the user anyway would put the banner back through a door the
   * policy cannot see.
   */
  private async observedBy(session: { orgId: string; kasmId: string | null; userId: string | null }) {
    const holds = await this.observationHolds(session.kasmId);
    const longest = holds[0];
    if (!longest || !(await this.observationBannerShown(session.orgId, session.userId))) return null;
    return {
      observerName: longest.observerName,
      since: longest.since,
      observerCount: new Set(holds.map((h) => h.observerUserId)).size,
    };
  }

  /**
   * The holds still standing on a session, the oldest first. Written by
   * ObservationService as a list — several observers, and several holds per
   * observer — and read here on each hold's own deadline: the key outlives its
   * longest hold on purpose, so a record that still exists is not the same as an
   * observation that still runs.
   */
  private async observationHolds(kasmId: string | null): Promise<ObservationHold[]> {
    // Redis no-ops to null while it is down: no banner is the degraded mode.
    const record = kasmId
      ? await this.redis.get<{ holds?: ObservationHold[] }>(`asha:obs:watch:${kasmId}`)
      : null;
    const now = Date.now();
    return (Array.isArray(record?.holds) ? record.holds : [])
      .filter((h) => h && h.expiresAt > now)
      .sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
  }

  /**
   * Whether the banner shows for THIS observed user, mirroring
   * ObservationService.resolveNotice so the viewer's read-back and the push
   * agree. `notifyUser=false` silences it outright (the unsurfaced switch);
   * otherwise `ack` mode drops it only for a user who accepted the current
   * disclosure, and everyone else — and `live` mode — still gets it.
   */
  private async observationBannerShown(orgId: string, observedUserId: string | null): Promise<boolean> {
    const [notifyRow, modeRow] = await Promise.all([
      prisma.setting.findUnique({
        where: { scope_orgId_zoneId_key: { scope: 'ORG', orgId, zoneId: '', key: 'observation.notifyUser' } },
        select: { valueJson: true },
      }),
      prisma.setting.findUnique({
        where: { scope_orgId_zoneId_key: { scope: 'ORG', orgId, zoneId: '', key: 'observation.noticeMode' } },
        select: { valueJson: true },
      }),
    ]);
    if (notifyRow?.valueJson === false) return false;
    if (modeRow?.valueJson !== 'ack' || !observedUserId) return true;
    const u = await prisma.user.findUnique({
      where: { id: observedUserId },
      select: { observationAckVersion: true },
    });
    const acked = u?.observationAckVersion != null && u.observationAckVersion >= OBSERVATION_DISCLOSURE_VERSION;
    return !acked;
  }

  /** Freeze a running session's container (no compute, state retained). */
  async pause(id: string, user: AuthUser) {
    const session = await this.requireControllable(id, ['RUNNING', 'DEGRADED'], user);
    await this.sendControl(session, { action: 'PAUSE' });
    // Settle the segment that just ended. Metering derives usage from
    // `(now - startedAt) * factor`, so without this the wall-clock spent PAUSED
    // is billed retroactively the moment the session resumes — a weekend pause
    // would wipe out a whole month's budget in a single tick.
    await prisma.session.update({
      where: { id },
      data: { status: 'PAUSED', pausedAt: new Date(), consumedSeconds: await this.billedSecondsSoFar(session) },
    });
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: user.sub,
      action: 'session.pause',
      targetType: 'Session',
      targetId: id,
      metadata: {},
    });
    await this.webhooks?.dispatch(session.orgId, 'session.paused', { sessionId: id });
    return { ok: true };
  }

  /** Thaw a paused session's container. */
  async resume(id: string, user: AuthUser) {
    const session = await this.requireControllable(id, ['PAUSED'], user);
    await this.sendControl(session, { action: 'RESUME' });
    // Restart the billing clock where it stopped: backdate `startedAt` so that
    // `(now - startedAt) * factor` equals what has already been consumed. That
    // keeps the metering formula (absolute, and therefore restart-safe) intact
    // while excluding the paused interval, with no extra column.
    const factor = await this.billingFactor(session.workspaceId);
    const resumedStartedAt = new Date(Date.now() - (session.consumedSeconds * 1000) / factor);
    await prisma.session.update({
      where: { id },
      data: { status: 'RUNNING', lastKeepaliveAt: new Date(), pausedAt: null, startedAt: resumedStartedAt },
    });
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: user.sub,
      action: 'session.resume',
      targetType: 'Session',
      targetId: id,
      metadata: {},
    });
    await this.webhooks?.dispatch(session.orgId, 'session.resumed', { sessionId: id });
    return { ok: true };
  }

  /** Request a screen-geometry change for multi-monitor / responsive layouts. */
  async resize(id: string, width: number, height: number, user: AuthUser) {
    const session = await this.requireControllable(id, ['RUNNING', 'DEGRADED'], user);
    await this.sendControl(session, { action: 'RESIZE', width, height });
    return { ok: true };
  }

  /** Apply a live stream-control profile (fps/quality/bitrate/clipboard) — merged, persisted, pushed. */
  async setStreamProfile(id: string, profile: StreamProfile, user: AuthUser) {
    const session = await this.requireControllable(id, ['RUNNING', 'DEGRADED'], user);
    const merged: StreamProfile = {
      ...((session.streamProfile ?? {}) as unknown as StreamProfile),
      ...profile,
    };
    await prisma.session.update({ where: { id }, data: { streamProfile: merged as object } });
    await this.sendControl(session, { action: 'STREAM', streamProfile: merged });
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: user.sub,
      action: 'session.stream',
      targetType: 'Session',
      targetId: id,
      metadata: merged as unknown as Record<string, unknown>,
    });
    return { ok: true, streamProfile: merged };
  }

  /** Begin (or restart) recording a running session. Lifecycle tracked in Recording. */
  async startRecording(id: string, user: AuthUser) {
    const session = await this.requireControllable(id, ['RUNNING', 'DEGRADED'], user);
    const existing = await prisma.recording.findUnique({ where: { sessionId: id } });
    if (existing?.status === 'RECORDING') throw new BadRequestException('Recording already in progress');
    const proto: Record<string, 'KASMVNC' | 'RDP' | 'VNC' | 'SSH' | 'WEBRTC'> = {
      KASMVNC: 'KASMVNC',
      NEKO_WEBRTC: 'WEBRTC',
      GUAC_RDP: 'RDP',
      GUAC_VNC: 'VNC',
      GUAC_SSH: 'SSH',
    };
    const protocol = proto[session.connectionType] ?? 'KASMVNC';
    const recording = existing
      ? await prisma.recording.update({
          where: { sessionId: id },
          data: { status: 'RECORDING', protocol, startedAt: new Date(), finalizedAt: null, durationSec: 0 },
        })
      : await prisma.recording.create({
          data: { orgId: session.orgId, sessionId: id, protocol, status: 'RECORDING' },
        });
    await prisma.session.update({ where: { id }, data: { recordingEnabled: true } });
    await this.sendControl(session, { action: 'RECORD_START', recordingId: recording.id });
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: user.sub,
      action: 'session.record.start',
      targetType: 'Session',
      targetId: id,
      metadata: { recordingId: recording.id },
    });
    return recording;
  }

  /** Stop recording; finalize duration + status. */
  async stopRecording(id: string, user: AuthUser) {
    const session = await this.requireControllable(id, ['RUNNING', 'DEGRADED'], user);
    const rec = await prisma.recording.findUnique({ where: { sessionId: id } });
    if (!rec || rec.status !== 'RECORDING') throw new BadRequestException('No active recording');
    const durationSec = Math.max(0, Math.round((Date.now() - rec.startedAt.getTime()) / 1000));
    const updated = await prisma.recording.update({
      where: { sessionId: id },
      data: { status: 'AVAILABLE', finalizedAt: new Date(), durationSec },
    });
    await prisma.session.update({ where: { id }, data: { recordingEnabled: false } });
    await this.sendControl(session, { action: 'RECORD_STOP', recordingId: rec.id });
    await this.audit.record({
      orgId: session.orgId,
      actorUserId: user.sub,
      action: 'session.record.stop',
      targetType: 'Session',
      targetId: id,
      metadata: { recordingId: rec.id, durationSec },
    });
    return updated;
  }

  /** Recording metadata + artifacts for a session. */
  async getRecording(id: string, user: AuthUser) {
    const session = await this.findInOrg(id, user.orgId);
    this.assertCanAccess(session, user);
    return prisma.recording.findUnique({ where: { sessionId: id }, include: { artifacts: true } });
  }

  /**
   * Hard lifetime cap for a new session: the MIN of the workspace's own
   * `maxDurationMinutes` and any tariff cap (the plan's per-session limit, and
   * the holder's remaining budget weighted by the workspace's cost factor).
   * Null when nothing caps it. The reaper terminates the session once it passes.
   */
  private async launchExpiry(
    user: AuthUser,
    workspace: { maxDurationMinutes: number | null; minuteCostFactor?: number | null },
  ): Promise<Date | null> {
    const caps: number[] = [];
    if (workspace.maxDurationMinutes) caps.push(workspace.maxDurationMinutes * 60_000);
    const tariffCapMs = await this.tariffs?.sessionCapMs(user, workspace.minuteCostFactor ?? 1);
    if (tariffCapMs != null) caps.push(tariffCapMs);
    return caps.length ? new Date(Date.now() + Math.min(...caps)) : null;
  }

  /**
   * The workspace's tariff weight (how fast it burns budget). Server-backed
   * sessions have no workspace and bill in real time. Guarded against a
   * zero/negative factor, which would otherwise divide by zero when the billing
   * clock is rewound on resume.
   */
  private async billingFactor(workspaceId: string | null): Promise<number> {
    if (!workspaceId) return 1;
    const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { minuteCostFactor: true } });
    const factor = ws?.minuteCostFactor ?? 1;
    return factor > 0 ? factor : 1;
  }

  /** Usage billed for a session up to now, in the same units as `consumedSeconds`. */
  private async billedSecondsSoFar(session: { startedAt: Date | null; workspaceId: string | null; consumedSeconds: number }) {
    if (!session.startedAt) return session.consumedSeconds;
    const factor = await this.billingFactor(session.workspaceId);
    return Math.max(session.consumedSeconds, Math.floor(((Date.now() - session.startedAt.getTime()) / 1000) * factor));
  }

  private async requireControllable(id: string, allowed: string[], user: AuthUser) {
    const session = await this.findInOrg(id, user.orgId);
    this.assertCanAccess(session, user);
    // An unclaimed staged pool session belongs to the reconciler, not to any
    // operator: pausing it (PAUSED is invisible to every reconciler sweep) would
    // strand it forever, and resizing/controlling it is meaningless. A sysadmin
    // who really wants it gone can terminate it.
    if (session.userId === null && session.stagingId !== null) {
      throw new BadRequestException('This is an unclaimed pre-warmed session and cannot be controlled; terminate it instead.');
    }
    if (!allowed.includes(session.status)) {
      throw new BadRequestException(`Session is ${session.status}; expected one of ${allowed.join(', ')}`);
    }
    return session;
  }

  /**
   * Publish a control frame to the agent that owns the session. Public because
   * ObservationService drives OBSERVE_START/OBSERVE_STOP through it, and the
   * zone name a control channel is keyed by is resolved here and nowhere else.
   */
  async sendControl(
    session: { id: string; zoneId: string | null; containerId: string | null },
    partial: Omit<SessionControlCommand, 'sessionId' | 'containerId'>,
  ) {
    const command: SessionControlCommand = {
      sessionId: session.id,
      containerId: session.containerId ?? undefined,
      ...partial,
    };
    await this.redis.publish(RedisChannels.control(await this.zoneNameFor(session.zoneId)), command);
  }

  /**
   * Agent pub/sub channels are keyed by zone NAME. A live session always carries
   * a zoneId; it is null only on history whose zone was deleted (onDelete:
   * SetNull), which lands on the same 'default' fallback these callers already
   * used for a zoneId that no longer resolves.
   */
  private async zoneNameFor(zoneId: string | null): Promise<string> {
    if (!zoneId) return 'default';
    const zone = await prisma.deploymentZone.findUnique({ where: { id: zoneId } });
    return zone?.name ?? 'default';
  }
}

/**
 * Translate a DLP policy into container env vars. KasmVNC and Neko both read
 * these to enable/disable clipboard, upload/download, audio and printing. A
 * flag that is explicitly false disables the feature; absent leaves the image
 * default. We only emit the restrictive ("0") values so permissive defaults
 * still work for workspaces with no DLP policy.
 */
function dlpEnv(dlp: DlpPolicy): Record<string, string> {
  const env: Record<string, string> = {};
  const deny = (flag: boolean | undefined) => flag === false;
  if (deny(dlp.clipboardUp)) env.KASM_CLIPBOARD_UP = '0';
  if (deny(dlp.clipboardDown)) env.KASM_CLIPBOARD_DOWN = '0';
  // kasmweb images gate the in-image services on KASM_SVC_* env names (each
  // `${…:-1}`); the previous KASM_UPLOADS/KASM_PRINTING/KASM_AUDIO_INPUT/KASM_AUDIO
  // names were no-ops, so a `false` DLP policy never actually disabled the
  // service. Use the real service-env names so the toggles take effect.
  if (deny(dlp.uploads)) env.KASM_SVC_UPLOADS = '0';
  if (deny(dlp.downloads)) env.KASM_SVC_DOWNLOADS = '0';
  if (deny(dlp.printing)) env.KASM_SVC_PRINTER = '0';
  if (deny(dlp.audioIn)) env.KASM_SVC_AUDIO_INPUT = '0';
  if (deny(dlp.audioOut)) env.KASM_SVC_AUDIO = '0';
  if (deny(dlp.pwa)) env.KASM_PWA = '0';

  // Geometric / advanced DLP — honoured by DLP-capable KasmVNC builds
  // (ASHA_DLP_ENABLED images, see infra/workstation).
  if (dlp.watermark?.text) {
    env.KASM_DLP_WATERMARK_TEXT = dlp.watermark.text;
    if (dlp.watermark.opacity !== undefined) env.KASM_DLP_WATERMARK_OPACITY = String(dlp.watermark.opacity);
    env.KASM_DLP_WATERMARK_TILE = dlp.watermark.tile ? '1' : '0';
  }
  if (dlp.clipboardMaxBytes !== undefined) env.KASM_DLP_CLIPBOARD_MAX_BYTES = String(dlp.clipboardMaxBytes);
  if (dlp.clipboardAllowMimeTypes?.length) env.KASM_DLP_CLIPBOARD_MIME = dlp.clipboardAllowMimeTypes.join(',');
  if (dlp.keyboardRateLimit !== undefined) env.KASM_DLP_KEYBOARD_RATE = String(dlp.keyboardRateLimit);
  if (dlp.failSecure) env.KASM_DLP_FAIL_SECURE = '1';
  return env;
}
