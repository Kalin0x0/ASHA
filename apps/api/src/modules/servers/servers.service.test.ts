import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, PrismaMock } = vi.hoisted(() => {
  // Stand-in for the real Prisma error class so `instanceof` in the service
  // resolves against the same constructor the tests throw.
  class PrismaClientKnownRequestError extends Error {
    code: string;
    constructor(message: string, opts: { code: string }) {
      super(message);
      this.code = opts.code;
    }
  }
  return {
    PrismaMock: { PrismaClientKnownRequestError },
    prismaMock: {
      server: { findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), findFirst: vi.fn() },
      deploymentZone: { findFirst: vi.fn() },
      vMProvider: { findFirst: vi.fn() },
      session: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
      workspace: { findMany: vi.fn() },
    },
  };
});

vi.mock('@asha/db', () => ({ prisma: prismaMock, Prisma: PrismaMock }));

import { sealConfig } from '../../common/config-seal';
import { ServersService } from './servers.service';

const audit = { record: vi.fn().mockResolvedValue(undefined) };
const jwt = { signAsync: vi.fn().mockResolvedValue('token') };
const redis = { set: vi.fn().mockResolvedValue(undefined), setIfAbsent: vi.fn().mockResolvedValue(true) };
const env = {
  SECRET_SEAL_KEY: '0123456789abcdef0123456789abcdef',
  SESSION_TOKEN_SECRET: 'session-secret',
  SESSION_TOKEN_TTL: 120,
  ASHA_PUBLIC_URL: 'https://asha.test',
};

describe('ServersService', () => {
  let svc: ServersService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new ServersService(audit as never, jwt as never, redis as never, env as never);
  });

  it('refuses to create a server in a zone from another org', async () => {
    prismaMock.deploymentZone.findFirst.mockResolvedValue(null);
    await expect(
      svc.create('org1', 'u1', {
        zoneId: 'foreignZone',
        hostname: 'srv1',
        address: '10.0.0.1',
        connectionType: 'RDP',
        authMode: 'PASSWORD',
        continuity: 'NONE',
        maxSessions: 1,
      }),
    ).rejects.toThrow('Zone not found');
    expect(prismaMock.server.create).not.toHaveBeenCalled();
  });

  it('creates a server when the zone is valid', async () => {
    prismaMock.deploymentZone.findFirst.mockResolvedValue({ id: 'z1', orgId: 'org1' });
    prismaMock.server.create.mockResolvedValue({ id: 'srv1' });
    await svc.create('org1', 'u1', {
      zoneId: 'z1',
      hostname: 'srv1',
      address: '10.0.0.1',
      connectionType: 'SSH',
      authMode: 'KEY',
      continuity: 'TMUX',
      maxSessions: 4,
    });
    expect(prismaMock.server.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orgId: 'org1', zoneId: 'z1' }) }),
    );
  });

  it('answers a duplicate hostname with 409 instead of a 500', async () => {
    prismaMock.deploymentZone.findFirst.mockResolvedValue({ id: 'z1', orgId: 'org1' });
    prismaMock.server.create.mockRejectedValue(
      new PrismaMock.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002' }),
    );
    await expect(
      svc.create('org1', 'u1', {
        zoneId: 'z1',
        hostname: 'srv1',
        address: '10.0.0.1',
        connectionType: 'RDP',
        authMode: 'PASSWORD',
        continuity: 'NONE',
        maxSessions: 1,
      }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('srv1') });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not swallow other create failures', async () => {
    prismaMock.deploymentZone.findFirst.mockResolvedValue({ id: 'z1', orgId: 'org1' });
    prismaMock.server.create.mockRejectedValue(new Error('connection lost'));
    await expect(
      svc.create('org1', 'u1', {
        zoneId: 'z1',
        hostname: 'srv1',
        address: '10.0.0.1',
        connectionType: 'RDP',
        authMode: 'PASSWORD',
        continuity: 'NONE',
        maxSessions: 1,
      }),
    ).rejects.toThrow('connection lost');
  });

  it('throws 404 updating a server in another org', async () => {
    prismaMock.server.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.update('org1', 'u1', 'foreign', { maxSessions: 2 })).rejects.toThrow('not found');
  });

  it('generates a .rdp file for an RDP server (multimon/clipboard/drives, no password)', async () => {
    prismaMock.server.findFirst.mockResolvedValue({
      id: 'srv1',
      orgId: 'org1',
      hostname: 'win11 desktop',
      address: '10.0.0.9',
      connectionType: 'RDP',
      credentialRef: null,
    });
    const { filename, content } = await svc.rdpFile('org1', 'u1', 'srv1', {});
    expect(filename).toBe('win11-desktop.rdp');
    expect(content).toContain('full address:s:10.0.0.9:3389');
    expect(content).toContain('use multimon:i:1');
    expect(content).toContain('redirectclipboard:i:1');
    expect(content).toContain('drivestoredirect:s:*');
    expect(content).not.toMatch(/password/i);
  });

  it('refuses a .rdp file for a non-RDP server', async () => {
    prismaMock.server.findFirst.mockResolvedValue({ id: 's', orgId: 'org1', connectionType: 'SSH' });
    await expect(svc.rdpFile('org1', 'u1', 's', {})).rejects.toThrow(/only available for RDP/i);
  });

  it('404s a .rdp file for a server in another org', async () => {
    prismaMock.server.findFirst.mockResolvedValue(null);
    await expect(svc.rdpFile('org1', 'u1', 'foreign', {})).rejects.toThrow('not found');
  });
});

