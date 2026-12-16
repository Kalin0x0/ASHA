import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const { db, otp, password } = vi.hoisted(() => ({
  db: {
    org: { findUnique: vi.fn() },
    user: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    twoFactorMethod: { create: vi.fn(), findFirst: vi.fn(), deleteMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    twoFactorRecoveryCode: { updateMany: vi.fn(), count: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    refreshToken: { create: vi.fn() },
    setting: { findUnique: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => ops),
  },
  otp: vi.fn(),
  password: vi.fn(),
}));
vi.mock('@asha/db', () => ({ prisma: db }));
vi.mock('@asha/crypto', async (original) => ({ ...(await original<object>()), verifyPassword: password }));
vi.mock('otplib', () => ({ verify: otp, generateSecret: () => 'BASE32SECRET', generateURI: () => 'otpauth://test' }));
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,test' } }));
import { hashToken } from '@asha/crypto';
import { AuthService } from './auth.service';

const audit = { record: vi.fn() };
const env = { SECRET_SEAL_KEY: 'test-key', JWT_ACCESS_SECRET: 'access', JWT_REFRESH_SECRET: 'refresh', JWT_ACCESS_TTL: 900, JWT_REFRESH_TTL: 3600 };
const jwt = { signAsync: vi.fn().mockResolvedValue('token'), verifyAsync: vi.fn() };
const plainUser = { id: 'u', orgId: 'o', email: 'a@b.test', username: 'a', status: 'ACTIVE', isSystemAdmin: false, deactivatesAt: null, credentials: [{ kind: 'PASSWORD', secret: 'hash' }], twoFactorMethods: [] };
const totpUser = { ...plainUser, twoFactorMethods: [{ id: 'm', type: 'TOTP', confirmed: true, secret: 'BASE32SECRET', lastUsedAt: null }] };
const svc = () => new AuthService(jwt as never, {} as never, audit as never, env as never);

const rejection = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
};

describe('backup codes at sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    password.mockResolvedValue(true);
    db.user.findMany.mockResolvedValue([totpUser]);
  });

  it('accepts an unused backup code in place of the TOTP and spends it', async () => {
    db.twoFactorRecoveryCode.updateMany.mockResolvedValue({ count: 1 });
    db.twoFactorRecoveryCode.count.mockResolvedValue(9);
    await expect(svc().login({ email: 'a@b.test', password: 'pw', totp: 'ABCDE-23456' })).resolves.toBeDefined();
    expect(otp).not.toHaveBeenCalled();
    // Matched by hash of the canonical form, and only while still unused.
    expect(db.twoFactorRecoveryCode.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u', codeHash: hashToken('abcde23456'), usedAt: null },
      data: { usedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.recovery_code_used', metadata: { remaining: 9 } }));
  });

  it('turns a spent or unknown backup code away like a wrong TOTP', async () => {
    db.twoFactorRecoveryCode.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc().login({ email: 'a@b.test', password: 'pw', totp: 'abcde-23456' })).rejects.toThrow('Invalid two-factor code');
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('does not touch the database for input that cannot be a backup code', async () => {
    await expect(svc().login({ email: 'a@b.test', password: 'pw', totp: 'abcd0-23456' })).rejects.toThrow('Invalid two-factor code');
    expect(db.twoFactorRecoveryCode.updateMany).not.toHaveBeenCalled();
  });
});

describe('forced enrollment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    password.mockResolvedValue(true);
    db.user.findMany.mockResolvedValue([plainUser]);
  });

  it('lets an account without two-factor in while the org does not require it', async () => {
    db.setting.findUnique.mockResolvedValue(null);
    await expect(svc().login({ email: 'a@b.test', password: 'pw' })).resolves.toMatchObject({ accessToken: 'token' });
  });

  it('answers a right password with a setup token, not a session, when the org requires it', async () => {
    db.setting.findUnique.mockResolvedValue({ valueJson: true });
    const err = await rejection(svc().login({ email: 'a@b.test', password: 'pw' }));
    expect(err).toBeInstanceOf(UnauthorizedException);
    expect((err as UnauthorizedException).getResponse()).toMatchObject({
      code: 'TOTP_SETUP_REQUIRED',
      enrollmentToken: 'token',
    });
    expect(jwt.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'u', typ: 'mfa-setup' }),
      expect.objectContaining({ secret: 'access', expiresIn: 600 }),
    );
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('reads the requirement when the settings editor stored it as text', async () => {
    db.setting.findUnique.mockResolvedValue({ valueJson: 'true' });
    await expect(svc().login({ email: 'a@b.test', password: 'pw' })).rejects.toThrow('Two-factor setup required');
  });

  it('still asks for the wrong password first', async () => {
    db.setting.findUnique.mockResolvedValue({ valueJson: true });
    password.mockResolvedValue(false);
    await expect(svc().login({ email: 'a@b.test', password: 'nope' })).rejects.toThrow('Invalid credentials');
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it('refuses an ordinary access token as a setup token', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'u' });
    await expect(svc().startTwoFactorSetup('access-token')).rejects.toThrow('sign in again');
    expect(db.twoFactorMethod.create).not.toHaveBeenCalled();
  });

  it('finishes setup by confirming the method, spending the code and signing in', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'u', typ: 'mfa-setup' });
    db.user.findUnique.mockResolvedValue(plainUser);
    db.twoFactorMethod.findFirst
      .mockResolvedValueOnce(null) // no confirmed method yet
      .mockResolvedValueOnce({ id: 'm', secret: 'BASE32SECRET' }); // the pending one
    otp.mockResolvedValue({ valid: true });
    db.twoFactorMethod.updateMany.mockResolvedValue({ count: 1 });

    const res = await svc().finishTwoFactorSetup({ enrollmentToken: 't', methodId: 'm', code: '123456' });

    // Confirmed only while still pending, then the window spent.
    expect(db.twoFactorMethod.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'm', confirmed: false },
      data: { confirmed: true },
    });
    expect(db.twoFactorMethod.updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: { lastUsedAt: expect.any(Date) } }));
    expect(res).toMatchObject({ accessToken: 'token', refreshToken: 'token' });
    expect(res.recoveryCodes).toHaveLength(10);
  });

  it('will not set up over an authenticator that is already on', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'u', typ: 'mfa-setup' });
    db.user.findUnique.mockResolvedValue(plainUser);
    db.twoFactorMethod.findFirst.mockResolvedValue({ id: 'existing' });
    await expect(svc().startTwoFactorSetup('t')).rejects.toThrow('already on');
    expect(db.twoFactorMethod.create).not.toHaveBeenCalled();
  });
});

