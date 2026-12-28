import { BadRequestException, Inject, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Client, type Entry } from 'ldapts';
import { prisma } from '@asha/db';
import type { Env } from '@asha/config';
import { unsealConfig } from '../../common/config-seal';
import { ENV } from '../../common/env.module';
import { directoryId, type FederatedProfile } from './federation.service';

/**
 * LDAP / Active Directory bind + search on top of the open-source `ldapts` (MIT)
 * client. AuthConfig.config for LDAP:
 *   {
 *     url, baseDN, bindDN, bindPassword,
 *     userFilter?  (default "(|(uid={username})(sAMAccountName={username})(userPrincipalName={username})(mail={username}))"),
 *     emailAttr?   (default "mail", then userPrincipalName),
 *     nameAttr?    (default "displayName"),
 *     groupAttr?   (default "memberOf"),
 *     groupDN?     (only members of this group sign in, and each gets an account),
 *     caCert?      (PEM of the CA that signed the directory's ldaps:// certificate),
 *     tlsRejectUnauthorized? (default true)
 *   }
 */
@Injectable()
export class LdapService {
  private readonly logger = new Logger('Ldap');

  constructor(@Inject(ENV) private readonly env: Env) {}

  private async loadConfig(orgId: string, id: string, opts: { requireEnabled?: boolean } = {}) {
    const cfg = await prisma.authConfig.findFirst({ where: { id, orgId, type: 'LDAP' } });
    if (!cfg) throw new NotFoundException('LDAP provider not found');
    // Turning a provider off must actually stop logins through it. OIDC filters
    // on `enabled` in its query and SAML refuses a disabled config; LDAP checked
    // neither, so a decommissioned (or compromised) directory kept minting
    // sessions for anyone who still had the URL. Admin test/sync deliberately
    // pass requireEnabled=false so a provider can be repaired while it is off.
    if (opts.requireEnabled && !cfg.enabled) {
      throw new BadRequestException('LDAP provider is disabled');
    }
    const resolved = cfg.secretRef
      ? unsealConfig(cfg.secretRef, this.env.SECRET_SEAL_KEY)
      : (cfg.config as Record<string, unknown>);
    return resolved as unknown as LdapConfig;
  }

  private newClient(c: LdapConfig): Client {
    // Only attach TLS options for ldaps:// — passing them for a plain ldap:// URL
    // makes ldapts attempt a TLS handshake the server rejects ("socket
    // disconnected before secure TLS connection was established").
    const secure = c.url.trim().toLowerCase().startsWith('ldaps://');
    const ca = pemCertificates(c.caCert);
    return new Client({
      url: c.url,
      timeout: 8000,
      connectTimeout: 8000,
      ...(secure ? { tlsOptions: { rejectUnauthorized: c.tlsRejectUnauthorized !== false, ...(ca ? { ca } : {}) } } : {}),
    });
  }

