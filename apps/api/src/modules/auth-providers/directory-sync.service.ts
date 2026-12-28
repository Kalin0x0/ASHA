import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { prisma, runUnscoped } from '@asha/db';
import { AuditService } from '../../common/audit.service';
import type { AuthUser } from '../../common/decorators';
import { FederationService, isDirectoryId } from './federation.service';
import { type DirectoryPerson, LdapService } from './ldap.service';

const SYNC_EVERY_MS = 60_000;
/** One warning per provider per this long, not one every minute while it is down. */
const WARN_EVERY_MS = 10 * 60_000;

const ACCOUNT_SELECT = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  isSystemAdmin: true,
  federatedFrom: true,
  externalId: true,
  lastLoginAt: true,
  credentials: { select: { kind: true } },
  _count: { select: { sessions: true, assignedWorkspaces: true, apiKeys: true } },
} as const;

interface Account {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  isSystemAdmin: boolean;
  federatedFrom: string | null;
  externalId: string | null;
  lastLoginAt: Date | null;
  credentials: { kind: string }[];
  _count: { sessions: number; assignedWorkspaces: number; apiKeys: number };
}

/**
 * linked:   the person has an account and signs in to it through the directory
 * existing: an account that was here first has their name or address; an admin
 *           decides whether it is theirs
 * new:      no account yet, the next sync makes one
 * disabled: switched off in the directory, so no account is made
 */
export type MemberState = 'linked' | 'existing' | 'new' | 'disabled';

/**
 * Gives everyone in a directory group an Asha account, without waiting for
 * their first sign-in. Runs for LDAP providers that name a group (`groupDN`).
 *
 * It only ever adds. An account that was here before is never renamed, taken
 * over or stripped of its password by a background job; an admin links it to
 * its person, and from then on both passwords open it. Leaving the group ends
 * the sign-in (the search no longer finds the person) and keeps the account.
 */
@Injectable()
export class DirectorySyncService {
  private readonly logger = new Logger(DirectorySyncService.name);
  private busy = false;
  private readonly lastWarn = new Map<string, number>();

  constructor(
    private readonly ldap: LdapService,
    private readonly federation: FederationService,
    private readonly audit: AuditService,
  ) {}

  @Interval('directory-sync', SYNC_EVERY_MS)
  async tick(): Promise<number> {
    // A directory that hangs until its timeout must not stack runs behind it.
    if (this.busy) return 0;
    this.busy = true;
    try {
      return await this.poll();
    } catch (e) {
      this.logger.warn(`directory sync failed: ${(e as Error).message}`);
      return 0;
    } finally {
      this.busy = false;
    }
  }

  /** Returns how many accounts were created. */
  async poll(now = Date.now()): Promise<number> {
    return runUnscoped(async () => {
      const providers = await prisma.authConfig.findMany({
        where: { type: 'LDAP', enabled: true },
        select: { id: true, orgId: true, name: true, config: true },
      });
      let created = 0;
      for (const p of providers) {
        if (!groupOf(p.config)) continue;
        try {
          const res = await this.sync(p.orgId, p.id);
          created += res.created;
          for (const e of res.errors) this.warn(`${p.id}:${e.entry}`, `"${p.name}": no account for ${e.entry}: ${e.error}`, now);
        } catch (e) {
          this.warn(p.id, `"${p.name}": ${(e as Error).message}`, now);
        }
      }
      return created;
    });
  }

  async sync(orgId: string, id: string, opts: { dryRun?: boolean; filter?: string; limit?: number } = {}) {
    const people = await this.ldap.people(orgId, id, { filter: opts.filter, limit: opts.limit });
    const accounts = await this.accountsLike(orgId, people);
    const summary = {
      dryRun: Boolean(opts.dryRun),
      found: people.length,
      created: 0,
      updated: 0,
      skipped: 0,
      /** People whose name or address an unlinked account already has. */
      existing: [] as Array<{ entry: string; username: string }>,
      errors: [] as Array<{ entry: string; error: string }>,
    };
    for (const person of people) {
      const { state, account } = match(person, accounts, id);
      try {
        if (state === 'new') {
          if (!opts.dryRun) await this.createAccount(orgId, id, person);
          summary.created += 1;
        } else if (state === 'linked' && account && (await this.fillIn(person, account, opts.dryRun))) {
          summary.updated += 1;
        } else {
          summary.skipped += 1;
          if (state === 'existing' && account) summary.existing.push({ entry: person.dn, username: account.username });
        }
      } catch (e) {
        summary.errors.push({ entry: person.dn, error: (e as Error).message });
      }
    }
    return summary;
  }

