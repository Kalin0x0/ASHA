import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { prisma, runWithTenant } from '@asha/db';
import type { Env } from '@asha/config';
import type { DlpPolicy } from '@asha/events';
import { hasPermission } from '@asha/rbac';
import { AuditService } from '../../common/audit.service';
import { unsealConfig } from '../../common/config-seal';
import type { AuthUser } from '../../common/decorators';
import { ENV } from '../../common/env.module';
import { RbacService } from '../../common/rbac.service';
import { buildRdpFile, type RdpFileOptions } from '../servers/rdp-file';
import { SessionsService } from '../sessions/sessions.service';
import { WatermarksService } from '../watermarks/watermarks.service';

/** Org switch for Remote Desktop clients: that of the Windows app, and any other by `.rdp` file. */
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

/**
 * The token inside an `.rdp` file. It opens nothing by itself: the
 * connection-proxy trades it for a ticket on every connection, see `trade`.
 */
const GATEWAY_TOKEN_TYPE = 'gateway';
/**
 * A working day. A client that lost its connection dials again with the same
 * file, so it has to outlast the work, and an old download has to be worthless.
 */
const GATEWAY_TOKEN_TTL_SEC = 12 * 60 * 60;

interface GatewayClaims {
  sub: string;
  orgId: string;
  sessionId: string;
  sid?: string;
  typ?: string;
}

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
 * Lets a user reach an RDP desktop with a real Remote Desktop client, through the
 * connection-proxy: the Windows app by a tunnel, every other client by the
 * Remote Desktop gateway that its `.rdp` file names.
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
    private readonly rbac: RbacService,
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
    const session = await this.admit(user, sessionId);
    return {
      ticket: await this.issueTicket(user, session, 'app'),
      path: `/proxy/tunnel/${session.kasmId}`,
      ...(await this.signIn(user.orgId, session.serverId)),
    };
  }

  /**
   * A connection file for one session, for any Remote Desktop client. It names
   * ASHA as the gateway, so the client needs no way to the host of its own, and
   * the host's address stays inside.
   */
  async rdpFile(
    user: AuthUser,
    sessionId: string,
    opts: Pick<RdpFileOptions, 'multimon' | 'clipboard' | 'drives' | 'printers'> = {},
  ): Promise<{ filename: string; content: string }> {
    const session = await this.admit(user, sessionId);
    const server = await prisma.server.findFirst({
      where: { id: session.serverId, orgId: user.orgId },
      select: { hostname: true, address: true },
    });
    if (!server) throw new NotFoundException('Server not found');
    const { user: username } = await this.signIn(user.orgId, session.serverId);
    const token = await this.jwt.signAsync(
      {
        sub: user.sub,
        orgId: user.orgId,
        sessionId: session.id,
        typ: GATEWAY_TOKEN_TYPE,
        ...(user.sid ? { sid: user.sid } : {}),
      } satisfies GatewayClaims,
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: GATEWAY_TOKEN_TTL_SEC },
    );
    const name = server.hostname.replace(/[^a-zA-Z0-9.-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'desktop';
    const content = buildRdpFile({
      ...opts,
      // Only a name on the title bar and for saved sign-ins: where the
      // connection goes is up to the session. A real host name also lets the
      // client check who it talks to.
      address: isIP(server.address) ? name : server.address,
      username,
      // The gateway answers next to the API, whatever address the zone has for
      // the streams of its workspaces.
      gateway: { host: new URL(this.env.ASHA_PUBLIC_URL).host, token },
    });
    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.sub,
      action: 'session.rdp_file',
      targetType: 'Session',
      targetId: session.id,
      metadata: { serverId: session.serverId },
    });
    return { filename: `${name}.rdp`, content };
  }

  /**
   * A ticket for the token of a connection file. The file lies in a download
   * folder for hours, so everything that let its owner have it is asked again:
   * their account, their sign-in, their rights, the policy and the session.
   */
  async trade(token: string | undefined): Promise<{ ticket: string }> {
    const claims = await this.jwt
      .verifyAsync<GatewayClaims>(token ?? '', { secret: this.env.JWT_ACCESS_SECRET })
      .catch(() => null);
    if (claims?.typ !== GATEWAY_TOKEN_TYPE || !claims.sub || !claims.orgId || !claims.sessionId) {
      throw new UnauthorizedException('Invalid or expired connection file');
    }
    const { sub, orgId, sessionId, sid } = claims;
    return runWithTenant({ orgId, actorUserId: sub }, async () => {
      const user = await this.stillSignedIn(sub, orgId, sid);
      if (!user) throw new UnauthorizedException('This connection file is no longer valid');
      const session = await this.admit(user, sessionId);
      return { ticket: await this.issueTicket(user, session, 'gateway') };
    });
  }

  private async stillSignedIn(id: string, orgId: string, sid: string | undefined): Promise<AuthUser | null> {
    const now = new Date();
    const user = await prisma.user.findFirst({
      where: { id, orgId, status: 'ACTIVE' },
      select: { email: true, isSystemAdmin: true, deactivatesAt: true },
    });
    if (!user) return null;
    if (!user.isSystemAdmin) {
      if (user.deactivatesAt && user.deactivatesAt <= now) return null;
      if (!hasPermission(await this.rbac.effectivePermissions(id), ['SESSION_LAUNCH'], 'all')) return null;
    }
    if (sid) {
      const signIn = await prisma.refreshToken.findFirst({
        where: { userId: id, family: sid, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true },
      });
      if (!signIn) return null;
    }
    return { sub: id, orgId, email: user.email, isSystemAdmin: user.isSystemAdmin, ...(sid ? { sid } : {}) };
  }

  /** The session, if this user may open it outside the viewer right now. */
  private async admit(user: AuthUser, sessionId: string): Promise<{ id: string; kasmId: string; serverId: string }> {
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
    return { id: session.id, kasmId: session.kasmId, serverId: session.serverId };
  }

  private async issueTicket(
    user: AuthUser,
    session: { id: string; kasmId: string; serverId: string },
    via: 'app' | 'gateway',
  ): Promise<string> {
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
      metadata: { serverId: session.serverId, via },
    });
    return ticket;
  }

  /** Who to sign in to Windows as, but never with what. */
  private async signIn(orgId: string, serverId: string): Promise<Pick<NativeConnection, 'user' | 'nla'>> {
    const server = await prisma.server.findFirst({ where: { id: serverId, orgId }, select: { credentialRef: true } });
    const { username, security } = (
      server?.credentialRef ? unsealConfig(server.credentialRef, this.env.SECRET_SEAL_KEY) : {}
    ) as { username?: string; security?: string };
    return {
      // A Remote Desktop client takes a bare name for an account of the host
      // itself, and refuses the domain account that ASHA's viewer signs in with
      // it. Then it is better to ask for the whole name.
      ...(username && /[\\@]/.test(username) ? { user: username } : {}),
      // Windows' own client offers TLS only along with NLA, and the host picks.
      // Without it every host that insists on encryption hangs up at once, so
      // 'tls' needs it too.
      nla: security !== 'rdp',
    };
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