  /**
   * Sign-in from the ordinary form: ask the org's enabled LDAP providers in
   * priority order and return the first that accepts the password. A directory
   * that cannot be reached is logged and skipped; the caller only ever learns
   * "no".
   */
  async signInAny(orgId: string, username: string, password: string) {
    const providers = await prisma.authConfig.findMany({
      where: { orgId, type: 'LDAP', enabled: true },
      orderBy: [{ priority: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true },
    });
    for (const p of providers) {
      try {
        const { profile } = await this.authenticate(orgId, p.id, username, password);
        return { authConfigId: p.id, profile };
      } catch (e) {
        if (!(e instanceof UnauthorizedException)) {
          this.logger.warn(`LDAP provider "${p.name}" failed: ${(e as Error).message}`);
        }
      }
    }
    return null;
  }

  /**
   * Live diagnostic: bind with the service account, run the user filter for a
   * sample username (or just confirm the bind), and return what was found.
   * Never throws on "user not found" — that's a valid diagnostic result.
   */
  async test(orgId: string, id: string, sampleUsername?: string) {
    const c = await this.loadConfig(orgId, id);
    const client = this.newClient(c);
    try {
      await client.bind(c.bindDN, c.bindPassword);
      const result: Record<string, unknown> = { bind: 'ok', url: c.url };
      if (sampleUsername) {
        const filter = signInFilter(c, sampleUsername);
        const { searchEntries } = await client.search(c.baseDN, { scope: 'sub', filter, sizeLimit: 1 });
        result.found = searchEntries.length;
        result.dn = searchEntries[0]?.dn;
        result.attributes = searchEntries[0]
          ? Object.keys(searchEntries[0]).filter((k) => k !== 'dn')
          : [];
      }
      return result;
    } catch (e) {
      throw new BadRequestException(`LDAP test failed: ${(e as Error).message}`);
    } finally {
      await client.unbind().catch(() => undefined);
    }
  }

  /**
   * Authenticate a user: service-bind → search for the user → re-bind as that
   * user with the supplied password → return a normalized profile.
   */
  async authenticate(orgId: string, id: string, username: string, password: string): Promise<{ orgId: string; profile: FederatedProfile }> {
    // A bind with a DN and an empty password is an anonymous bind, and most
    // directories answer it with success.
    if (!password) throw new UnauthorizedException('Invalid credentials');
    const name = directoryName(username);
    if (!name) throw new UnauthorizedException('Invalid credentials');
    const c = await this.loadConfig(orgId, id, { requireEnabled: true });
    const client = this.newClient(c);
    try {
      await client.bind(c.bindDN, c.bindPassword);
      const { searchEntries } = await client.search(c.baseDN, {
        scope: 'sub',
        filter: signInFilter(c, name),
        sizeLimit: 1,
        attributes: personAttributes(c),
        explicitBufferAttributes: ['objectGUID'],
      });
      const entry = searchEntries[0];
      if (!entry) throw new UnauthorizedException('Invalid credentials');

      // Re-bind as the user to verify the password.
      const userClient = this.newClient(c);
      try {
        await userClient.bind(entry.dn, password);
      } catch {
        throw new UnauthorizedException('Invalid credentials');
      } finally {
        await userClient.unbind().catch(() => undefined);
      }

      return { orgId, profile: profileOf(c, entry, orgId, name) };
    } finally {
      await client.unbind().catch(() => undefined);
    }
  }

  /**
   * Everyone the directory lets into Asha: the members of the provider's group
   * (nested groups count), or without one whatever the sync filter finds.
   */
  async people(
    orgId: string,
    id: string,
    opts: { filter?: string; limit?: number } = {},
  ): Promise<DirectoryPerson[]> {
    const c = await this.loadConfig(orgId, id);
    const client = this.newClient(c);
    try {
      await client.bind(c.bindDN, c.bindPassword);
      const who = opts.filter || c.syncFilter || PEOPLE_FILTER;
      const { searchEntries } = await client.search(c.baseDN, {
        scope: 'sub',
        filter: c.groupDN ? `(&${parenthesized(who)}${memberFilter(c.groupDN)})` : who,
        sizeLimit: Math.min(opts.limit ?? 5000, 5000),
        paged: true,
        attributes: personAttributes(c),
        explicitBufferAttributes: ['objectGUID'],
      });
      // A mistyped group looks like an empty one. Ask for the group itself, so
      // that the answer is an error and not "nobody".
      if (!searchEntries.length && c.groupDN) {
        await client.search(c.groupDN, { scope: 'base', filter: '(objectClass=*)', attributes: ['cn'] }).catch((e) => {
          throw new Error(`group ${c.groupDN} not found (${(e as Error).message})`);
        });
      }
      return searchEntries
        .filter((e) => !toStringArray(e.objectClass).some((k) => k.toLowerCase() === 'computer'))
        .flatMap((e) => {
          const name = first(e.sAMAccountName) ?? first(e.uid) ?? first(e.cn);
          if (!name) return [];
          return [{ dn: e.dn, disabled: isDisabled(e), profile: profileOf(c, e, orgId, name) }];
        });
    } catch (e) {
      throw new BadRequestException(`LDAP search failed: ${(e as Error).message}`);
    } finally {
      await client.unbind().catch(() => undefined);
    }
  }
}

export interface DirectoryPerson {
  dn: string;
  /** Switched off in the directory (Active Directory's userAccountControl). */
  disabled: boolean;
  profile: FederatedProfile & { username: string };
}

interface LdapConfig {
  url: string;
  baseDN: string;
  bindDN: string;
  bindPassword: string;
  userFilter?: string;
  /** Filter for bulk directory sync (default all persons/users). */
  syncFilter?: string;
  emailAttr?: string;
  nameAttr?: string;
  groupAttr?: string;
  /** Only members of this group (its DN) may sign in, and each gets an account. */
  groupDN?: string;
  /** PEM of the CA behind the directory's ldaps:// certificate, when it is not a public one. */
  caCert?: string;
  tlsRejectUnauthorized?: boolean;
}

const DEFAULT_FILTER =
  '(|(uid={username})(sAMAccountName={username})(userPrincipalName={username})(mail={username}))';

const PEOPLE_FILTER = '(|(objectClass=person)(objectClass=user)(objectClass=inetOrgPerson))';

function parenthesized(filter: string): string {
  const f = filter.trim();
  return f.startsWith('(') ? f : `(${f})`;
}

/**
 * Members of a group, directly or through a nested one. The long form is
 * Active Directory's "in chain" rule; other servers do not know it and answer
 * with the plain comparison next to it.
 */
function memberFilter(groupDN: string): string {
  const dn = escapeFilter(groupDN.trim());
  return `(|(memberOf=${dn})(memberOf:1.2.840.113556.1.4.1941:=${dn}))`;
}

function signInFilter(c: LdapConfig, username: string): string {
  const user = (c.userFilter || DEFAULT_FILTER).replace(/\{username\}/g, () => escapeFilter(username));
  return c.groupDN ? `(&${parenthesized(user)}${memberFilter(c.groupDN)})` : user;
}

function personAttributes(c: LdapConfig): string[] {
  return [
    ...new Set([
      'objectClass',
      'objectGUID',
      'entryUUID',
      'userAccountControl',
      'sAMAccountName',
      'uid',
      'cn',
      'userPrincipalName',
      c.emailAttr || 'mail',
      c.nameAttr || 'displayName',
      c.groupAttr || 'memberOf',
    ]),
  ];
}

function profileOf(c: LdapConfig, entry: Entry, orgId: string, name: string): FederatedProfile & { username: string } {
  const groupAttr = c.groupAttr || 'memberOf';
  // The directory's own name for the account, so "CORP\\jane", "jane" and
  // "jane@corp.example" all end up as the same Asha user.
  const username = (first(entry.sAMAccountName) ?? first(entry.uid) ?? name).toLowerCase();
  const id = entryId(entry);
  return {
    email: (first(entry[c.emailAttr || 'mail']) ?? first(entry.userPrincipalName) ?? `${username}@${orgId}`).toLowerCase(),
    username,
    displayName: first(entry[c.nameAttr || 'displayName']) ?? username,
    attributes: { [groupAttr]: toStringArray(entry[groupAttr]) },
    ...(id ? { externalId: directoryId(id) } : {}),
    ...(c.groupDN ? { entitled: true } : {}),
  };
}

/** objectGUID (Active Directory) or entryUUID (OpenLDAP), written as Windows writes it. */
function entryId(entry: Entry): string | undefined {
  const guid = Array.isArray(entry.objectGUID) ? entry.objectGUID[0] : entry.objectGUID;
  if (Buffer.isBuffer(guid) && guid.length === 16) {
    const hex = (bytes: number[]) => bytes.map((i) => guid[i]!.toString(16).padStart(2, '0')).join('');
    return [hex([3, 2, 1, 0]), hex([5, 4]), hex([7, 6]), hex([8, 9]), hex([10, 11, 12, 13, 14, 15])].join('-');
  }
  return first(entry.entryUUID)?.toLowerCase();
}

function isDisabled(entry: Entry): boolean {
  return (Number(first(entry.userAccountControl) ?? 0) & 2) !== 0;
}

/** Escape special chars per RFC 4515 so a username can't inject filter syntax. */
function escapeFilter(input: string): string {
  return input.replace(/[\0()*\\]/g, (ch) => '\\' + ch.charCodeAt(0).toString(16).padStart(2, '0'));
}

/** "CORP\jane" → "jane": Windows users type the domain in front out of habit. */
export function directoryName(input: string): string {
  return input.slice(input.lastIndexOf('\\') + 1).trim();
}

/**
 * The certificates in a pasted PEM, rewrapped. A single-line input field eats
 * the line breaks, and OpenSSL will not read a certificate without them.
 * Undefined when there is nothing to read.
 */
export function pemCertificates(input: unknown): string[] | undefined {
  if (typeof input !== 'string') return undefined;
  const certs = [...input.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)]
    .map((m) => m[1]!.replace(/\s+/g, ''))
    .filter((body) => /^[A-Za-z0-9+/]+=*$/.test(body))
    .map((body) => `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`);
  return certs.length ? certs : undefined;
}

function first(v: unknown): string | undefined {
  if (Array.isArray(v)) return v[0] != null ? String(v[0]) : undefined;
  return v != null ? String(v) : undefined;
}

function toStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  return v != null ? [String(v)] : [];
}
