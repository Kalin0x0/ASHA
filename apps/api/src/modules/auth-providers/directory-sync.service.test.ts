import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    authConfig: { findFirst: vi.fn(), findMany: vi.fn() },
    user: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), delete: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock, runUnscoped: (fn: () => unknown) => fn() }));

import { DirectorySyncService } from './directory-sync.service';

const GROUP = 'CN=Asha Users,CN=Users,DC=corp,DC=test';
const provider = { id: 'p1', orgId: 'o', name: 'AD', enabled: true, config: { groupDN: GROUP } };
const admin = { sub: 'boss', orgId: 'o', email: 'boss@x.io', isSystemAdmin: true };
const operator = { ...admin, sub: 'op', isSystemAdmin: false };

const person = (name: string, extra: Record<string, unknown> = {}) => ({
  dn: `CN=${name},CN=Users,DC=corp,DC=test`,
  disabled: false,
  profile: {
    username: name,
    email: `${name}@corp.test`,
    displayName: name.toUpperCase(),
    externalId: `ldap:${name}-guid`,
    entitled: true,
  },
  ...extra,
});

const account = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  email: `${id}@old.test`,
  username: id,
  displayName: id,
  isSystemAdmin: false,
  federatedFrom: null,
  externalId: null,
  lastLoginAt: new Date(),
  credentials: [{ kind: 'PASSWORD' }],
  _count: { sessions: 0, assignedWorkspaces: 0, apiKeys: 0 },
  ...extra,
});

const ldap = { people: vi.fn() };
const federation = { provision: vi.fn() };
const audit = { record: vi.fn() };
const svc = () => new DirectorySyncService(ldap as never, federation as never, audit as never);

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.authConfig.findFirst.mockResolvedValue(provider);
  prismaMock.authConfig.findMany.mockResolvedValue([provider]);
  prismaMock.user.findMany.mockResolvedValue([]);
  prismaMock.user.findFirst.mockResolvedValue(null);
  federation.provision.mockImplementation(async (_o: string, _p: string, profile: { username: string }) => ({
    id: `new-${profile.username}`,
    username: profile.username,
  }));
});

describe('directory sync', () => {
  it('makes an account for a new member of the group', async () => {
    ldap.people.mockResolvedValue([person('jane')]);
    await expect(svc().sync('o', 'p1')).resolves.toMatchObject({ found: 1, created: 1, skipped: 0, errors: [] });
    expect(federation.provision).toHaveBeenCalledWith('o', 'p1', person('jane').profile);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'authprovider.account.create', targetId: 'new-jane' }),
    );
  });

  it('finds the linked account by its directory id, whatever it is called here', async () => {
    ldap.people.mockResolvedValue([person('jane')]);
    prismaMock.user.findMany.mockResolvedValue([account('j.doe', { federatedFrom: 'p1', externalId: 'ldap:jane-guid' })]);
    await expect(svc().sync('o', 'p1')).resolves.toMatchObject({ created: 0, updated: 0, skipped: 1, existing: [] });
    expect(federation.provision).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it.each([
    ['the same user name', { username: 'jane' }],
    ['the same address', { email: 'jane@corp.test' }],
  ])('leaves an account that was here before alone: %s', async (_label, same) => {
    ldap.people.mockResolvedValue([person('jane')]);
    prismaMock.user.findMany.mockResolvedValue([account('old', same)]);
    const res = await svc().sync('o', 'p1');
    expect(res).toMatchObject({ created: 0, updated: 0, skipped: 1 });
    expect(res.existing).toHaveLength(1);
    expect(federation.provision).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('makes no account for somebody switched off in the directory', async () => {
    ldap.people.mockResolvedValue([person('jane', { disabled: true })]);
    await expect(svc().sync('o', 'p1')).resolves.toMatchObject({ created: 0, skipped: 1 });
  });

  it('adds the directory id to an account an earlier sign-in made', async () => {
    ldap.people.mockResolvedValue([person('jane')]);
    prismaMock.user.findMany.mockResolvedValue([account('jane', { email: 'jane@corp.test', federatedFrom: 'p1' })]);
    await expect(svc().sync('o', 'p1')).resolves.toMatchObject({ updated: 1 });
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: 'jane' }, data: { externalId: 'ldap:jane-guid' } });
  });

  it('writes nothing on a dry run', async () => {
    ldap.people.mockResolvedValue([person('jane')]);
    await expect(svc().sync('o', 'p1', { dryRun: true })).resolves.toMatchObject({ dryRun: true, created: 1 });
    expect(federation.provision).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('carries on after one person fails', async () => {
    ldap.people.mockResolvedValue([person('jane'), person('joe')]);
    federation.provision.mockRejectedValueOnce(new Error('boom'));
    const res = await svc().sync('o', 'p1');
    expect(res).toMatchObject({ created: 1 });
    expect(res.errors).toEqual([{ entry: person('jane').dn, error: 'boom' }]);
  });
});

describe('the minute timer', () => {
  it('runs for enabled directories that name a group and for no others', async () => {
    prismaMock.authConfig.findMany.mockResolvedValue([provider, { ...provider, id: 'p2', config: { groupDN: ' ' } }]);
    ldap.people.mockResolvedValue([person('jane')]);
    await expect(svc().tick()).resolves.toBe(1);
    expect(prismaMock.authConfig.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { type: 'LDAP', enabled: true } }),
    );
    expect(ldap.people).toHaveBeenCalledTimes(1);
    expect(ldap.people.mock.calls[0]!.slice(0, 2)).toEqual(['o', 'p1']);
  });

  it('goes on to the next directory when one is down', async () => {
    prismaMock.authConfig.findMany.mockResolvedValue([provider, { ...provider, id: 'p2' }]);
    ldap.people.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValueOnce([person('jane')]);
    await expect(svc().tick()).resolves.toBe(1);
  });

  it('does not start a second run while one hangs', async () => {
    let release = (_: unknown[]) => {};
    ldap.people.mockReturnValue(new Promise((r) => (release = r)));
    const s = svc();
    const first = s.tick();
    await expect(s.tick()).resolves.toBe(0);
    release([]);
    await first;
    expect(ldap.people).toHaveBeenCalledTimes(1);
  });
});

