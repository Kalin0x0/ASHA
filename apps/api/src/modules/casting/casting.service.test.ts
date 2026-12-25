import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    castingConfig: {
      findMany: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      findFirst: vi.fn(),
    },
    userGroup: { findFirst: vi.fn() },
    session: { count: vi.fn() },
    workspace: { findFirst: vi.fn() },
  },
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));

import { CastingService } from './casting.service';

const audit = { record: vi.fn().mockResolvedValue(undefined) };

describe('CastingService', () => {
  let svc: CastingService;

  beforeEach(() => {
    vi.clearAllMocks();
    svc = new CastingService(audit as never);
  });

  it('refuses casting a workspace from another org', async () => {
    prismaMock.workspace.findFirst.mockResolvedValue(null);
    await expect(
      svc.create('org1', 'u1', {
        workspaceId: 'foreign',
        allowAnonymous: false,
        requireAuth: true,
        enabled: true,
      }),
    ).rejects.toThrow('Workspace not found');
  });

  it('generates a public key when creating a cast', async () => {
    prismaMock.workspace.findFirst.mockResolvedValue({ id: 'w1' });
    prismaMock.castingConfig.create.mockResolvedValue({ id: 'c1', key: 'generated' });
    await svc.create('org1', 'u1', { workspaceId: 'w1', allowAnonymous: true, requireAuth: false, enabled: true });
    const arg = prismaMock.castingConfig.create.mock.calls[0][0];
    expect(arg.data.orgId).toBe('org1');
    expect(typeof arg.data.key).toBe('string');
    expect(arg.data.key.length).toBeGreaterThan(8);
  });

  it('throws 404 deleting a cast in another org', async () => {
    prismaMock.castingConfig.deleteMany.mockResolvedValue({ count: 0 });
    await expect(svc.remove('org1', 'u1', 'foreign')).rejects.toThrow('not found');
  });
});

const findFirst = prismaMock.castingConfig.findFirst;
const member = prismaMock.userGroup.findFirst;
const count = prismaMock.session.count;
const svc = new CastingService({} as never);
const row = {
  enabled: true,
  workspace: { id: 'ws', friendlyName: 'Desktop', type: 'CONTAINER' },
  maxConcurrent: 2,
  groupId: 'g',
};
describe('cast links', () => {
  it('exposes only the name in a public preview', async () => {
    findFirst.mockResolvedValueOnce(row);
    expect(await svc.preview('key')).toEqual({ name: 'Desktop' });
    expect(findFirst.mock.calls[0]?.[0].where).toMatchObject({
      key: 'key',
      allowAnonymous: true,
      requireAuth: false,
      groupId: null,
    });
  });
  it('explains disabled public links without returning workspace information', async () => {
    findFirst.mockResolvedValueOnce({ ...row, enabled: false, groupId: null });
    await expect(svc.preview('key')).rejects.toMatchObject({ status: 410 });
  });
  it('reveals disabled status only to a member of the assigned group', async () => {
    findFirst.mockResolvedValueOnce({ ...row, enabled: false });
    member.mockResolvedValueOnce(null);
    await expect(svc.target('o', 'u', 'key')).rejects.toMatchObject({ status: 404 });
    findFirst.mockResolvedValueOnce({ ...row, enabled: false });
    member.mockResolvedValueOnce({ id: 'm' });
    await expect(svc.target('o', 'u', 'key')).rejects.toMatchObject({ status: 410 });
  });
  it('refuses a link outside the assigned group', async () => {
    findFirst.mockResolvedValueOnce(row);
    member.mockResolvedValueOnce(null);
    await expect(svc.target('o', 'u', 'key')).rejects.toThrow('unavailable');
    expect(member).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: 'o', userId: 'u', groupId: 'g' } }),
    );
  });
  it('reports the workspace capacity in this organization', async () => {
    findFirst.mockResolvedValueOnce(row);
    member.mockResolvedValueOnce({ id: 'm' });
    count.mockResolvedValueOnce(2);
    expect(await svc.target('o', 'u', 'key')).toMatchObject({ available: false, workspaceId: 'ws' });
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ orgId: 'o', workspaceId: 'ws' }) }),
    );
  });
});