describe('ServersService — hypervisor link', () => {
  let svc: ServersService;
  const base = {
    zoneId: 'z1',
    hostname: 'desk-1',
    address: '10.0.0.2',
    connectionType: 'RDP' as const,
    authMode: 'PASSWORD' as const,
    continuity: 'NONE' as const,
    maxSessions: 1,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new ServersService(audit as never, jwt as never, redis as never, env as never);
    prismaMock.deploymentZone.findFirst.mockResolvedValue({ id: 'z1', orgId: 'org1' });
  });

  it('stores the provider and guest id when the provider is the org\'s own', async () => {
    prismaMock.vMProvider.findFirst.mockResolvedValue({ id: 'pve' });
    prismaMock.server.create.mockResolvedValue({ id: 'srv1' });
    await svc.create('org1', 'u1', { ...base, vmProviderId: 'pve', vmRef: '102' });
    expect(prismaMock.vMProvider.findFirst).toHaveBeenCalledWith({ where: { id: 'pve', orgId: 'org1' }, select: { id: true } });
    expect(prismaMock.server.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ vmProviderId: 'pve', vmRef: '102' }) }),
    );
  });

  it('refuses another org\'s provider on create and on update', async () => {
    prismaMock.vMProvider.findFirst.mockResolvedValue(null);
    await expect(svc.create('org1', 'u1', { ...base, vmProviderId: 'foreign', vmRef: '1' })).rejects.toThrow(
      'VM provider not found',
    );
    expect(prismaMock.server.create).not.toHaveBeenCalled();

    prismaMock.server.findFirst.mockResolvedValue({ id: 'srv1', orgId: 'org1', credentialRef: null });
    await expect(svc.update('org1', 'u1', 'srv1', { vmProviderId: 'foreign' })).rejects.toThrow('VM provider not found');
    expect(prismaMock.server.updateMany).not.toHaveBeenCalled();
  });

  it('unlinks with null without asking for a provider', async () => {
    prismaMock.server.findFirst.mockResolvedValue({ id: 'srv1', orgId: 'org1', credentialRef: null });
    prismaMock.server.updateMany.mockResolvedValue({ count: 1 });
    await svc.update('org1', 'u1', 'srv1', { vmProviderId: null, vmRef: null });
    expect(prismaMock.vMProvider.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.server.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ vmProviderId: null, vmRef: null }) }),
    );
  });
});

describe('ServersService — proxy record', () => {
  let svc: ServersService;
  const SERVER = {
    id: 'srv1',
    orgId: 'org1',
    hostname: 'desk-1',
    address: '192.0.2.10',
    connectionType: 'RDP',
    keyboardLayout: 'de-de-qwertz',
    credentialRef: sealConfig({ username: 'demo', password: 'demo-pass', security: 'nla' }, env.SECRET_SEAL_KEY),
    zone: null,
  };
  const SESSION = { id: 'sess1', orgId: 'org1', userId: 'u1', kasmId: 'kid1', serverId: 'srv1' };
  const RECORD = {
    sessionId: 'sess1',
    kasmId: 'kid1',
    orgId: 'org1',
    userId: 'u1',
    protocol: 'RDP',
    internalHost: '192.0.2.10',
    internalPort: 3389,
    status: 'RUNNING',
    rdpUser: 'demo',
    rdpPassword: 'demo-pass',
    sshUser: 'demo',
    sshPassword: 'demo-pass',
    security: 'nla',
    keyboardLayout: 'de-de-qwertz',
    fileTransfer: { upload: true, download: true },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new ServersService(audit as never, jwt as never, redis as never, env as never);
    prismaMock.server.findFirst.mockResolvedValue(SERVER);
    prismaMock.session.findFirst.mockResolvedValue(null);
    prismaMock.session.create.mockResolvedValue(SESSION);
    prismaMock.session.update.mockResolvedValue({});
    prismaMock.workspace.findMany.mockResolvedValue([]);
  });

  it('restores exactly what connect wrote', async () => {
    await svc.connect({ sub: 'u1', orgId: 'org1' } as never, 'srv1');
    expect(redis.set).toHaveBeenCalledWith('asha:proxy:session:kid1', RECORD, 3600);

    await expect(svc.restoreProxyRecord(SESSION)).resolves.toBe(true);
    // Only into a gap: a connect that got there first has the fresher record.
    expect(redis.setIfAbsent).toHaveBeenCalledWith('asha:proxy:session:kid1', RECORD, 3600);
  });

  it('keeps a direction shut that any workspace on the server shuts', async () => {
    prismaMock.workspace.findMany.mockResolvedValue([{ dlp: {} }, { dlp: { uploads: false } }]);
    await svc.restoreProxyRecord(SESSION);
    expect(prismaMock.workspace.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: 'org1', serverId: 'srv1' } }),
    );
    expect(redis.setIfAbsent.mock.calls[0]![1].fileTransfer).toEqual({ upload: false, download: true });
  });

  it('writes nothing for a server that is gone or was never there', async () => {
    await expect(svc.restoreProxyRecord({ ...SESSION, serverId: null })).resolves.toBe(false);
    prismaMock.server.findFirst.mockResolvedValue(null);
    await expect(svc.restoreProxyRecord(SESSION)).resolves.toBe(false);
    expect(prismaMock.server.findFirst).toHaveBeenLastCalledWith({ where: { id: 'srv1', orgId: 'org1' } });
    expect(redis.setIfAbsent).not.toHaveBeenCalled();
  });
});