  /** The people in the group and the account each of them has, for the admin page. */
  async members(orgId: string, id: string) {
    const provider = await this.provider(orgId, id);
    const group = groupOf(provider.config);
    if (!group) return { group: null, enabled: provider.enabled, members: [], accounts: [] };
    const people = await this.ldap.people(orgId, id);
    const [accounts, unlinked] = await Promise.all([
      this.accountsLike(orgId, people),
      prisma.user.findMany({
        where: { orgId, federatedFrom: null, demoExpiresAt: null },
        select: { id: true, email: true, username: true, displayName: true, isSystemAdmin: true },
        orderBy: { username: 'asc' },
        take: 1000,
      }),
    ]);
    return {
      group,
      enabled: provider.enabled,
      members: people
        .map((person) => {
          const { state, account } = match(person, accounts, id);
          return {
            id: person.profile.externalId ?? null,
            username: person.profile.username,
            displayName: person.profile.displayName ?? null,
            email: person.profile.email,
            state,
            account: account
              ? {
                  id: account.id,
                  username: account.username,
                  email: account.email,
                  isSystemAdmin: account.isSystemAdmin,
                  hasPassword: hasPassword(account),
                  /** Made by the sync and never touched: linking may replace it. */
                  unused: isUnused(account),
                }
              : null,
          };
        })
        .sort((a, b) => a.username.localeCompare(b.username)),
      accounts: unlinked,
    };
  }

  /**
   * Tie an account that was here first to its person in the directory. The
   * account keeps its password, groups, desktops and second factor.
   */
  async link(actor: AuthUser, id: string, dto: { userId: string; memberId: string }) {
    const { orgId } = actor;
    await this.provider(orgId, id);
    const people = await this.ldap.people(orgId, id);
    const person = people.find((p) => p.profile.externalId === dto.memberId);
    if (!person) throw new NotFoundException('This person is not in the directory group');
    const account = await this.account(actor, dto.userId);

    if (account.federatedFrom && account.federatedFrom !== id) {
      const owner = await prisma.authConfig.findFirst({ where: { id: account.federatedFrom, orgId }, select: { id: true } });
      if (owner) throw new ConflictException('The account belongs to another identity provider');
    }
    if (account.externalId && !isDirectoryId(account.externalId)) {
      throw new ConflictException('The account is managed through SCIM');
    }
    if (account.externalId !== dto.memberId && people.some((p) => p.profile.externalId === account.externalId)) {
      throw new ConflictException('The account is linked to somebody else in the group');
    }

    // The sync may have been faster and made this person a new account. Nobody
    // has used it, so it makes way; one with a history is not ours to delete.
    const other = await prisma.user.findFirst({
      where: { orgId, federatedFrom: id, externalId: dto.memberId, id: { not: account.id } },
      select: ACCOUNT_SELECT,
    });
    if (other && !isUnused(other)) {
      throw new ConflictException(`This person already uses the account ${other.username}`);
    }
    await prisma.$transaction([
      ...(other ? [prisma.user.delete({ where: { id: other.id } })] : []),
      prisma.user.update({ where: { id: account.id }, data: { federatedFrom: id, externalId: dto.memberId } }),
    ]);
    await this.audit.record({
      orgId,
      actorUserId: actor.sub,
      action: 'authprovider.account.link',
      targetType: 'User',
      targetId: account.id,
      metadata: { provider: id, directoryName: person.profile.username, ...(other ? { replaced: other.id } : {}) },
    });
    return { ok: true };
  }

