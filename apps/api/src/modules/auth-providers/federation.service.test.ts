import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    userCredential: { deleteMany: vi.fn() },
    ssoMapping: { findMany: vi.fn() },
    group: { findFirst: vi.fn() },
    userGroup: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));

import { FederationService } from './federation.service';

describe('FederationService.provision', () => {
  let svc: FederationService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new FederationService();
    prismaMock.ssoMapping.findMany.mockResolvedValue([]);
    prismaMock.userGroup.findMany.mockResolvedValue([]);
    prismaMock.userCredential.deleteMany.mockResolvedValue({ count: 0 });
  });

  it('retires a local password when an unbound account is adopted by an IdP', async () => {
    // Account pre-hijacking: whoever set that password did so before the address
    // was proven to belong to this identity. Leaving it live would let them keep
    // signing in as the now-SSO-managed user, with the IdP-mapped groups.
    const local = { id: 'u9', orgId: 'org1', email: 'jane@corp.com', status: 'ACTIVE', federatedFrom: null };
    prismaMock.user.findFirst.mockResolvedValue(local);
    prismaMock.user.update.mockResolvedValue({ ...local, federatedFrom: 'ac1' });
    prismaMock.userCredential.deleteMany.mockResolvedValue({ count: 1 });

    await svc.provision('org1', 'ac1', { email: 'jane@corp.com' });

    expect(prismaMock.userCredential.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u9', kind: 'PASSWORD' },
    });
  });

  it('leaves credentials alone when the account is already bound to that IdP', async () => {
    prismaMock.user.findFirst.mockResolvedValue({
      id: 'u8',
      orgId: 'org1',
      email: 'b@x.io',
      status: 'ACTIVE',
      federatedFrom: 'ac1',
    });
    await svc.provision('org1', 'ac1', { email: 'b@x.io' });
    expect(prismaMock.userCredential.deleteMany).not.toHaveBeenCalled();
  });

  it('JIT-creates a new user on first SSO login', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'u1', orgId: 'org1', email: 'a@x.io', status: 'ACTIVE' });
    const user = await svc.provision('org1', 'ac1', { email: 'A@X.io', displayName: 'A' });
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: 'a@x.io', orgId: 'org1' }) }),
    );
    expect(user.id).toBe('u1');
  });

  it('reuses an existing user already bound to the same provider', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u2', orgId: 'org1', email: 'b@x.io', status: 'ACTIVE', federatedFrom: 'ac1' });
    const user = await svc.provision('org1', 'ac1', { email: 'b@x.io' });
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(user.id).toBe('u2');
  });

  it('refuses a disabled account', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u3', orgId: 'org1', email: 'c@x.io', status: 'DISABLED' });
    await expect(svc.provision('org1', 'ac1', { email: 'c@x.io' })).rejects.toThrow(/not active/);
  });

  it('binds federatedFrom on JIT create', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'u1', orgId: 'org1', email: 'a@x.io', status: 'ACTIVE', federatedFrom: 'ac1' });
    await svc.provision('org1', 'ac1', { email: 'a@x.io' });
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ federatedFrom: 'ac1' }) }),
    );
  });

  it('refuses a login when the account belongs to a different IdP (no shadowing)', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u4', orgId: 'org1', email: 'd@x.io', status: 'ACTIVE', federatedFrom: 'ac-other' });
    await expect(svc.provision('org1', 'ac1', { email: 'd@x.io' })).rejects.toThrow(/different identity provider/);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('falls back to the address when the short name belongs to someone else', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'local-jane' });
    prismaMock.user.create.mockResolvedValue({ id: 'u1', orgId: 'org1', email: 'jane@corp.test', status: 'ACTIVE' });
    await svc.provision('org1', 'ac1', { email: 'jane@corp.test', username: 'jane' });
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ username: 'jane@corp.test' }) }),
    );
  });

  it('keeps the short name when it is free', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({ id: 'u1', orgId: 'org1', email: 'jane@corp.test', status: 'ACTIVE' });
    await svc.provision('org1', 'ac1', { email: 'jane@corp.test', username: 'jane' });
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ username: 'jane' }) }),
    );
  });

  it('never adopts a system administrator account', async () => {
    prismaMock.user.findFirst.mockResolvedValue({
      id: 'admin',
      orgId: 'org1',
      email: 'root@x.io',
      status: 'ACTIVE',
      federatedFrom: null,
      isSystemAdmin: true,
    });
    await expect(svc.provision('org1', 'ac1', { email: 'root@x.io' })).rejects.toThrow(/system administrator/);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.userCredential.deleteMany).not.toHaveBeenCalled();
  });

  it('claims an unbound (legacy/local) account on first SSO login', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u5', orgId: 'org1', email: 'e@x.io', status: 'ACTIVE', federatedFrom: null });
    prismaMock.user.update.mockResolvedValue({ id: 'u5', orgId: 'org1', email: 'e@x.io', status: 'ACTIVE', federatedFrom: 'ac1' });
    const user = await svc.provision('org1', 'ac1', { email: 'e@x.io' });
    expect(prismaMock.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u5' }, data: { federatedFrom: 'ac1' } }),
    );
    expect(user.federatedFrom).toBe('ac1');
  });
});

