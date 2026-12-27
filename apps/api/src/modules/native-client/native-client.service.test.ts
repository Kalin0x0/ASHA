import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    setting: { findUnique: vi.fn() },
    session: { findFirst: vi.fn() },
    workspace: { findMany: vi.fn() },
    userGroup: { findMany: vi.fn() },
    server: { findFirst: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));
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
  const jwt = { signAsync: vi.fn() };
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
      { JWT_ACCESS_SECRET: 'secret', SECRET_SEAL_KEY: SEAL_KEY } as never,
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
    expect(connection).toMatchObject({ user: 'CORP\\ada', nla: false });
    expect(JSON.stringify(connection)).not.toContain('hunter2');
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
});
