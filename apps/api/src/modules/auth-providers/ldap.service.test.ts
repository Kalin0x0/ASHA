import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock, directory, clients } = vi.hoisted(() => ({
  prismaMock: { authConfig: { findFirst: vi.fn(), findMany: vi.fn() } },
  // Per-URL behaviour of the fake directory.
  directory: new Map<string, { bind: (dn: string, pw: string) => void; entries: Record<string, unknown>[] }>(),
  clients: [] as Array<{ url: string; tlsOptions?: Record<string, unknown> }>,
}));

vi.mock('@asha/db', () => ({ prisma: prismaMock }));
vi.mock('ldapts', () => ({
  Client: class {
    constructor(private readonly opts: { url: string; tlsOptions?: Record<string, unknown> }) {
      clients.push(opts);
    }
    async bind(dn: string, pw: string) {
      directory.get(this.opts.url)!.bind(dn, pw);
    }
    async search() {
      return { searchEntries: directory.get(this.opts.url)!.entries };
    }
    async unbind() {}
  },
}));

import { UnauthorizedException } from '@nestjs/common';
import { directoryName, LdapService, pemCertificates } from './ldap.service';

const CERT_BODY = 'MIIBszCCAVmgAwIBAgIUQk'.repeat(8);
const PEM = `-----BEGIN CERTIFICATE-----\n${CERT_BODY.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;

const provider = (id: string, url: string, extra: Record<string, unknown> = {}) => ({
  id,
  orgId: 'o',
  type: 'LDAP',
  enabled: true,
  secretRef: null,
  config: { url, baseDN: 'DC=corp,DC=test', bindDN: 'CN=svc', bindPassword: 'svc-pw', ...extra },
});

const jane = {
  dn: 'CN=Jane,CN=Users,DC=corp,DC=test',
  sAMAccountName: 'Jane',
  userPrincipalName: 'jane@corp.test',
  displayName: 'Jane Doe',
  memberOf: ['CN=Asha Users,CN=Users,DC=corp,DC=test'],
};

const acceptsJane = (dn: string, pw: string) => {
  if (dn === 'CN=svc' && pw === 'svc-pw') return;
  if (dn === jane.dn && pw === 'right') return;
  throw new Error('80090308: LdapErr: AcceptSecurityContext error, data 52e');
};

describe('directory names and certificates', () => {
  it('drops a domain typed in front of the name', () => {
    expect(directoryName('CORP\\jane')).toBe('jane');
    expect(directoryName('jane@corp.test')).toBe('jane@corp.test');
    expect(directoryName('CORP\\')).toBe('');
  });

  it('rewraps a certificate that lost its line breaks', () => {
    const flat = PEM.replace(/\n/g, ' ');
    expect(pemCertificates(flat)).toEqual([PEM]);
  });

  it('keeps every certificate of a chain and reads nothing else', () => {
    expect(pemCertificates(PEM + PEM)).toHaveLength(2);
    expect(pemCertificates('not a certificate')).toBeUndefined();
    expect(pemCertificates('-----BEGIN CERTIFICATE-----\n<script>\n-----END CERTIFICATE-----')).toBeUndefined();
    expect(pemCertificates(undefined)).toBeUndefined();
  });
});

describe('LdapService', () => {
  const svc = new LdapService({ SECRET_SEAL_KEY: 'k' } as never);

  beforeEach(() => {
    vi.clearAllMocks();
    directory.clear();
    clients.length = 0;
  });

  it('signs in with the name the directory keeps and falls back to the UPN for mail', async () => {
    directory.set('ldaps://dc.corp.test', { bind: acceptsJane, entries: [jane] });
    prismaMock.authConfig.findFirst.mockResolvedValue(provider('p1', 'ldaps://dc.corp.test'));
    const { profile } = await svc.authenticate('o', 'p1', 'CORP\\jane', 'right');
    expect(profile).toEqual({
      email: 'jane@corp.test',
      username: 'jane',
      displayName: 'Jane Doe',
      attributes: { memberOf: jane.memberOf },
    });
  });

  it('never binds with an empty password', async () => {
    await expect(svc.authenticate('o', 'p1', 'jane', '')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(clients).toHaveLength(0);
  });

  it('trusts the configured CA for ldaps://', async () => {
    directory.set('ldaps://dc.corp.test', { bind: acceptsJane, entries: [jane] });
    prismaMock.authConfig.findFirst.mockResolvedValue(provider('p1', 'ldaps://dc.corp.test', { caCert: PEM.replace(/\n/g, '') }));
    await svc.authenticate('o', 'p1', 'jane', 'right');
    expect(clients[0]!.tlsOptions).toEqual({ rejectUnauthorized: true, ca: [PEM] });
  });

  it('skips a directory that is down and takes the next one', async () => {
    directory.set('ldaps://down', {
      bind: () => {
        throw new Error('connect ECONNREFUSED');
      },
      entries: [],
    });
    directory.set('ldaps://up', { bind: acceptsJane, entries: [jane] });
    prismaMock.authConfig.findMany.mockResolvedValue([{ id: 'p1', name: 'down' }, { id: 'p2', name: 'up' }]);
    prismaMock.authConfig.findFirst.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === 'p1' ? provider('p1', 'ldaps://down') : provider('p2', 'ldaps://up'),
    );
    await expect(svc.signInAny('o', 'jane', 'right')).resolves.toMatchObject({ authConfigId: 'p2' });
    expect(prismaMock.authConfig.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: 'o', type: 'LDAP', enabled: true } }),
    );
  });

  it('answers a wrong password with no', async () => {
    directory.set('ldaps://up', { bind: acceptsJane, entries: [jane] });
    prismaMock.authConfig.findMany.mockResolvedValue([{ id: 'p2', name: 'up' }]);
    prismaMock.authConfig.findFirst.mockResolvedValue(provider('p2', 'ldaps://up'));
    await expect(svc.signInAny('o', 'jane', 'wrong')).resolves.toBeNull();
  });
});
