import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the data layer + crypto so the service under test pulls no real Prisma
// client or hashing. hashToken is made deterministic (identity) so test tokens
// map predictably to stored hashes.
const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    refreshToken: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    user: { findUnique: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));
vi.mock('@asha/crypto', () => ({
  hashToken: (t: string) => `hash:${t}`,
  randomToken: () => 'fam-new',
}));

import { AuthService } from './auth.service';

const audit = { record: vi.fn().mockResolvedValue(undefined) };
const env = {
  JWT_ACCESS_SECRET: 'a',
  JWT_REFRESH_SECRET: 'r',
  JWT_ACCESS_TTL: 900,
  JWT_REFRESH_TTL: 604_800,
} as never;

const ACTIVE_USER = { id: 'u1', orgId: 'org1', email: 'u@x.io', isSystemAdmin: false, status: 'ACTIVE' };

function makeService(jwtVerify: () => Promise<{ sub: string }>) {
  const jwt = {
    verifyAsync: vi.fn(jwtVerify),
    signAsync: vi.fn().mockResolvedValue('signed-token'),
  };
  const svc = new AuthService(jwt as never, {} as never, audit as never, env);
  return { svc, jwt };
}

describe('AuthService.refresh — rotation & replay detection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.refreshToken.findMany.mockResolvedValue([]);
  });

  it('rotates a valid token and carries the family forward', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.findUnique.mockResolvedValue(ACTIVE_USER);
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.refreshToken.create.mockResolvedValue({});

    const result = await svc.refresh('good-token');

    // The revoke carries its own precondition, so the database decides the winner
    // instead of a read taken moments earlier.
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'rt1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    // new token persisted with the SAME family
    expect(prismaMock.refreshToken.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ family: 'fam-1' }) }),
    );
    expect(result).toMatchObject({ accessToken: 'signed-token', tokenType: 'Bearer' });
  });

  it('serves the loser of a two-tab race instead of calling it theft', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: null, // still null when we read it
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.findUnique.mockResolvedValue(ACTIVE_USER);
    // The other tab revoked it between our read and our write.
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    // …and left its own successor behind, seconds old.
    prismaMock.refreshToken.findFirst.mockResolvedValue({
      id: 'rt2',
      family: 'fam-1',
      revokedAt: null,
      createdAt: new Date(Date.now() - 1_000),
    });
    prismaMock.refreshToken.create.mockResolvedValue({});

    const result = await svc.refresh('good-token');

    expect(result).toMatchObject({ accessToken: 'signed-token', tokenType: 'Bearer' });
    // The family survives: no sweeping revoke was issued.
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { family: 'fam-1', revokedAt: null } }),
    );
    // Logged, but not as a theft — the replay alert has to keep its meaning.
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.refresh_race_graced' }),
    );
    expect(audit.record).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.refresh_replay_detected' }),
    );
  });

  it('still burns the family when the lost race left no live successor', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.findUnique.mockResolvedValue(ACTIVE_USER);
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    // A logout or a password change revoked everything — nothing live remains.
    prismaMock.refreshToken.findFirst.mockResolvedValue(null);

    await expect(svc.refresh('good-token')).rejects.toThrow(UnauthorizedException);

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { family: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.refresh_replay_detected' }),
    );
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('burns the family when the surviving successor is too old to be a race', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.findUnique.mockResolvedValue(ACTIVE_USER);
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    // Minted a minute ago: the legitimate client has long since moved on, so a
    // token turning up now is one it should no longer be holding.
    prismaMock.refreshToken.findFirst.mockResolvedValue({
      id: 'rt2',
      family: 'fam-1',
      revokedAt: null,
      createdAt: new Date(Date.now() - 60_000),
    });

    await expect(svc.refresh('good-token')).rejects.toThrow(UnauthorizedException);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.refresh_replay_detected' }),
    );
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('detects replay of a revoked token and burns the whole family', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: new Date(), // already rotated → replay
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.findUnique.mockResolvedValue(ACTIVE_USER);
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });

    await expect(svc.refresh('replayed-token')).rejects.toThrow(UnauthorizedException);

    // entire family revoked in one sweep
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { family: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    // breach recorded for forensics
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.refresh_replay_detected' }),
    );
    // no new tokens minted
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  /** A token rotated `agoMs` ago, and what became of the tokens minted since. */
  function rotated(agoMs: number, since: { revokedAt: Date | null }[]) {
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: new Date(Date.now() - agoMs),
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.refreshToken.findMany.mockResolvedValue(since);
    prismaMock.user.findUnique.mockResolvedValue(ACTIVE_USER);
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.refreshToken.create.mockResolvedValue({});
  }

  it('answers a rotation again when its first answer got lost', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    // A reload or a dropped line: rotated a minute ago, the successor never used.
    rotated(60_000, [{ revokedAt: null }]);

    await expect(svc.refresh('good-token')).resolves.toMatchObject({ accessToken: 'signed-token' });

    expect(prismaMock.refreshToken.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ family: 'fam-1' }) }),
    );
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.refresh_retry_graced' }));
  });

  it.each([
    ['the successor has been used, so the client had it', 60_000, [{ revokedAt: new Date() }, { revokedAt: null }]],
    ['the rotation is too long ago', 121_000, [{ revokedAt: null }]],
    ['the sign-in was ended, not rotated', 1_000, []],
    ['the sign-in was ended after the rotation', 1_000, [{ revokedAt: new Date() }]],
  ])('still burns the family when %s', async (_why, agoMs, since) => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    rotated(agoMs, since);

    await expect(svc.refresh('spent-token')).rejects.toThrow(UnauthorizedException);

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { family: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.refresh_replay_detected' }));
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('does not answer again for an account that has been disabled since', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    rotated(1_000, [{ revokedAt: null }]);
    prismaMock.user.findUnique.mockResolvedValue({ ...ACTIVE_USER, status: 'DISABLED' });

    await expect(svc.refresh('good-token')).rejects.toThrow('User unavailable');
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('names the sign-in in the access token', async () => {
    const { svc, jwt } = makeService(async () => ({ sub: 'u1' }));
    rotated(1_000, [{ revokedAt: null }]);
    await svc.refresh('good-token');
    expect(jwt.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'u1', sid: 'fam-1' }),
      expect.objectContaining({ secret: 'a' }),
    );
  });

  it('rejects a token that was never issued', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue(null);
    await expect(svc.refresh('forged-token')).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('rejects an expired token without touching the family', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() - 1_000), // expired
    });
    await expect(svc.refresh('stale-token')).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.refreshToken.update).not.toHaveBeenCalled();
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });

  it('rejects a token with an invalid signature', async () => {
    const { svc } = makeService(async () => {
      throw new Error('bad signature');
    });
    await expect(svc.refresh('tampered')).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.refreshToken.findUnique).not.toHaveBeenCalled();
  });

  it('refuses to rotate for a suspended user', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      userId: 'u1',
      family: 'fam-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prismaMock.user.findUnique.mockResolvedValue({ ...ACTIVE_USER, status: 'SUSPENDED' });
    await expect(svc.refresh('good-token')).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.refreshToken.create).not.toHaveBeenCalled();
  });
});

describe('AuthService.logout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ends the whole sign-in, including a token renewed on the way out', async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findFirst.mockResolvedValue({ family: 'fam-1' });

    await svc.logout('u1', 'spent-token');

    expect(prismaMock.refreshToken.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1', tokenHash: 'hash:spent-token' } }),
    );
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', family: 'fam-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("leaves everything alone for a token that is not the caller's", async () => {
    const { svc } = makeService(async () => ({ sub: 'u1' }));
    prismaMock.refreshToken.findFirst.mockResolvedValue(null);
    await svc.logout('u1', 'someone-elses');
    await svc.logout('u1');
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });
});