  async unlink(actor: AuthUser, id: string, userId: string) {
    const account = await this.account(actor, userId);
    if (account.federatedFrom !== id) throw new NotFoundException('The account is not linked to this directory');
    if (!hasPassword(account)) {
      throw new ConflictException('The account has no password of its own; nobody could sign in to it');
    }
    await prisma.user.update({ where: { id: account.id }, data: { federatedFrom: null, externalId: null } });
    await this.audit.record({
      orgId: actor.orgId,
      actorUserId: actor.sub,
      action: 'authprovider.account.unlink',
      targetType: 'User',
      targetId: account.id,
      metadata: { provider: id },
    });
    return { ok: true };
  }

  private async provider(orgId: string, id: string) {
    const provider = await prisma.authConfig.findFirst({
      where: { id, orgId, type: 'LDAP' },
      select: { id: true, enabled: true, config: true },
    });
    if (!provider) throw new NotFoundException('LDAP provider not found');
    return provider;
  }

  private async account(actor: AuthUser, userId: string): Promise<Account> {
    const account = await prisma.user.findFirst({ where: { id: userId, orgId: actor.orgId }, select: ACCOUNT_SELECT });
    if (!account) throw new NotFoundException('User not found');
    // A link hands the account to whoever runs the directory.
    if (account.isSystemAdmin && !actor.isSystemAdmin) {
      throw new ForbiddenException('Only a system admin can link or unlink a system admin account');
    }
    return account;
  }

  private async createAccount(orgId: string, id: string, person: DirectoryPerson) {
    const user = await this.federation.provision(orgId, id, person.profile);
    await this.audit.record({
      orgId,
      action: 'authprovider.account.create',
      targetType: 'User',
      targetId: user.id,
      metadata: { provider: id, username: user.username },
    });
  }

  /** What an account linked before is still missing. Never replaces a value. */
  private async fillIn(person: DirectoryPerson, account: Account, dryRun?: boolean): Promise<boolean> {
    const data = {
      ...(!account.externalId && person.profile.externalId ? { externalId: person.profile.externalId } : {}),
      ...(!account.displayName && person.profile.displayName ? { displayName: person.profile.displayName } : {}),
    };
    if (!Object.keys(data).length) return false;
    if (!dryRun) await prisma.user.update({ where: { id: account.id }, data });
    return true;
  }

  private async accountsLike(orgId: string, people: DirectoryPerson[]): Promise<Account[]> {
    if (!people.length) return [];
    return prisma.user.findMany({
      where: {
        orgId,
        OR: [
          { externalId: { in: people.flatMap((p) => p.profile.externalId ?? []) } },
          { email: { in: people.map((p) => p.profile.email) } },
          { username: { in: people.map((p) => p.profile.username) } },
        ],
      },
      select: ACCOUNT_SELECT,
    });
  }

  private warn(key: string, message: string, now: number) {
    if (now - (this.lastWarn.get(key) ?? -Infinity) < WARN_EVERY_MS) return;
    this.lastWarn.set(key, now);
    this.logger.warn(message);
  }
}

function groupOf(config: unknown): string | null {
  const dn = (config as Record<string, unknown> | null)?.groupDN;
  return typeof dn === 'string' && dn.trim() ? dn.trim() : null;
}

function match(person: DirectoryPerson, accounts: Account[], providerId: string): { state: MemberState; account?: Account } {
  const { externalId, email, username } = person.profile;
  const own = accounts.filter((a) => a.federatedFrom === providerId);
  const linked =
    own.find((a) => !!externalId && a.externalId === externalId) ??
    own.find((a) => a.email === email && !(externalId && isDirectoryId(a.externalId)));
  if (linked) return { state: 'linked', account: linked };
  if (person.disabled) return { state: 'disabled' };
  const similar = accounts.find((a) => a.email === email) ?? accounts.find((a) => a.username === username && !a.federatedFrom);
  return similar ? { state: 'existing', account: similar } : { state: 'new' };
}

function hasPassword(account: Account): boolean {
  return account.credentials.some((c) => c.kind === 'PASSWORD');
}

function isUnused(a: Account): boolean {
  return (
    !a.lastLoginAt &&
    !a.isSystemAdmin &&
    !a.credentials.length &&
    !a._count.sessions &&
    !a._count.assignedWorkspaces &&
    !a._count.apiKeys
  );
}