describe('FederationService.provision for a directory entry', () => {
  const svc = new FederationService();
  const jane = { email: 'jane@corp.test', username: 'jane', externalId: 'ldap:g1', entitled: true };
  const row = { id: 'u1', orgId: 'org1', email: 'jane@corp.test', status: 'ACTIVE', federatedFrom: 'ac1', externalId: 'ldap:g1' };

  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.ssoMapping.findMany.mockResolvedValue([]);
    prismaMock.userCredential.deleteMany.mockResolvedValue({ count: 0 });
  });

  it('opens the linked account even though name and address differ', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce({ ...row, id: 'old', email: 'j.doe@old.test', isSystemAdmin: true });
    const user = await svc.provision('org1', 'ac1', jane);
    expect(user.id).toBe('old');
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: { orgId: 'org1', federatedFrom: 'ac1', externalId: 'ldap:g1' },
    });
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.userCredential.deleteMany).not.toHaveBeenCalled();
  });

  it('starts a new account in the default group', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.group.findFirst.mockResolvedValue({ id: 'everyone' });
    prismaMock.user.create.mockResolvedValue(row);
    await svc.provision('org1', 'ac1', jane);
    expect(prismaMock.group.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { orgId: 'org1', isDefault: true } }));
    expect(prismaMock.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        username: 'jane',
        externalId: 'ldap:g1',
        federatedFrom: 'ac1',
        groups: { create: [{ orgId: 'org1', groupId: 'everyone' }] },
      }),
    });
  });

  it('gives no group to somebody the provider merely knows', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue(row);
    await svc.provision('org1', 'ac1', { email: 'jane@corp.test' });
    expect(prismaMock.group.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.user.create.mock.calls[0]![0].data).not.toHaveProperty('groups');
  });

  it('refuses another entry that carries the linked person’s address', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...row, externalId: 'ldap:somebody', isSystemAdmin: true });
    await expect(svc.provision('org1', 'ac1', jane)).rejects.toThrow(/different directory entry/);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('remembers the id of an account made before ids were kept', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...row, externalId: null });
    prismaMock.user.update.mockResolvedValue(row);
    await svc.provision('org1', 'ac1', jane);
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { externalId: 'ldap:g1' } });
    expect(prismaMock.userCredential.deleteMany).not.toHaveBeenCalled();
  });

  it('leaves the id SCIM gave an account', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...row, externalId: 'okta-1' });
    await expect(svc.provision('org1', 'ac1', jane)).resolves.toMatchObject({ externalId: 'okta-1' });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});

describe('FederationService.syncGroups', () => {
  let svc: FederationService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new FederationService();
    prismaMock.userGroup.create.mockResolvedValue({});
    prismaMock.userGroup.deleteMany.mockResolvedValue({ count: 1 });
  });

  it('adds a mapped group when the assertion attribute matches', async () => {
    prismaMock.ssoMapping.findMany.mockResolvedValue([
      { groupId: 'g-admin', attribute: 'memberOf', value: 'cn=admins' },
    ]);
    prismaMock.userGroup.findMany.mockResolvedValue([]);
    await svc.syncGroups('org1', 'ac1', 'u1', { memberOf: ['cn=admins', 'cn=staff'] });
    expect(prismaMock.userGroup.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ groupId: 'g-admin', userId: 'u1' }) }),
    );
  });

  it('removes a managed membership the assertion no longer grants', async () => {
    prismaMock.ssoMapping.findMany.mockResolvedValue([
      { groupId: 'g-admin', attribute: 'memberOf', value: 'cn=admins' },
    ]);
    prismaMock.userGroup.findMany.mockResolvedValue([{ groupId: 'g-admin' }]);
    await svc.syncGroups('org1', 'ac1', 'u1', { memberOf: ['cn=other'] });
    expect(prismaMock.userGroup.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1', groupId: 'g-admin' } }),
    );
  });

  it('is a no-op when no mappings exist', async () => {
    prismaMock.ssoMapping.findMany.mockResolvedValue([]);
    await svc.syncGroups('org1', 'ac1', 'u1', { memberOf: ['x'] });
    expect(prismaMock.userGroup.findMany).not.toHaveBeenCalled();
  });
});
