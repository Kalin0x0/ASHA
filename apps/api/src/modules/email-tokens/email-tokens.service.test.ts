import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    org: { findUnique: vi.fn() },
    user: { findMany: vi.fn(), update: vi.fn() },
    emailToken: { findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    userCredential: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
  },
}));

// runUnscoped just runs the callback — the scoping behaviour is the db package's
// own concern and is tested there.
vi.mock('@asha/db', () => ({ prisma: prismaMock, runUnscoped: (fn: () => unknown) => fn() }));
vi.mock('@asha/crypto', () => ({
  hashPassword: vi.fn(async () => 'hashed'),
  // Deterministic, reversible-enough stand-ins so a test can assert the hash link.
  hashToken: vi.fn((t: string) => `h:${t}`),
  randomToken: vi.fn(() => 'minted-token'),
}));

import { EmailTokensService } from './email-tokens.service';

const env = { ASHA_PUBLIC_URL: 'https://asha.example/' } as never;

function makeService(mailEnabled = true) {
  const mail = {
    enabled: mailEnabled,
    sendPasswordReset: vi.fn().mockResolvedValue(true),
    sendInvite: vi.fn().mockResolvedValue(true),
  };
  return { svc: new EmailTokensService(env, mail as never), mail };
}

beforeEach(() => vi.clearAllMocks());

describe('requestPasswordReset', () => {
  it('mails a reset link to the single matching active account', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', orgId: 'o1', email: 'a@x.io', locale: 'de', status: 'ACTIVE' },
    ]);
    const { svc, mail } = makeService();
    const res = await svc.requestPasswordReset('A@X.io');
    expect(res).toEqual({ ok: true });
    expect(prismaMock.emailToken.create).toHaveBeenCalledOnce();
    // Trailing slash on the base URL must not double up in the link.
    expect(mail.sendPasswordReset).toHaveBeenCalledWith(
      'a@x.io',
      'https://asha.example/reset-password?token=minted-token',
      'de',
      expect.any(Number),
    );
  });

  it('is a silent no-op when the address is unknown', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    const { svc, mail } = makeService();
    expect(await svc.requestPasswordReset('nobody@x.io')).toEqual({ ok: true });
    expect(prismaMock.emailToken.create).not.toHaveBeenCalled();
    expect(mail.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('refuses to guess when an address is ambiguous across tenants', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', orgId: 'o1', email: 'a@x.io', locale: 'en', status: 'ACTIVE' },
      { id: 'u2', orgId: 'o2', email: 'a@x.io', locale: 'en', status: 'ACTIVE' },
    ]);
    const { svc, mail } = makeService();
    expect(await svc.requestPasswordReset('a@x.io')).toEqual({ ok: true });
    expect(mail.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('still reports success but sends nothing while SMTP is disabled', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', orgId: 'o1', email: 'a@x.io', locale: 'en', status: 'ACTIVE' },
    ]);
    const { svc, mail } = makeService(false);
    expect(await svc.requestPasswordReset('a@x.io')).toEqual({ ok: true });
    expect(mail.sendPasswordReset).not.toHaveBeenCalled();
  });
});

describe('resetPassword', () => {
  const liveToken = {
    id: 't1',
    kind: 'PASSWORD_RESET',
    usedAt: null,
    expiresAt: new Date(Date.now() + 3_600_000),
    user: { id: 'u1', orgId: 'o1', email: 'a@x.io', locale: 'en', status: 'ACTIVE' },
  };

  it('sets the password and revokes live sessions', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue(liveToken);
    prismaMock.emailToken.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.userCredential.findFirst.mockResolvedValue({ id: 'c1' });
    const { svc } = makeService();
    await svc.resetPassword('tok', 'new-password');
    expect(prismaMock.userCredential.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { secret: 'hashed' } });
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledOnce();
  });

  it('creates a credential when the account had none', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue(liveToken);
    prismaMock.emailToken.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.userCredential.findFirst.mockResolvedValue(null);
    const { svc } = makeService();
    await svc.resetPassword('tok', 'new-password');
    expect(prismaMock.userCredential.create).toHaveBeenCalledOnce();
  });

  it('rejects an expired token', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue({ ...liveToken, expiresAt: new Date(Date.now() - 1000) });
    const { svc } = makeService();
    await expect(svc.resetPassword('tok', 'pw-long-enough')).rejects.toThrow(/invalid or has expired/);
    expect(prismaMock.emailToken.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an already-used token', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue({ ...liveToken, usedAt: new Date() });
    const { svc } = makeService();
    await expect(svc.resetPassword('tok', 'pw-long-enough')).rejects.toThrow(/invalid or has expired/);
  });

  it('rejects an invite token presented to the reset path (wrong kind)', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue({ ...liveToken, kind: 'INVITE' });
    const { svc } = makeService();
    await expect(svc.resetPassword('tok', 'pw-long-enough')).rejects.toThrow(/invalid or has expired/);
  });

  it('loses the single-use race when another click consumed the token first', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue(liveToken);
    prismaMock.emailToken.updateMany.mockResolvedValue({ count: 0 });
    const { svc } = makeService();
    await expect(svc.resetPassword('tok', 'pw-long-enough')).rejects.toThrow(/invalid or has expired/);
    expect(prismaMock.userCredential.update).not.toHaveBeenCalled();
  });
});

describe('acceptInvite', () => {
  it('sets the password and activates the invited account', async () => {
    prismaMock.emailToken.findUnique.mockResolvedValue({
      id: 't2',
      kind: 'INVITE',
      usedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000),
      user: { id: 'u5', orgId: 'o1', email: 'n@x.io', locale: 'en', status: 'INVITED' },
    });
    prismaMock.emailToken.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.userCredential.findFirst.mockResolvedValue(null);
    const { svc } = makeService();
    await svc.acceptInvite('tok', 'first-password');
    expect(prismaMock.userCredential.create).toHaveBeenCalledOnce();
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: 'u5' }, data: { status: 'ACTIVE' } });
  });
});

describe('sendInvite', () => {
  it('mints an invite token and mails an accept link', async () => {
    const { svc, mail } = makeService();
    const sent = await svc.sendInvite({ id: 'u1', orgId: 'o1', email: 'n@x.io', locale: 'fa' }, 'Acme');
    expect(sent).toBe(true);
    expect(prismaMock.emailToken.create).toHaveBeenCalledOnce();
    expect(mail.sendInvite).toHaveBeenCalledWith(
      'n@x.io',
      'https://asha.example/accept-invite?token=minted-token',
      'Acme',
      'fa',
      expect.any(Number),
    );
  });

  it('does nothing while SMTP is disabled', async () => {
    const { svc, mail } = makeService(false);
    expect(await svc.sendInvite({ id: 'u1', orgId: 'o1', email: 'n@x.io', locale: 'en' }, 'Acme')).toBe(false);
    expect(prismaMock.emailToken.create).not.toHaveBeenCalled();
    expect(mail.sendInvite).not.toHaveBeenCalled();
  });
});
