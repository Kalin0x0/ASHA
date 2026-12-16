import 'reflect-metadata';
import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    userCredential: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
    setting: { findUnique: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));
vi.mock('@asha/crypto', () => ({
  hashPassword: (p: string) => Promise.resolve(`hashed(${p})`),
  verifyPassword: (p: string, hash: string) => Promise.resolve(hash === `hashed(${p})`),
}));

import { OBSERVATION_DISCLOSURE_VERSION } from '@asha/contracts';
import { BadRequestException } from '@nestjs/common';
import { AccountService } from './account.service';

const USER = { sub: 'u1', orgId: 'org1', email: 'me@example.com', isSystemAdmin: false } as const;

function makeService() {
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const security = { emit: vi.fn().mockResolvedValue(undefined) };
  const svc = new AccountService(audit as never, security as never);
  return { svc, audit, security };
}

beforeEach(() => {
  for (const model of Object.values(prismaMock)) for (const fn of Object.values(model)) (fn as ReturnType<typeof vi.fn>).mockReset();
  // Default: a local (non-federated) account, and no refresh tokens to revoke.
  prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'me@example.com', federatedFrom: null });
  prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 0 });
  // Default org: no observation notice mode set → `live`, nothing to acknowledge.
  prismaMock.setting.findUnique.mockResolvedValue(null);
});

/** A getProfile row: the joins getProfile selects, plus the ack version under test. */
function profileRow(ackVersion: number | null) {
  return {
    id: 'u1',
    email: 'me@example.com',
    username: 'me',
    displayName: 'Me',
    avatarUrl: null,
    status: 'ACTIVE',
    isSystemAdmin: false,
    locale: 'en',
    federatedFrom: null,
    lastLoginAt: null,
    createdAt: new Date().toISOString(),
    observationAckVersion: ackVersion,
    credentials: [{ id: 'c1' }],
    twoFactorMethods: [],
    twoFactorRecoveryCodes: [],
    groups: [],
  };
}

describe('AccountService.getProfile — observation disclosure', () => {
  it('is required under ack mode when the user has never accepted', async () => {
    const { svc } = makeService();
    prismaMock.user.findUnique.mockResolvedValue(profileRow(null));
    prismaMock.setting.findUnique.mockResolvedValue({ valueJson: 'ack' });

    const p = await svc.getProfile(USER as never);
    expect(p.observationDisclosure).toEqual({ required: true, version: OBSERVATION_DISCLOSURE_VERSION });
  });

  it('is not required once the current version has been accepted', async () => {
    const { svc } = makeService();
    prismaMock.user.findUnique.mockResolvedValue(profileRow(OBSERVATION_DISCLOSURE_VERSION));
    prismaMock.setting.findUnique.mockResolvedValue({ valueJson: 'ack' });

    const p = await svc.getProfile(USER as never);
    expect(p.observationDisclosure.required).toBe(false);
  });

  it('is never required in live mode, even for a user who never accepted', async () => {
    const { svc } = makeService();
    prismaMock.user.findUnique.mockResolvedValue(profileRow(null));
    prismaMock.setting.findUnique.mockResolvedValue(null); // absent = live

    const p = await svc.getProfile(USER as never);
    expect(p.observationDisclosure.required).toBe(false);
  });
});

describe('AccountService.acknowledgeObservation', () => {
  it('records the acceptance and emits a security event', async () => {
    const { svc, security } = makeService();
    prismaMock.user.update.mockResolvedValue({ id: 'u1' });

    const res = await svc.acknowledgeObservation(USER as never, OBSERVATION_DISCLOSURE_VERSION);

    expect(res).toEqual({ ok: true, version: OBSERVATION_DISCLOSURE_VERSION });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { observationAckAt: expect.any(Date), observationAckVersion: OBSERVATION_DISCLOSURE_VERSION },
    });
    expect(security.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'observation.disclosure_ack' }));
  });

  it('refuses a version other than the current one and writes nothing', async () => {
    const { svc, security } = makeService();
    await expect(svc.acknowledgeObservation(USER as never, OBSERVATION_DISCLOSURE_VERSION + 1)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(security.emit).not.toHaveBeenCalled();
  });
});

