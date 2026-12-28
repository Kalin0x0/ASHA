import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const { db, password } = vi.hoisted(() => ({
  db: {
    org: { findUnique: vi.fn(), findFirst: vi.fn() },
    user: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    refreshToken: { create: vi.fn() },
    setting: { findUnique: vi.fn() },
  },
  password: vi.fn(),
}));
vi.mock('@asha/db', () => ({ prisma: db }));
vi.mock('@asha/crypto', async (original) => ({ ...(await original<object>()), verifyPassword: password }));
import { AuthService } from './auth.service';

const audit = { record: vi.fn() };
const env = { SECRET_SEAL_KEY: 'test-key', JWT_ACCESS_SECRET: 'access', JWT_REFRESH_SECRET: 'refresh', JWT_ACCESS_TTL: 900, JWT_REFRESH_TTL: 3600 };
const jwt = { signAsync: vi.fn().mockResolvedValue('token'), verifyAsync: vi.fn() };
const localUser = { id: 'u', orgId: 'o', email: 'a@b.test', username: 'a', status: 'ACTIVE', isSystemAdmin: false, deactivatesAt: null, credentials: [{ kind: 'PASSWORD', secret: 'hash' }], twoFactorMethods: [] };
const adUser = { ...localUser, id: 'd', email: 'jane@corp.test', username: 'jane', credentials: [] };

const rejection = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
};

describe('sign-in through a directory', () => {
  const directory = vi.fn();
  const svc = () => {
    const s = new AuthService(jwt as never, {} as never, audit as never, env as never);
    s.useDirectoryLogin(directory);
    return s;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    db.org.findFirst.mockResolvedValue({ id: 'o' });
    db.setting.findUnique.mockResolvedValue(null);
    db.user.findUnique.mockResolvedValue(adUser);
  });

  it('leaves an account with a local password to that password', async () => {
    db.user.findMany.mockResolvedValue([localUser]);
    password.mockResolvedValue(false);
    await expect(svc().login({ email: 'a', password: 'pw' })).rejects.toThrow('Invalid credentials');
    expect(directory).not.toHaveBeenCalled();
  });

  it('asks the primary org directory about a name it does not know', async () => {
    db.user.findMany.mockResolvedValue([]);
    directory.mockResolvedValue({ id: 'd' });
    await expect(svc().login({ email: 'CORP\\jane', password: 'pw' })).resolves.toMatchObject({ accessToken: 'token' });
    expect(directory).toHaveBeenCalledWith('o', 'CORP\\jane', 'pw');
    expect(password).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.login', metadata: { method: 'ldap' } }));
  });

  it('sends an account the directory created back to the directory', async () => {
    db.user.findMany.mockResolvedValue([adUser]);
    directory.mockResolvedValue({ id: 'd' });
    await expect(svc().login({ email: 'jane', password: 'pw' })).resolves.toBeDefined();
    expect(directory).toHaveBeenCalledOnce();
  });

  describe('for an account linked to its directory entry', () => {
    const linked = { ...localUser, federatedFrom: 'p1', externalId: 'ldap:g1' };

    beforeEach(() => {
      db.user.findMany.mockResolvedValue([linked]);
      db.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({ ...linked, id: where.id }));
    });

    it('takes the local password without asking the directory', async () => {
      password.mockResolvedValue(true);
      await expect(svc().login({ email: 'a', password: 'local' })).resolves.toBeDefined();
      expect(directory).not.toHaveBeenCalled();
    });

    it('takes the directory password as well', async () => {
      password.mockResolvedValue(false);
      directory.mockResolvedValue({ id: 'u' });
      await expect(svc().login({ email: 'a', password: 'windows' })).resolves.toBeDefined();
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ metadata: { method: 'ldap' } }));
    });

    it('refuses the password of a namesake', async () => {
      password.mockResolvedValue(false);
      directory.mockResolvedValue({ id: 'somebody-else' });
      await expect(svc().login({ email: 'a', password: 'theirs' })).rejects.toThrow('Invalid credentials');
      expect(db.refreshToken.create).not.toHaveBeenCalled();
    });

    it('refuses a password neither knows', async () => {
      password.mockResolvedValue(false);
      directory.mockResolvedValue(null);
      await expect(svc().login({ email: 'a', password: 'wrong' })).rejects.toThrow('Invalid credentials');
    });
  });

  it('turns the name away when the directory says no', async () => {
    db.user.findMany.mockResolvedValue([]);
    directory.mockResolvedValue(null);
    await expect(svc().login({ email: 'jane', password: 'wrong' })).rejects.toThrow('Invalid credentials');
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('still wants the second factor', async () => {
    db.user.findMany.mockResolvedValue([]);
    directory.mockResolvedValue({ id: 'd' });
    db.user.findUnique.mockResolvedValue({
      ...adUser,
      twoFactorMethods: [{ id: 'm', type: 'TOTP', confirmed: true, secret: 'x', lastUsedAt: null }],
    });
    await expect(svc().login({ email: 'jane', password: 'pw' })).rejects.toThrow('Two-factor code required');
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('walks a directory account through enrollment when the org requires two-factor', async () => {
    db.user.findMany.mockResolvedValue([]);
    directory.mockResolvedValue({ id: 'd' });
    db.setting.findUnique.mockResolvedValue({ valueJson: true });
    const err = await rejection(svc().login({ email: 'jane', password: 'pw' }));
    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).getResponse()).toMatchObject({ code: 'TOTP_SETUP_REQUIRED' });
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('does the same for the named-provider route', async () => {
    db.setting.findUnique.mockResolvedValue({ valueJson: true });
    const err = await rejection(svc().finishDirectorySignIn('d', undefined));
    expect((err as UnauthorizedException).getResponse()).toMatchObject({ code: 'TOTP_SETUP_REQUIRED' });
  });

  it('refuses a disabled directory account', async () => {
    db.user.findMany.mockResolvedValue([]);
    directory.mockResolvedValue({ id: 'd' });
    db.user.findUnique.mockResolvedValue({ ...adUser, status: 'DISABLED' });
    await expect(svc().login({ email: 'jane', password: 'pw' })).rejects.toThrow('Invalid credentials');
  });
});
