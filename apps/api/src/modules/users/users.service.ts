import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { hashPassword } from '@asha/crypto';
import { prisma } from '@asha/db';
import type { AuthUser } from '../../common/decorators';
import { EmailTokensService } from '../email-tokens/email-tokens.service';
import { SessionsService } from '../sessions/sessions.service';

/** Columns safe to return to the admin UI — never credentials/secrets. */
const SAFE_SELECT = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  status: true,
  isSystemAdmin: true,
  locale: true,
  lastLoginAt: true,
  deactivatesAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** Just enough to tell whether an authenticator is on — never the secret. */
const TWO_FACTOR_SELECT = {
  twoFactorMethods: { where: { type: 'TOTP', confirmed: true }, select: { id: true } },
} as const;

function withTwoFactorFlag<T extends { twoFactorMethods: unknown[] }>({ twoFactorMethods, ...rest }: T) {
  return { ...rest, twoFactor: twoFactorMethods.length > 0 };
}

export interface CreateUserInput {
  email: string;
  username?: string;
  displayName?: string;
  password?: string;
  isSystemAdmin?: boolean;
  locale?: string;
  deactivatesAt?: string | null;
  /** Groups to place the user in. Omitted ⇒ the org's default group. */
  groupIds?: string[];
  /**
   * Create the account as INVITED (no password) and mail an invite link instead
   * of setting a password here. Ignored when `password` is given. A no-op mail
   * when SMTP is disabled — the account is still created INVITED and can be
   * invited again later once mail is configured.
   */
  invite?: boolean;
}

export interface UpdateUserInput {
  username?: string;
  displayName?: string | null;
  locale?: string;
  isSystemAdmin?: boolean;
  status?: 'ACTIVE' | 'DISABLED' | 'INVITED' | 'LOCKED';
  password?: string;
  deactivatesAt?: string | null;
}

