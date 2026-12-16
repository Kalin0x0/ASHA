import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { OBSERVATION_DISCLOSURE_VERSION } from '@asha/contracts';
import { hashPassword, verifyPassword } from '@asha/crypto';
import { prisma } from '@asha/db';
import { AuditService } from '../../common/audit.service';
import type { AuthUser } from '../../common/decorators';
import { SecurityEventService } from '../../common/security-event.service';

/** Columns safe to return for the caller's own profile — never secrets. */
const SELF_SELECT = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  status: true,
  isSystemAdmin: true,
  locale: true,
  federatedFrom: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

export interface UpdateAccountInput {
  displayName?: string | null;
  locale?: string;
  avatarUrl?: string | null;
  email?: string;
}

/**
 * Self-service profile: a signed-in user manages their own account (display
 * name, locale, avatar, e-mail, password, 2FA state). Every route operates on
 * `user.sub` — there is no id parameter, so a user can only ever touch their own
 * record. Security-sensitive changes (password, e-mail) also emit a SIEM event.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly audit: AuditService,
    private readonly security: SecurityEventService,
  ) {}

  /** The caller's full self-profile, plus derived flags the UI needs. */
  async getProfile(user: AuthUser) {
    const row = await prisma.user.findUnique({
      where: { id: user.sub },
      select: { ...SELF_SELECT, observationAckVersion: true, credentials: { where: { kind: 'PASSWORD' }, select: { id: true } }, twoFactorMethods: { where: { confirmed: true }, select: { id: true } }, twoFactorRecoveryCodes: { where: { usedAt: null }, select: { id: true } }, groups: { select: { group: { select: { name: true } } } } },
    });
    if (!row) throw new NotFoundException('User not found');
    const { credentials, twoFactorMethods, twoFactorRecoveryCodes, groups, federatedFrom, observationAckVersion, ...rest } = row;
    return {
      ...rest,
      // Local (password) account ⇒ may change e-mail/password. Federated (SSO)
      // accounts are owned by the IdP, so those are read-only here.
      isLocalAccount: federatedFrom == null,
      hasPassword: credentials.length > 0,
      twoFactorEnabled: twoFactorMethods.length > 0,
      // Unused backup codes, so the profile can say when the set is running low.
      recoveryCodesRemaining: twoFactorRecoveryCodes.length,
      groups: groups.map((g) => g.group.name),
      // Whether this user must accept the live-observation disclosure before the
      // per-session banner may be dropped for them. Only true under `ack` mode
      // and only until they accept the current version — the front end shows the
      // one-time dialog off this flag.
      observationDisclosure: {
        required: await this.observationDisclosureRequired(user.orgId, observationAckVersion),
        version: OBSERVATION_DISCLOSURE_VERSION,
      },
    };
  }

  /**
   * Record that the caller has read and accepted the live-observation
   * disclosure. Server-authoritative on the version: a client posting anything
   * but the current one saw different words, so it is turned away to reload
   * rather than recorded as consent to text it never showed.
   */
  async acknowledgeObservation(user: AuthUser, version: number) {
    if (version !== OBSERVATION_DISCLOSURE_VERSION) {
      throw new BadRequestException('The disclosure has changed; please reload and read it again.');
    }
    await prisma.user.update({
      where: { id: user.sub },
      data: { observationAckAt: new Date(), observationAckVersion: OBSERVATION_DISCLOSURE_VERSION },
    });
    // A consent record is a security fact: who agreed to being observed, and
    // when. It belongs in the same trail the observations themselves are in.
    await this.security.emit({
      action: 'observation.disclosure_ack',
      severity: 'info',
      orgId: user.orgId,
      actorUserId: user.sub,
      targetType: 'User',
      targetId: user.sub,
      metadata: { version: OBSERVATION_DISCLOSURE_VERSION },
    });
    return { ok: true, version: OBSERVATION_DISCLOSURE_VERSION };
  }

  /**
   * True only when the org is in `ack` mode AND this user has not yet accepted
   * the current disclosure. In `live` mode there is nothing to accept — the
   * banner shows on every session — so it is never required. Absent setting =
   * `live`, the default the whole feature ships with.
   */
  private async observationDisclosureRequired(orgId: string, ackVersion: number | null): Promise<boolean> {
    const row = await prisma.setting.findUnique({
      where: { scope_orgId_zoneId_key: { scope: 'ORG', orgId, zoneId: '', key: 'observation.noticeMode' } },
      select: { valueJson: true },
    });
    if (row?.valueJson !== 'ack') return false;
    return ackVersion == null || ackVersion < OBSERVATION_DISCLOSURE_VERSION;
  }

  async updateProfile(user: AuthUser, dto: UpdateAccountInput) {
    const target = await prisma.user.findUnique({ where: { id: user.sub } });
    if (!target) throw new NotFoundException('User not found');

    const data: Record<string, unknown> = {};
    if (dto.displayName !== undefined) data.displayName = dto.displayName?.trim() || null;
    if (dto.locale !== undefined) data.locale = dto.locale;
    if (dto.avatarUrl !== undefined) data.avatarUrl = normalizeAvatar(dto.avatarUrl);

    let emailChanged = false;
    if (dto.email !== undefined) {
      if (target.federatedFrom != null) {
        throw new ForbiddenException('Your e-mail is managed by your identity provider and cannot be changed here.');
      }
      const email = dto.email.trim().toLowerCase();
      if (email !== target.email) {
        const clash = await prisma.user.findFirst({ where: { orgId: user.orgId, email, id: { not: user.sub } } });
        if (clash) throw new ConflictException('That e-mail is already in use.');
        data.email = email;
        emailChanged = true;
      }
    }

    const updated = await prisma.user.update({ where: { id: user.sub }, data, select: SELF_SELECT });

    if (emailChanged) {
      await this.security.emit({
        action: 'account.email_changed',
        severity: 'warn',
        orgId: user.orgId,
        actorUserId: user.sub,
        metadata: { from: target.email, to: data.email },
      });
    } else {
      await this.audit.record({ orgId: user.orgId, actorUserId: user.sub, action: 'account.update', targetType: 'User', targetId: user.sub });
    }
    return updated;
  }

  async changePassword(user: AuthUser, dto: { currentPassword?: string; newPassword: string }) {
    if (dto.newPassword.length < 8) throw new BadRequestException('New password must be at least 8 characters.');

    const target = await prisma.user.findUnique({ where: { id: user.sub }, select: { federatedFrom: true } });
    if (!target) throw new NotFoundException('User not found');
    // A federated identity is owned by the IdP. Letting such a user set a local
    // password creates a second, IdP-independent way in: when HR deprovisions
    // them upstream, `login()` still succeeds because it only checks
    // `status === 'ACTIVE'`. `updateProfile` already refuses the e-mail for the
    // same reason — the password is the bigger half of that hole.
    if (target.federatedFrom != null) {
      throw new ForbiddenException('Your sign-in is managed by your identity provider and cannot be changed here.');
    }

    const cred = await prisma.userCredential.findFirst({ where: { userId: user.sub, kind: 'PASSWORD' } });

    // If a password already exists, the current one must be proven. Accounts
    // without one may set an initial password.
    if (cred) {
      if (!dto.currentPassword || !(await verifyPassword(dto.currentPassword, cred.secret))) {
        throw new UnauthorizedException('Your current password is incorrect.');
      }
    }

    const secret = await hashPassword(dto.newPassword);
    if (cred) await prisma.userCredential.update({ where: { id: cred.id }, data: { secret } });
    else await prisma.userCredential.create({ data: { userId: user.sub, kind: 'PASSWORD', secret } });

    // Changing the password is the standard response to a compromise, so it has
    // to end the attacker's sessions too. Without this a stolen refresh token
    // keeps minting access tokens for its full 30-day lifetime and the
    // remediation achieves nothing. (Same pattern as the license-expiry path.)
    const revoked = await prisma.refreshToken.updateMany({
      where: { userId: user.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.security.emit({
      action: 'account.password_changed',
      severity: 'warn',
      orgId: user.orgId,
      actorUserId: user.sub,
      metadata: { initial: !cred, revokedRefreshTokens: revoked.count },
    });
    return { ok: true };
  }
}

/**
 * Accept an inline data-URL image (the client resizes to a small square) or an
 * http(s) URL; empty clears the avatar. Guards against oversized payloads and
 * non-image/junk schemes so avatarUrl stays render-safe under the CSP
 * (`img-src 'self' data:`).
 */
function normalizeAvatar(value: string | null): string | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  if (v.startsWith('data:image/')) {
    if (v.length > 1_500_000) throw new BadRequestException('Image is too large — please choose a smaller photo.');
    return v;
  }
  if (/^https?:\/\//i.test(v)) return v;
  throw new BadRequestException('Avatar must be an uploaded image or an http(s) URL.');
}
