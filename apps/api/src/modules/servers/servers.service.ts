import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '@asha/config';
import type { CreateServerDto, UpdateServerDto } from '@asha/contracts';
import { Prisma, prisma } from '@asha/db';
import { sessionConnectionUrl } from '@asha/proxy-labels';
import { AuditService } from '../../common/audit.service';
import { mergeSealedConfig, sealConfig, unsealConfig } from '../../common/config-seal';
import { fileTransferFromDlp, type FileTransferSwitches } from '../../common/file-transfer';
import type { AuthUser } from '../../common/decorators';
import { ENV } from '../../common/env.module';
import { PROXY_RECORD_TTL_SEC, proxyRecordKey } from '../../common/proxy-record';
import { RedisService } from '../../common/redis.service';
import { buildRdpFile, type RdpFileOptions } from './rdp-file';

/** Fixed-server connection type → the session's stored ConnectionType. */
const CONN_BY_SERVER: Record<string, 'GUAC_RDP' | 'GUAC_VNC' | 'GUAC_SSH'> = {
  RDP: 'GUAC_RDP',
  VNC: 'GUAC_VNC',
  SSH: 'GUAC_SSH',
};
const PORT_BY_SERVER: Record<string, number> = { RDP: 3389, VNC: 5900, SSH: 22 };

/**
 * Servers: persistent RDP/VNC/SSH hosts ("fixed infrastructure"), as opposed to
 * ephemeral containers. Credentials are sealed (AES-256-GCM) into credentialRef.
 * `connect()` opens a browser session that the connection-proxy bridges to guacd.
 */