describe('members', () => {
  it('asks for a group before it lists a whole directory', async () => {
    prismaMock.authConfig.findFirst.mockResolvedValue({ ...provider, config: {} });
    await expect(svc().members('o', 'p1')).resolves.toMatchObject({ group: null, members: [] });
    expect(ldap.people).not.toHaveBeenCalled();
  });

  it('says who has which account', async () => {
    ldap.people.mockResolvedValue([person('zoe'), person('jane'), person('joe'), person('max', { disabled: true })]);
    prismaMock.user.findMany
      .mockResolvedValueOnce([
        account('j.doe', { federatedFrom: 'p1', externalId: 'ldap:jane-guid' }),
        account('joe'),
      ])
      .mockResolvedValueOnce([{ id: 'joe', username: 'joe' }]);
    const res = await svc().members('o', 'p1');
    expect(res.members.map((m) => [m.username, m.state, m.account?.username])).toEqual([
      ['jane', 'linked', 'j.doe'],
      ['joe', 'existing', 'joe'],
      ['max', 'disabled', undefined],
      ['zoe', 'new', undefined],
    ]);
    expect(res.accounts).toHaveLength(1);
  });
});

describe('linking an existing account', () => {
  const link = (actor: typeof admin, userId = 'old') => svc().link(actor, 'p1', { userId, memberId: 'ldap:jane-guid' });

  beforeEach(() => {
    ldap.people.mockResolvedValue([person('jane'), person('joe')]);
  });

  it('ties the account to the person and touches nothing else on it', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(account('old'));
    await link(operator);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'old' },
      data: { federatedFrom: 'p1', externalId: 'ldap:jane-guid' },
    });
    expect(prismaMock.user.delete).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'authprovider.account.link', targetId: 'old' }));
  });

  it('replaces the empty account the sync made in the meantime', async () => {
    prismaMock.user.findFirst
      .mockResolvedValueOnce(account('old'))
      .mockResolvedValueOnce(account('jane', { federatedFrom: 'p1', lastLoginAt: null, credentials: [] }));
    await link(operator);
    expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: 'jane' } });
  });

  it.each([
    ['was signed in to', { lastLoginAt: new Date() }],
    ['has desktops assigned', { _count: { sessions: 0, assignedWorkspaces: 1, apiKeys: 0 } }],
    ['is a system admin', { isSystemAdmin: true }],
  ])('never deletes an account that %s', async (_label, extra) => {
    prismaMock.user.findFirst
      .mockResolvedValueOnce(account('old'))
      .mockResolvedValueOnce(account('jane', { federatedFrom: 'p1', lastLoginAt: null, credentials: [], ...extra }));
    await expect(link(admin)).rejects.toThrow(/already uses/);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('keeps system admin accounts to system admins', async () => {
    prismaMock.user.findFirst.mockResolvedValue(account('root', { isSystemAdmin: true }));
    await expect(link(operator, 'root')).rejects.toThrow(/system admin/);
    await expect(svc().unlink(operator, 'p1', 'root')).rejects.toThrow(/system admin/);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('refuses a person outside the group, a SCIM account and one that is somebody else’s', async () => {
    await expect(svc().link(admin, 'p1', { userId: 'old', memberId: 'ldap:nobody' })).rejects.toThrow(/not in the directory group/);
    prismaMock.user.findFirst.mockResolvedValueOnce(account('old', { externalId: 'okta-1' }));
    await expect(link(admin)).rejects.toThrow(/SCIM/);
    prismaMock.user.findFirst.mockResolvedValueOnce(account('old', { federatedFrom: 'p1', externalId: 'ldap:joe-guid' }));
    await expect(link(admin)).rejects.toThrow(/somebody else/);
    prismaMock.user.findFirst.mockResolvedValueOnce(account('old', { federatedFrom: 'p9' }));
    await expect(link(admin)).rejects.toThrow(/another identity provider/);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('takes over an account whose directory provider was deleted', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(account('old', { federatedFrom: 'gone', externalId: 'ldap:jane-guid' }));
    prismaMock.authConfig.findFirst.mockResolvedValueOnce(provider).mockResolvedValueOnce(null);
    await expect(link(admin)).resolves.toEqual({ ok: true });
  });

  it('unlinks an account that has its own password, and no other', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(account('old', { federatedFrom: 'p1' }));
    await svc().unlink(admin, 'p1', 'old');
    expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: 'old' }, data: { federatedFrom: null, externalId: null } });
    prismaMock.user.findFirst.mockResolvedValueOnce(account('jane', { federatedFrom: 'p1', credentials: [] }));
    await expect(svc().unlink(admin, 'p1', 'jane')).rejects.toThrow(/no password of its own/);
  });
});