describe('enrollment from the profile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('drops an abandoned pending enrollment and returns the key for manual entry', async () => {
    db.user.findUnique.mockResolvedValue(plainUser);
    db.twoFactorMethod.findFirst.mockResolvedValue(null);
    db.twoFactorMethod.create.mockResolvedValue({ id: 'm2' });
    const res = await svc().enrollTotp('u');
    expect(db.twoFactorMethod.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u', type: 'TOTP', confirmed: false } });
    expect(res).toMatchObject({ methodId: 'm2', secret: 'BASE32SECRET' });
  });

  it('hands out ten backup codes on confirm and keeps only their hashes', async () => {
    db.twoFactorMethod.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'm', secret: 'BASE32SECRET' });
    db.twoFactorMethod.updateMany.mockResolvedValue({ count: 1 });
    otp.mockResolvedValue({ valid: true });
    const { recoveryCodes } = await svc().confirmTotp('u', { methodId: 'm', code: '123456' });

    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const code of recoveryCodes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);

    const stored = db.twoFactorRecoveryCode.createMany.mock.calls[0]![0].data as { codeHash: string }[];
    expect(stored.map((r) => r.codeHash)).toEqual(recoveryCodes.map((c) => hashToken(c.replace('-', ''))));
    // A new set replaces the old one, used or not.
    expect(db.twoFactorRecoveryCode.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u' } });
  });

  it('confirms a pending method only once, so a double submit cannot void the first codes', async () => {
    db.twoFactorMethod.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'm', secret: 'BASE32SECRET' });
    db.twoFactorMethod.updateMany.mockResolvedValue({ count: 0 });
    otp.mockResolvedValue({ valid: true });
    await expect(svc().confirmTotp('u', { methodId: 'm', code: '123456' })).rejects.toThrow('Pending TOTP enrollment not found');
    expect(db.twoFactorRecoveryCode.createMany).not.toHaveBeenCalled();
  });

  it('refuses a second authenticator on top of a confirmed one', async () => {
    db.user.findUnique.mockResolvedValue(plainUser);
    db.twoFactorMethod.findFirst.mockResolvedValue({ id: 'existing' });
    await expect(svc().enrollTotp('u')).rejects.toThrow('already on');
  });

  it('wants a current code before replacing the backup codes', async () => {
    db.twoFactorMethod.findFirst.mockResolvedValue({ id: 'm', secret: 'BASE32SECRET' });
    otp.mockResolvedValue({ valid: false });
    await expect(svc().regenerateRecoveryCodes('u', '000000')).rejects.toThrow('Invalid two-factor code');
    expect(db.twoFactorRecoveryCode.createMany).not.toHaveBeenCalled();
  });
});