/** Minimal RFC-4180-ish CSV line parser (handles "quoted, fields" + "" escapes). */
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (inQ) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (c === '"') inQ = false;
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Parse a CSV (header row + data rows) into lowercased-keyed records. */
function parseCsv(csv: string): Array<Record<string, string>> {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cells[i] ?? '';
    });
    return row;
  });
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger('Users');

  constructor(
    private readonly sessions: SessionsService,
    private readonly emailTokens: EmailTokensService,
  ) {}

  async list(user: AuthUser, q?: string) {
    const rows = await prisma.user.findMany({
      where: {
        orgId: user.orgId,
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { username: { contains: q, mode: 'insensitive' } },
                { displayName: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        ...SAFE_SELECT,
        ...TWO_FACTOR_SELECT,
        groups: {
          select: {
            // The id goes with the name: the assignments UI has to tell "granted to
            // this person" apart from "granted to a group they are in", and it
            // cannot match a group grant by name.
            group: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return rows.map(withTwoFactorFlag);
  }

  async get(user: AuthUser, id: string) {
    const u = await prisma.user.findFirst({
      where: { id, orgId: user.orgId },
      select: { ...SAFE_SELECT, ...TWO_FACTOR_SELECT },
    });
    if (!u) throw new NotFoundException('User not found');
    return withTwoFactorFlag(u);
  }

  async create(user: AuthUser, dto: CreateUserInput) {
    // Only a system admin may mint another system admin (isSystemAdmin bypasses RBAC).
    if (dto.isSystemAdmin && !user.isSystemAdmin) {
      throw new ForbiddenException('Only a system admin can grant system-admin');
    }
    const email = dto.email.toLowerCase();
    const username = (dto.username ?? email).toLowerCase();
    const existing = await prisma.user.findFirst({
      where: { orgId: user.orgId, OR: [{ email }, { username }] },
    });
    if (existing) throw new ConflictException('A user with this email or username already exists');

    // Permissions come from groups only (user → group → role → permission), so a
    // user created with no group holds none at all — not even WORKSPACE_VIEW. They
    // sign in fine and then see an empty app, and a workspace assigned directly to
    // them still does not appear, because listing workspaces is itself gated. Put
    // every new account in the org's default group unless the caller picks groups.
    // `undefined` means "caller didn't choose" ⇒ default group. An explicit `[]`
    // means "no groups" and must NOT fall back, or the CSV import (which names
    // its own groups) would widen every imported account.
    const groupIds =
      dto.groupIds === undefined
        ? await this.defaultGroupIds(user.orgId)
        : await this.validGroupIds(user.orgId, dto.groupIds);

    // Invite only when asked AND no password was supplied — a password means the
    // admin is setting the account up fully, so there is nothing to invite.
    const invite = !!dto.invite && !dto.password;

    const created = await prisma.user.create({
      data: {
        orgId: user.orgId,
        email,
        username,
        displayName: dto.displayName ?? null,
        isSystemAdmin: dto.isSystemAdmin ?? false,
        locale: dto.locale ?? 'en',
        // An invited account holds no password and cannot sign in (login requires
        // ACTIVE) until it redeems the link, which sets the password and flips it
        // to ACTIVE.
        status: invite ? 'INVITED' : 'ACTIVE',
        ...(dto.deactivatesAt ? { deactivatesAt: new Date(dto.deactivatesAt) } : {}),
        ...(dto.password
          ? { credentials: { create: { kind: 'PASSWORD', secret: await hashPassword(dto.password) } } }
          : {}),
        ...(groupIds.length
          ? { groups: { create: groupIds.map((groupId) => ({ orgId: user.orgId, groupId })) } }
          : {}),
      },
      select: SAFE_SELECT,
    });

    if (invite) await this.mailInvite(user.orgId, created);
    return created;
  }

  /** Mail an invite link to an INVITED account; returns whether a mail went out. */
  private async mailInvite(orgId: string, u: { id: string; email: string; locale: string }): Promise<boolean> {
    const org = await prisma.org.findUnique({ where: { id: orgId }, select: { name: true } });
    return this.emailTokens.sendInvite({ id: u.id, orgId, email: u.email, locale: u.locale }, org?.name ?? 'Asha');
  }

  /** Re-send an invite for an account still awaiting first sign-in. */
  async resendInvite(actor: AuthUser, id: string) {
    const u = await prisma.user.findFirst({
      where: { id, orgId: actor.orgId },
      select: { id: true, email: true, locale: true, status: true },
    });
    if (!u) throw new NotFoundException('User not found');
    if (u.status !== 'INVITED') throw new BadRequestException('Only invited users can be re-invited');
    const sent = await this.mailInvite(actor.orgId, u);
    return { sent };
  }

  /** The org's default group, or nothing if the deployment has not marked one. */
  private async defaultGroupIds(orgId: string): Promise<string[]> {
    const group = await prisma.group.findFirst({ where: { orgId, isDefault: true }, select: { id: true } });
    if (!group) {
      this.logger.warn(`Org ${orgId} has no default group — new users are created without permissions`);
      return [];
    }
    return [group.id];
  }

  /** Keeps caller-supplied group ids inside the tenant. */
  private async validGroupIds(orgId: string, ids: string[]): Promise<string[]> {
    const groups = await prisma.group.findMany({ where: { orgId, id: { in: ids } }, select: { id: true } });
    return groups.map((g) => g.id);
  }

  /**
   * Bulk-create users from a CSV (header row). Recognised columns:
   * `email` (required), `username`, `displayName`, `password`, `isSystemAdmin`
   * (1/true/yes), `locale`, `groups` (semicolon-separated group names).
   * Existing users are skipped (not overwritten); per-row errors are collected
   * so one bad row never aborts the batch.
   */
  async bulkImport(user: AuthUser, csv: string) {
    const rows = parseCsv(csv);
    const result = {
      total: rows.length,
      created: 0,
      skipped: 0,
      errors: [] as Array<{ row: number; email: string; error: string }>,
    };
    const groupCache = new Map<string, string | null>();

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const rowNo = i + 2; // 1-based + header row
      const email = (r.email ?? '').trim();
      if (!email) {
        result.errors.push({ row: rowNo, email: '', error: 'missing email' });
        continue;
      }
      try {
        const isAdmin = ['1', 'true', 'yes'].includes((r.issystemadmin ?? '').toLowerCase());
        // A row that names its groups means exactly those groups. Leaving
        // groupIds off would fall back to the org default and silently widen
        // every imported account's access beyond what the CSV asked for; the
        // named groups are attached below, once resolved by name.
        const namesGroups = Boolean((r.groups ?? '').trim());
        const created = await this.create(user, {
          email,
          ...(namesGroups ? { groupIds: [] } : {}),
          username: r.username || undefined,
          displayName: r.displayname || undefined,
          password: r.password || undefined,
          isSystemAdmin: isAdmin,
          locale: r.locale || undefined,
        });
        const groupNames = (r.groups ?? '')
          .split(';')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const name of groupNames) {
          const key = name.toLowerCase();
          let gid = groupCache.get(key);
          if (gid === undefined) {
            const g = await prisma.group.findFirst({ where: { name } });
            gid = g?.id ?? null;
            groupCache.set(key, gid);
          }
          if (!gid) {
            result.errors.push({ row: rowNo, email, error: `unknown group "${name}"` });
            continue;
          }
          const existing = await prisma.userGroup.findFirst({ where: { userId: created.id, groupId: gid } });
          if (!existing) {
            await prisma.userGroup.create({ data: { orgId: user.orgId, userId: created.id, groupId: gid } });
          }
        }
        result.created += 1;
      } catch (e) {
        if (e instanceof ConflictException) {
          result.skipped += 1;
          result.errors.push({ row: rowNo, email, error: 'already exists' });
        } else if (e instanceof ForbiddenException) {
          result.errors.push({ row: rowNo, email, error: 'system-admin column requires a system-admin importer' });
        } else {
          result.errors.push({ row: rowNo, email, error: (e as Error).message });
        }
      }
    }
    return result;
  }

  async update(user: AuthUser, id: string, dto: UpdateUserInput) {
    // Granting/revoking system-admin is itself a system-admin-only action.
    if (dto.isSystemAdmin !== undefined && !user.isSystemAdmin) {
      throw new ForbiddenException('Only a system admin can change system-admin status');
    }
    // A non-system-admin (even with USER_EDIT) must not edit their OWN account
    // status or license expiry — otherwise a license customer with edit rights
    // could reactivate themselves or clear their own expiry. Admins are exempt.
    if (
      !user.isSystemAdmin &&
      id === user.sub &&
      (dto.status !== undefined || dto.deactivatesAt !== undefined)
    ) {
      throw new ForbiddenException('You cannot change your own account status or license.');
    }
    const target = await prisma.user.findFirst({ where: { id, orgId: user.orgId } });
    if (!target) throw new NotFoundException('User not found');

    // Never let the LAST active system admin lose admin OR leave ACTIVE
    // (covers DISABLED / LOCKED / INVITED) — lockout guard.
    const losingAdmin = dto.isSystemAdmin === false;
    const leavingActive = dto.status !== undefined && dto.status !== 'ACTIVE';
    if (target.isSystemAdmin && target.status === 'ACTIVE' && (losingAdmin || leavingActive)) {
      await this.assertNotLastAdmin(user.orgId);
    }

    if (dto.username !== undefined) {
      const clash = await prisma.user.findFirst({
        where: { orgId: user.orgId, username: dto.username.toLowerCase(), NOT: { id } },
      });
      if (clash) throw new ConflictException('Username is already in use');
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(dto.username !== undefined ? { username: dto.username.toLowerCase() } : {}),
        ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
        ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
        ...(dto.isSystemAdmin !== undefined ? { isSystemAdmin: dto.isSystemAdmin } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        // Set/extend (renew) or clear (null → perpetual) the license expiry.
        ...(dto.deactivatesAt !== undefined
          ? { deactivatesAt: dto.deactivatesAt ? new Date(dto.deactivatesAt) : null }
          : {}),
      },
      select: SAFE_SELECT,
    });

    if (dto.password) {
      const secret = await hashPassword(dto.password);
      const cred = await prisma.userCredential.findFirst({ where: { userId: id, kind: 'PASSWORD' } });
      if (cred) await prisma.userCredential.update({ where: { id: cred.id }, data: { secret } });
      else await prisma.userCredential.create({ data: { userId: id, kind: 'PASSWORD', secret } });
    }
    return updated;
  }

  async remove(user: AuthUser, id: string) {
    if (id === user.sub) throw new BadRequestException('You cannot delete your own account');
    const target = await prisma.user.findFirst({ where: { id, orgId: user.orgId } });
    if (!target) throw new NotFoundException('User not found');
    if (target.isSystemAdmin) await this.assertNotLastAdmin(user.orgId);

    // Drain before delete: Session.user is onDelete: Cascade, so deleting the
    // user hard-removes their session rows and leaves any running containers
    // orphaned with nothing to tear them down. Tear each live session down
    // first (same as workspace deletion + the demo reaper).
    const live = await prisma.session.findMany({
      where: { userId: id, status: { notIn: ['DESTROYED', 'TERMINATING', 'ERROR'] } },
      select: { id: true, orgId: true, zoneId: true, containerId: true, kasmId: true, agentId: true },
    });
    for (const s of live) {
      await this.sessions.destroy(s, 'user_deleted');
    }

    try {
      await prisma.user.delete({ where: { id } });
    } catch {
      throw new BadRequestException(
        'User has dependent records; disable the account instead',
      );
    }
    return { ok: true };
  }

  /**
   * Take a user's authenticator off so they can enrol again: the way back from a
   * lost phone, and the only way two-factor is ever turned off. Clears every
   * backup code with it and signs the user out everywhere, so the next sign-in
   * starts clean — and, with the org's requirement on, goes straight to setup.
   */
  async resetTwoFactor(user: AuthUser, id: string) {
    // Users cannot take their own second factor off; that is the whole point.
    // A system admin may, or the only admin of an org could never swap phones.
    if (id === user.sub && !user.isSystemAdmin) {
      throw new ForbiddenException('Ask an administrator to reset your two-factor authentication');
    }
    const target = await prisma.user.findFirst({ where: { id, orgId: user.orgId } });
    if (!target) throw new NotFoundException('User not found');
    if (target.isSystemAdmin && !user.isSystemAdmin) {
      throw new ForbiddenException("Only a system admin can reset a system admin's two-factor authentication");
    }

    await prisma.$transaction([
      prisma.twoFactorMethod.deleteMany({ where: { userId: id, type: 'TOTP' } }),
      prisma.twoFactorRecoveryCode.deleteMany({ where: { userId: id } }),
      prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  private async assertNotLastAdmin(orgId: string) {
    const admins = await prisma.user.count({ where: { orgId, isSystemAdmin: true, status: 'ACTIVE' } });
    if (admins <= 1) throw new BadRequestException('Cannot remove the last active system admin');
  }
}