@Injectable()
export class ServersService {
  constructor(
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  list(orgId: string) {
    return prisma.server.findMany({
      where: { orgId },
      orderBy: { hostname: 'asc' },
      include: { zone: { select: { id: true, name: true } } },
    });
  }

  async create(orgId: string, actorUserId: string, dto: CreateServerDto) {
    const zone = await prisma.deploymentZone.findFirst({ where: { id: dto.zoneId, orgId } });
    if (!zone) throw new NotFoundException('Zone not found');
    if (dto.vmProviderId) await this.assertOwnProvider(orgId, dto.vmProviderId);

    const created = await prisma.server
      .create({
        data: {
          orgId,
          zoneId: dto.zoneId,
          hostname: dto.hostname,
          address: dto.address,
          connectionType: dto.connectionType,
          authMode: dto.authMode,
          continuity: dto.continuity,
          vmTemplate: dto.vmTemplate,
          vmProviderId: dto.vmProviderId,
          vmRef: dto.vmRef,
          maxSessions: dto.maxSessions,
          keyboardLayout: dto.keyboardLayout,
          ...(dto.username || dto.password || dto.security
            ? {
                credentialRef: sealConfig(
                  { username: dto.username, password: dto.password, security: dto.security },
                  this.env.SECRET_SEAL_KEY,
                ),
              }
            : {}),
        },
      })
      .catch((e: unknown) => {
        // (orgId, hostname) is unique. Without this the duplicate reached the
        // admin as a bare 500.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          throw new ConflictException(`A server named ${dto.hostname} already exists.`);
        }
        throw e;
      });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'server.create',
      targetType: 'Server',
      targetId: created.id,
    });
    return created;
  }

  async update(orgId: string, actorUserId: string, id: string, dto: UpdateServerDto) {
    const existing = await prisma.server.findFirst({ where: { id, orgId } });
    if (!existing) throw new NotFoundException('Server not found');
    if (dto.vmProviderId) await this.assertOwnProvider(orgId, dto.vmProviderId);

    let credentialRef: string | undefined;
    if (dto.username !== undefined || dto.password !== undefined || dto.security !== undefined) {
      const prev = existing.credentialRef ? unsealConfig(existing.credentialRef, this.env.SECRET_SEAL_KEY) : {};
      const merged = mergeSealedConfig(prev, {
        ...(dto.username !== undefined ? { username: dto.username } : {}),
        ...(dto.password !== undefined ? { password: dto.password } : {}),
        ...(dto.security !== undefined ? { security: dto.security } : {}),
      });
      credentialRef = sealConfig(merged, this.env.SECRET_SEAL_KEY);
    }

    await prisma.server.updateMany({
      where: { id, orgId },
      data: {
        address: dto.address,
        connectionType: dto.connectionType,
        authMode: dto.authMode,
        continuity: dto.continuity,
        vmTemplate: dto.vmTemplate,
        vmProviderId: dto.vmProviderId,
        vmRef: dto.vmRef,
        maxSessions: dto.maxSessions,
        keyboardLayout: dto.keyboardLayout,
        ...(credentialRef ? { credentialRef } : {}),
      },
    });
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'server.update',
      targetType: 'Server',
      targetId: id,
    });
    return prisma.server.findFirst({ where: { id, orgId } });
  }

  /**
   * A server may only point at its own org's VM provider. The usage poller
   * resolves the provider under the server's org anyway, but a foreign id
   * should fail at the form, not sit in the row doing nothing.
   */
  private async assertOwnProvider(orgId: string, vmProviderId: string) {
    const provider = await prisma.vMProvider.findFirst({ where: { id: vmProviderId, orgId }, select: { id: true } });
    if (!provider) throw new BadRequestException('VM provider not found');
  }

  async remove(orgId: string, actorUserId: string, id: string) {
    const res = await prisma.server.deleteMany({ where: { id, orgId } });
    if (res.count === 0) throw new NotFoundException('Server not found');
    await this.audit.record({
      orgId,
      actorUserId,
      action: 'server.delete',
      targetType: 'Server',
      targetId: id,
    });
    return { ok: true };
  }

  /**
   * Open a browser session against a fixed (non-container) server: create a
   * RUNNING session, publish the proxy connection record (so the guacd bridge
   * reaches the host with the sealed creds), and return the connection URL.
   * No agent / container is involved.
   */
  async connect(user: AuthUser, id: string, opts: { dlp?: unknown } = {}) {
    const server = await prisma.server.findFirst({ where: { id, orgId: user.orgId }, include: { zone: true } });
    if (!server) throw new NotFoundException('Server not found');

    const connectionType = CONN_BY_SERVER[server.connectionType] ?? 'GUAC_RDP';
    const port = PORT_BY_SERVER[server.connectionType] ?? 3389;

    // An RDP server without stored credentials is fine even under NLA: guacd
    // asks for what is missing with a `required` instruction and the viewer
    // shows a Windows sign-in form, so each person signs in as themselves.

    // Reuse a still-live session for the same (user, server) instead of spawning
    // a fresh one on every "Connect" click. Fixed-server sessions have no
    // container/agent to reap, so without this each reconnect leaked a new
    // RUNNING row that piled up in the sessions list forever. Reusing keeps one
    // session per user↔server and simply refreshes its keepalive + proxy record.
    const existing = await prisma.session.findFirst({
      where: {
        orgId: user.orgId,
        userId: user.sub,
        serverId: server.id,
        status: { in: ['RUNNING', 'DEGRADED'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    const session = existing
      ? await prisma.session.update({
          where: { id: existing.id },
          data: { connectionType, host: server.address, internalHost: server.address, port, lastKeepaliveAt: new Date() },
        })
      : await prisma.session.create({
          data: {
            orgId: user.orgId,
            userId: user.sub,
            serverId: server.id,
            zoneId: server.zoneId,
            connectionType,
            status: 'RUNNING',
            workspaceName: server.hostname,
            host: server.address,
            internalHost: server.address,
            port,
            startedAt: new Date(),
            lastKeepaliveAt: new Date(),
          },
        });

    const token = await this.jwt.signAsync(
      { sid: session.id, kasmId: session.kasmId },
      { secret: this.env.SESSION_TOKEN_SECRET, expiresIn: this.env.SESSION_TOKEN_TTL },
    );
    const connectionUrl = sessionConnectionUrl({
      kasmId: session.kasmId,
      proxyBaseUrl: server.zone?.proxyBaseUrl ?? this.env.ASHA_PUBLIC_URL,
      token,
    });
    await prisma.session.update({ where: { id: session.id }, data: { connectionUrl } });

    // The connection-proxy reads this Redis record (by kasmId) to bridge to guacd.
    // Files move through the ASHA drive as the launching workspace's DLP
    // switches say, or both ways for a direct server connect.
    await this.redis.set(
      proxyRecordKey(session.kasmId),
      this.proxyRecord(server, session, fileTransferFromDlp(opts.dlp)),
      PROXY_RECORD_TTL_SEC,
    );

    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.sub,
      action: 'server.connect',
      targetType: 'Server',
      targetId: server.id,
      metadata: { sessionId: session.id },
    });
    return { sessionId: session.id, kasmId: session.kasmId, connectionUrl, connectionType };
  }

  /**
   * Put back the proxy record of a running session that lost it — the viewer
   * slept past its TTL, or Redis came back empty. Without it the proxy answers
   * every redial with "session not found", however often the viewer tries.
   * Never replaces a record that is there. False when nothing was written.
   */
  async restoreProxyRecord(session: {
    id: string;
    orgId: string;
    userId: string | null;
    kasmId: string;
    serverId: string | null;
  }): Promise<boolean> {
    if (!session.serverId) return false;
    const server = await prisma.server.findFirst({ where: { id: session.serverId, orgId: session.orgId } });
    if (!server) return false;
    // The row does not say which workspace opened this session, and a record
    // that says nothing allows files both ways. So the strictest workspace on
    // this server decides, rather than a repair handing out a blocked direction.
    const workspaces = await prisma.workspace.findMany({
      where: { orgId: session.orgId, serverId: server.id },
      select: { dlp: true },
    });
    const switches = workspaces.map((w) => fileTransferFromDlp(w.dlp));
    return this.redis.setIfAbsent(
      proxyRecordKey(session.kasmId),
      this.proxyRecord(server, session, {
        upload: switches.every((s) => s.upload),
        download: switches.every((s) => s.download),
      }),
      PROXY_RECORD_TTL_SEC,
    );
  }

  /** What the connection-proxy needs to reach a fixed server for this session. */
  private proxyRecord(
    server: { address: string; connectionType: string; credentialRef: string | null; keyboardLayout: string | null },
    session: { id: string; kasmId: string; orgId: string; userId: string | null },
    fileTransfer: FileTransferSwitches,
  ) {
    const creds = server.credentialRef
      ? (unsealConfig(server.credentialRef, this.env.SECRET_SEAL_KEY) as {
          username?: string;
          password?: string;
          security?: string;
        })
      : {};
    return {
      sessionId: session.id,
      kasmId: session.kasmId,
      orgId: session.orgId,
      userId: session.userId,
      protocol: server.connectionType, // 'RDP' | 'VNC' | 'SSH'
      internalHost: server.address,
      internalPort: PORT_BY_SERVER[server.connectionType] ?? 3389,
      status: 'RUNNING',
      rdpUser: creds.username,
      rdpPassword: creds.password,
      sshUser: creds.username,
      sshPassword: creds.password,
      security: creds.security,
      // Which keyboard THIS host is set up with. The proxy has only the
      // installation-wide default to fall back on, and one default cannot
      // be right for hosts that are configured differently.
      ...(server.keyboardLayout ? { keyboardLayout: server.keyboardLayout } : {}),
      fileTransfer,
    };
  }

  /**
   * Generate a downloadable `.rdp` file for the native Remote Desktop client
   * ("Open Session In → RDP Client"). The native client connects directly to
   * the server's RDP host, so multi-monitor, clipboard and local-drive access
   * all work through the real client. Returns `{ filename, content }` — the web
   * turns it into a download. No session/Redis record is created (no proxy).
   *
   * Only of use where the host can be reached from the user's machine. The file
   * that goes through ASHA is NativeClientService.rdpFile.
   */
  async rdpFile(
    orgId: string,
    actorUserId: string,
    id: string,
    opts: Pick<RdpFileOptions, 'multimon' | 'clipboard' | 'drives' | 'printers'> = {},
  ) {
    const server = await prisma.server.findFirst({ where: { id, orgId } });
    if (!server) throw new NotFoundException('Server not found');
    if (server.connectionType !== 'RDP') {
      throw new BadRequestException('RDP file download is only available for RDP servers');
    }

    const creds = server.credentialRef
      ? (unsealConfig(server.credentialRef, this.env.SECRET_SEAL_KEY) as { username?: string })
      : {};

    const content = buildRdpFile({
      address: server.address,
      username: creds.username,
      multimon: opts.multimon,
      clipboard: opts.clipboard,
      drives: opts.drives,
      printers: opts.printers,
    });
    const filename = `${server.hostname.replace(/[^a-zA-Z0-9._-]+/g, '-') || 'remote'}.rdp`;

    await this.audit.record({
      orgId,
      actorUserId,
      action: 'server.rdp-file',
      targetType: 'Server',
      targetId: id,
    });
    return { filename, content };
  }
}
