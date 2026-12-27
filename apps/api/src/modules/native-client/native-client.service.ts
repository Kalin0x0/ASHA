import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { prisma } from '@asha/db';
import type { Env } from '@asha/config';
import type { DlpPolicy } from '@asha/events';
import { AuditService } from '../../common/audit.service';
import { unsealConfig } from '../../common/config-seal';
import type { AuthUser } from '../../common/decorators';
import { ENV } from '../../common/env.module';
import { SessionsService } from '../sessions/sessions.service';
import { WatermarksService } from '../watermarks/watermarks.service';

/** Org switch for the Windows app's own Remote Desktop connection. */
export const NATIVE_CLIENT_KEY = 'rdp.nativeClient';

/**
 * Names the token for what it is. The connection-proxy takes it for one tunnel
 * to one desktop, and every other door (HTTP guard, gateway, viewer stream)
 * refuses a token that carries a `typ` of its own. Mirrored in
 * apps/connection-proxy/src/auth.ts.
 */
const NATIVE_TICKET_TYPE = 'native';
/** Long enough to dial, too short to be worth keeping. */
const NATIVE_TICKET_TTL_SEC = 60;

/** The DLP switches a native client takes out of our hands once it is connected. */
const NATIVE_DLP_SWITCHES = [
  'clipboardUp',
  'clipboardDown',
  'uploads',
  'downloads',
  'printing',
  'audioIn',
  'audioOut',
] as const satisfies ReadonlyArray<keyof DlpPolicy>;

export interface NativeConnection {
  ticket: string;
  /** Where the tunnel starts, on the address the app already uses. */
  path: string;
  user?: string;
  nla: boolean;
}

/**
 * Lets the Windows app reach an RDP desktop with Windows' own Remote Desktop
 * client, through a tunnel of the connection-proxy.
 *
 * That stream is encrypted between the client and the Windows host. ASHA carries
 * it but cannot look inside: no DLP switch, no watermark and no observation
 * applies to it. So it is off until an administrator turns it on, and a desktop
 * with any of those protections configured stays with the viewer.
 */
@Injectable()
export class NativeClientService {
  constructor(
    private readonly sessions: SessionsService,
    private readonly watermarks: WatermarksService,
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Absent means OFF, unlike most policies: this one takes protections away. */
  async enabled(orgId: string): Promise<boolean> {
    const row = await prisma.setting.findUnique({
      where: { scope_orgId_zoneId_key: { scope: 'ORG', orgId, zoneId: '', key: NATIVE_CLIENT_KEY } },
      select: { valueJson: true },
    });
    return row?.valueJson === true || row?.valueJson === 'true';
  }

  /** One ticket opens one connection; a redial asks for the next. */
  async ticket(user: AuthUser, sessionId: string): Promise<NativeConnection> {
    if (!(await this.enabled(user.orgId))) {
      throw new ForbiddenException('Native connections are turned off for this organization');
    }
    const session = await prisma.session.findFirst({
      where: { id: sessionId, orgId: user.orgId },
      select: { id: true, userId: true, kasmId: true, serverId: true, status: true, connectionType: true },
    });
    // The owner and nobody else: an administrator looks at a desktop through
    // observation, which the user is told about.
    if (!session || session.userId !== user.sub) throw new NotFoundException('Session not found');
    if (!session.serverId || session.connectionType !== 'GUAC_RDP') {
      throw new ConflictException('Only Windows desktops can be opened with the native client');
    }
    if (!['RUNNING', 'DEGRADED'].includes(session.status)) throw new ConflictException('Session is not running');
    await this.assertUnprotected(user, session.serverId);

    // The proxy dials from this record, and it may have lapsed since the launch.
    await this.sessions.keepalive(session.id, user);

    const ticket = await this.jwt.signAsync(
      {
        sub: user.sub,
        orgId: user.orgId,
        kasmId: session.kasmId,
        typ: NATIVE_TICKET_TYPE,
        jti: randomUUID(),
        ...(user.sid ? { sid: user.sid } : {}),
      },
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: NATIVE_TICKET_TTL_SEC },
    );
    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.sub,
      action: 'session.native_connect',
      targetType: 'Session',
      targetId: session.id,
      metadata: { serverId: session.serverId },
    });
    return { ticket, path: `/proxy/tunnel/${session.kasmId}`, ...(await this.signIn(user.orgId, session.serverId)) };
  }

  /** As in the `.rdp` download: who to sign in as, but never with what. */
  private async signIn(orgId: string, serverId: string): Promise<Pick<NativeConnection, 'user' | 'nla'>> {
    const server = await prisma.server.findFirst({ where: { id: serverId, orgId }, select: { credentialRef: true } });
    const { username, security } = (
      server?.credentialRef ? unsealConfig(server.credentialRef, this.env.SECRET_SEAL_KEY) : {}
    ) as { username?: string; security?: string };
    // 'tls' and 'rdp' mean that Windows asks on its own sign-in screen.
    return { ...(username ? { user: username } : {}), nla: security !== 'tls' && security !== 'rdp' };
  }

  /**
   * A session on a fixed server does not say which workspace opened it. So every
   * workspace on that server counts, and one protected workspace is enough.
   */
  private async assertUnprotected(user: AuthUser, serverId: string): Promise<void> {
    const [workspaces, memberships] = await Promise.all([
      prisma.workspace.findMany({ where: { orgId: user.orgId, serverId }, select: { id: true, dlp: true } }),
      prisma.userGroup.findMany({ where: { userId: user.sub }, select: { groupId: true } }),
    ]);
    const restricted = workspaces.some((w) => {
      const dlp = (w.dlp && typeof w.dlp === 'object' ? w.dlp : {}) as DlpPolicy;
      return NATIVE_DLP_SWITCHES.some((key) => dlp[key] === false) || Boolean(dlp.watermark);
    });
    const groupIds = memberships.map((m) => m.groupId);
    const scopes = workspaces.length > 0 ? workspaces.map((w) => w.id) : [''];
    const overlays = restricted
      ? []
      : await Promise.all(
          scopes.map((workspaceId) =>
            this.watermarks.resolveForSession(user.orgId, { userId: user.sub, groupIds, workspaceId }),
          ),
        );
    if (restricted || overlays.some(Boolean)) {
      throw new ForbiddenException('This desktop is protected and only opens in the viewer');
    }
  }
}