describe('AccountService.updateProfile', () => {
  it('rejects an e-mail already used by another user', async () => {
    const { svc } = makeService();
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'me@example.com', federatedFrom: null });
    prismaMock.user.findFirst.mockResolvedValue({ id: 'other' }); // clash

    await expect(svc.updateProfile(USER, { email: 'Taken@example.com' })).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('forbids e-mail change on a federated (SSO) account', async () => {
    const { svc } = makeService();
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'me@example.com', federatedFrom: 'okta' });

    await expect(svc.updateProfile(USER, { email: 'new@example.com' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('updates display name + e-mail and emits a security event on e-mail change', async () => {
    const { svc, security } = makeService();
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'me@example.com', federatedFrom: null });
    prismaMock.user.findFirst.mockResolvedValue(null); // no clash
    prismaMock.user.update.mockResolvedValue({ id: 'u1' });

    await svc.updateProfile(USER, { displayName: 'New Name', email: 'New@example.com' });
    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ displayName: 'New Name', email: 'new@example.com' }) }),
    );
    expect(security.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'account.email_changed' }));
  });
});

describe('AccountService.changePassword', () => {
  it('rejects a wrong current password', async () => {
    const { svc } = makeService();
    prismaMock.userCredential.findFirst.mockResolvedValue({ id: 'c1', secret: 'hashed(right)' });

    await expect(svc.changePassword(USER, { currentPassword: 'wrong', newPassword: 'longenough' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prismaMock.userCredential.update).not.toHaveBeenCalled();
  });

  it('hashes and stores the new password when the current one matches', async () => {
    const { svc, security } = makeService();
    prismaMock.userCredential.findFirst.mockResolvedValue({ id: 'c1', secret: 'hashed(right)' });

    await svc.changePassword(USER, { currentPassword: 'right', newPassword: 'brandnewpass' });
    expect(prismaMock.userCredential.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { secret: 'hashed(brandnewpass)' } });
    expect(security.emit).toHaveBeenCalledWith(expect.objectContaining({ action: 'account.password_changed' }));
  });

  it('lets an SSO account set an initial password without a current one', async () => {
    const { svc } = makeService();
    prismaMock.userCredential.findFirst.mockResolvedValue(null);

    await svc.changePassword(USER, { newPassword: 'firstpassword' });
    expect(prismaMock.userCredential.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'u1', kind: 'PASSWORD', secret: 'hashed(firstpassword)' }) }),
    );
  });
});

describe('AccountService.changePassword — post-compromise remediation', () => {
  it('revokes every live refresh token, so a stolen one cannot outlive the change', async () => {
    // Without this, changing your password after a phish achieves nothing: the
    // attacker's refresh token keeps minting access tokens for its full 30-day
    // lifetime.
    const { svc } = makeService();
    prismaMock.userCredential.findFirst.mockResolvedValue({ id: 'c1', secret: 'hashed(right)' });
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 3 });

    await svc.changePassword(USER, { currentPassword: 'right', newPassword: 'brandnewpass' });

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('reports how many sessions it killed in the security event', async () => {
    const { svc, security } = makeService();
    prismaMock.userCredential.findFirst.mockResolvedValue({ id: 'c1', secret: 'hashed(right)' });
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 2 });

    await svc.changePassword(USER, { currentPassword: 'right', newPassword: 'brandnewpass' });

    expect(security.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'account.password_changed',
        metadata: expect.objectContaining({ revokedRefreshTokens: 2 }),
      }),
    );
  });

  it('refuses a federated account — an IdP-independent password survives offboarding', async () => {
    // login() only checks status === ACTIVE, so a local password on an
    // SSO-provisioned account is a way back in after HR deprovisions the user.
    const { svc } = makeService();
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', federatedFrom: 'okta-config-id' });

    await expect(svc.changePassword(USER, { newPassword: 'sneakybackdoor' })).rejects.toBeInstanceOf(ForbiddenException);

    expect(prismaMock.userCredential.create).not.toHaveBeenCalled();
    expect(prismaMock.userCredential.update).not.toHaveBeenCalled();
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('does not revoke anything when the current password was wrong', async () => {
    const { svc } = makeService();
    prismaMock.userCredential.findFirst.mockResolvedValue({ id: 'c1', secret: 'hashed(right)' });

    await expect(svc.changePassword(USER, { currentPassword: 'wrong', newPassword: 'longenough' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prismaMock.refreshToken.updateMany).not.toHaveBeenCalled();
  });
});
