import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    setting: { findUnique: vi.fn() },
    session: { findFirst: vi.fn() },
    workspace: { findMany: vi.fn() },
    userGroup: { findMany: vi.fn() },
    server: { findFirst: vi.fn() },
    user: { findFirst: vi.fn() },
    refreshToken: { findFirst: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock, runWithTenant: (_ctx: unknown, fn: () => unknown) => fn() }));
vi.mock('../../common/audit.service', () => ({ AuditService: class {} }));
vi.mock('../sessions/sessions.service', () => ({ SessionsService: class {} }));
vi.mock('../watermarks/watermarks.service', () => ({ WatermarksService: class {} }));

import { sealConfig } from '../../common/config-seal';
import { NativeClientService } from './native-client.service';

const USER = { sub: 'u1', orgId: 'o1', email: 'u@x.io', isSystemAdmin: false, sid: 's1' };
const SEAL_KEY = 'k'.repeat(32);
const SESSION = {
  id: 'sess1',
  userId: 'u1',
  kasmId: 'k1',
  serverId: 'srv1',
  status: 'RUNNING',
  connectionType: 'GUAC_RDP',
};

describe('NativeClientService', () => {
  const sessions = { keepalive: vi.fn() };
  const watermarks = { resolveForSession: vi.fn() };
  const audit = { record: vi.fn() };
  const jwt = { signAsync: vi.fn(), verifyAsync: vi.fn() };
  const rbac = { effectivePermissions: vi.fn() };
  let svc: NativeClientService;

  beforeEach(() => {
    vi.resetAllMocks();
    jwt.signAsync.mockResolvedValue('ticket');
    watermarks.resolveForSession.mockResolvedValue(null);
    prismaMock.setting.findUnique.mockResolvedValue({ valueJson: true });
    prismaMock.session.findFirst.mockResolvedValue(SESSION);
    prismaMock.workspace.findMany.mockResolvedValue([{ id: 'w1', dlp: {} }]);
    prismaMock.userGroup.findMany.mockResolvedValue([{ groupId: 'g1' }]);
    svc = new NativeClientService(
      sessions as never,
      watermarks as never,
      audit as never,
      jwt as never,
      { JWT_ACCESS_SECRET: 'secret', SECRET_SEAL_KEY: SEAL_KEY, ASHA_PUBLIC_URL: 'https://asha.example.org' } as never,
      rbac as never,
    );
  });

  it('hands the owner a short ticket for this one session and writes it down', async () => {
    expect(await svc.ticket(USER, 'sess1')).toEqual({ ticket: 'ticket', path: '/proxy/tunnel/k1', nla: true });
    expect(jwt.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'u1', orgId: 'o1', kasmId: 'k1', typ: 'native', sid: 's1', jti: expect.any(String) }),
      { secret: 'secret', expiresIn: 60 },
    );
    expect(sessions.keepalive).toHaveBeenCalledWith('sess1', USER);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'session.native_connect', targetId: 'sess1' }));
  });

  it('says who signs in there, and never with what', async () => {
    prismaMock.server.findFirst.mockResolvedValue({
      credentialRef: sealConfig({ username: 'CORP\\ada', password: 'hunter2', security: 'tls' }, SEAL_KEY),
    });
    const connection = await svc.ticket(USER, 'sess1');
    expect(connection).toMatchObject({ user: 'CORP\\ada' });
    expect(JSON.stringify(connection)).not.toContain('hunter2');
  });

  it.each([
    [undefined, true],
    ['any', true],
    ['nla', true],
    // Without NLA the client offers no encryption at all, which a TLS host refuses.
    ['tls', true],
    ['rdp', false],
  ])('for a host set to %s asks with NLA: %s', async (security, nla) => {
    prismaMock.server.findFirst.mockResolvedValue({ credentialRef: sealConfig({ security }, SEAL_KEY) });
    expect(await svc.ticket(USER, 'sess1')).toMatchObject({ nla });
  });

  it.each([
    ['CORP\\ada', 'CORP\\ada'],
    ['ada@corp.example', 'ada@corp.example'],
    ['ada', undefined],
  ])('names the account %s only with its domain', async (username, user) => {
    prismaMock.server.findFirst.mockResolvedValue({ credentialRef: sealConfig({ username }, SEAL_KEY) });
    expect((await svc.ticket(USER, 'sess1')).user).toBe(user);
  });

  it.each([[null], [{ valueJson: false }], [{ valueJson: 'false' }]])('is off unless turned on (%j)', async (row) => {
    prismaMock.setting.findUnique.mockResolvedValue(row);
    expect(await svc.enabled('o1')).toBe(false);
    await expect(svc.ticket(USER, 'sess1')).rejects.toThrow(/turned off/);
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it('refuses everybody but the owner, administrators included', async () => {
    await expect(svc.ticket({ ...USER, sub: 'admin', isSystemAdmin: true }, 'sess1')).rejects.toThrow(/not found/);
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['a container', { serverId: null, connectionType: 'KASMVNC' }],
    ['a VNC server', { connectionType: 'GUAC_VNC' }],
    ['a session that ended', { status: 'DESTROYED' }],
  ])('refuses %s', async (_name, patch) => {
    prismaMock.session.findFirst.mockResolvedValue({ ...SESSION, ...patch });
    await expect(svc.ticket(USER, 'sess1')).rejects.toThrow();
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it.each(['clipboardUp', 'clipboardDown', 'uploads', 'downloads', 'printing', 'audioIn', 'audioOut'])(
    'keeps a desktop with %s blocked in the viewer',
    async (key) => {
      // The second workspace on the same server: the session does not say which
      // one opened it, so the stricter one has to win.
      prismaMock.workspace.findMany.mockResolvedValue([
        { id: 'w1', dlp: {} },
        { id: 'w2', dlp: { [key]: false } },
      ]);
      await expect(svc.ticket(USER, 'sess1')).rejects.toThrow(/protected/);
      expect(jwt.signAsync).not.toHaveBeenCalled();
    },
  );

  it('keeps a watermarked desktop in the viewer, whichever way the watermark got there', async () => {
    watermarks.resolveForSession.mockResolvedValue({ watermarkText: 'u1' });
    await expect(svc.ticket(USER, 'sess1')).rejects.toThrow(/protected/);

    watermarks.resolveForSession.mockResolvedValue(null);
    prismaMock.workspace.findMany.mockResolvedValue([{ id: 'w1', dlp: { watermark: { text: 'x' } } }]);
    await expect(svc.ticket(USER, 'sess1')).rejects.toThrow(/protected/);
  });

  it('asks for watermarks on a server without a workspace too', async () => {
    prismaMock.workspace.findMany.mockResolvedValue([]);
    await svc.ticket(USER, 'sess1');
    expect(watermarks.resolveForSession).toHaveBeenCalledWith('o1', { userId: 'u1', groupIds: ['g1'], workspaceId: '' });
  });

  describe('connection file', () => {
    const SERVER = { hostname: 'Design PC 1', address: '10.0.0.5' };

    beforeEach(() => {
      jwt.signAsync.mockResolvedValue('file-token');
      prismaMock.server.findFirst.mockResolvedValue({
        ...SERVER,
        credentialRef: sealConfig({ username: 'CORP\\ada', password: 'hunter2' }, SEAL_KEY),
      });
    });

    it('leads through ASHA and gives neither the address of the host nor a password away', async () => {
      const { filename, content } = await svc.rdpFile(USER, 'sess1', { drives: false });
      expect(filename).toBe('Design-PC-1.rdp');
      expect(content).toContain('full address:s:Design-PC-1:3389\r\n');
      expect(content).toContain('gatewayhostname:s:asha.example.org\r\n');
      expect(content).toContain('gatewayusagemethod:i:1\r\n');
      expect(content).toContain('gatewaycredentialssource:i:5\r\n');
      expect(content).toContain('gatewayaccesstoken:s:file-token\r\n');
      expect(content).toContain('username:s:ada\r\n');
      expect(content).toContain('drivestoredirect:s:\r\n');
      expect(content).not.toContain('10.0.0.5');
      expect(content).not.toContain('hunter2');
      expect(jwt.signAsync).toHaveBeenCalledWith(
        { sub: 'u1', orgId: 'o1', sessionId: 'sess1', typ: 'gateway', sid: 's1' },
        { secret: 'secret', expiresIn: 12 * 3600 },
      );
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'session.rdp_file', targetId: 'sess1' }));
    });

    it('calls a host by its real name if it has one', async () => {
      prismaMock.server.findFirst.mockResolvedValue({ ...SERVER, address: 'pc1.corp.example' });
      const { content } = await svc.rdpFile(USER, 'sess1');
      expect(content).toContain('full address:s:pc1.corp.example:3389\r\n');
    });

    it('is not handed out where a ticket would not be', async () => {
      prismaMock.workspace.findMany.mockResolvedValue([{ id: 'w1', dlp: { clipboardUp: false } }]);
      await expect(svc.rdpFile(USER, 'sess1')).rejects.toThrow(/protected/);
      await expect(svc.rdpFile({ ...USER, sub: 'u2' }, 'sess1')).rejects.toThrow(/not found/);
      prismaMock.setting.findUnique.mockResolvedValue(null);
      await expect(svc.rdpFile(USER, 'sess1')).rejects.toThrow(/turned off/);
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });
  });

  describe('trading the token of a connection file', () => {
    const CLAIMS = { sub: 'u1', orgId: 'o1', sessionId: 'sess1', typ: 'gateway', sid: 's1' };
    const ACCOUNT = { email: 'u@x.io', isSystemAdmin: false, deactivatesAt: null };

    beforeEach(() => {
      jwt.verifyAsync.mockResolvedValue(CLAIMS);
      prismaMock.user.findFirst.mockResolvedValue(ACCOUNT);
      prismaMock.refreshToken.findFirst.mockResolvedValue({ id: 'r1' });
      rbac.effectivePermissions.mockResolvedValue(new Set(['SESSION_LAUNCH']));
    });

    it('gives a ticket for this one session, each time anew', async () => {
      expect(await svc.trade('file-token')).toEqual({ ticket: 'ticket' });
      expect(jwt.verifyAsync).toHaveBeenCalledWith('file-token', { secret: 'secret' });
      expect(jwt.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ sub: 'u1', orgId: 'o1', kasmId: 'k1', typ: 'native', sid: 's1' }),
        { secret: 'secret', expiresIn: 60 },
      );
      expect(sessions.keepalive).toHaveBeenCalledWith('sess1', USER);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'session.native_connect', metadata: { serverId: 'srv1', via: 'gateway' } }),
      );
    });

    it.each([
      ['an access token', { typ: undefined }],
      ['a tunnel ticket', { typ: 'native' }],
      ['a token without a session', { sessionId: undefined }],
    ])('takes nothing but such a token: %s', async (_name, patch) => {
      jwt.verifyAsync.mockResolvedValue({ ...CLAIMS, ...patch });
      await expect(svc.trade('x')).rejects.toThrow(/Invalid or expired/);
      expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
    });

    it('takes neither an expired one nor none at all', async () => {
      jwt.verifyAsync.mockRejectedValue(new Error('jwt expired'));
      await expect(svc.trade('x')).rejects.toThrow(/Invalid or expired/);
      await expect(svc.trade(undefined)).rejects.toThrow(/Invalid or expired/);
    });

    it.each([
      ['a disabled account', () => prismaMock.user.findFirst.mockResolvedValue(null)],
      ['an account whose time ran out', () => prismaMock.user.findFirst.mockResolvedValue({ ...ACCOUNT, deactivatesAt: new Date(0) })],
      ['a sign-out', () => prismaMock.refreshToken.findFirst.mockResolvedValue(null)],
      ['a lost right to launch', () => rbac.effectivePermissions.mockResolvedValue(new Set(['SESSION_VIEW']))],
      ['a switched-off policy', () => prismaMock.setting.findUnique.mockResolvedValue(null)],
      ['an ended session', () => prismaMock.session.findFirst.mockResolvedValue({ ...SESSION, status: 'DESTROYED' })],
      ['a protection added since', () => watermarks.resolveForSession.mockResolvedValue({ watermarkText: 'u1' })],
    ])('counts %s at once', async (_name, arrange) => {
      arrange();
      await expect(svc.trade('file-token')).rejects.toThrow();
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });
  });
});
