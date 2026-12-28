import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import {
  type ConfirmTotpDto,
  type FinishTwoFactorSetupDto,
  type LoginDto,
  normalizeRecoveryCode,
  RECOVERY_CODE_ALPHABET,
  RECOVERY_CODE_LENGTH,
} from '@asha/contracts';
import { hashToken, randomToken, verifyPassword, seal, unseal } from '@asha/crypto';
import { type Prisma, prisma } from '@asha/db';
import type { Env } from '@asha/config';
import { generateSecret, generateURI, verify as verifyOtp } from 'otplib';
import qrcode from 'qrcode';
import { AuditService } from '../../common/audit.service';
import type { AuthUser } from '../../common/decorators';
import { ENV } from '../../common/env.module';
import { RbacService } from '../../common/rbac.service';

/** A TOTP code is valid for one 30-second step, and that step is what gets spent. */
const TOTP_PERIOD_MS = 30_000;

/**
 * How long after a rotation a second request may still present the same refresh
 * token and be served rather than treated as theft. Two tabs share one token and
 * both refresh when the access token expires, so a few hundred milliseconds of
 * overlap is ordinary traffic, not an attack. Kept short: past this, a token that
 * turns up again really is one the legitimate client should no longer hold.
 */
const REFRESH_RACE_GRACE_MS = 10_000;

/**
 * How long after a rotation its answer may be asked for again. A reload or a
 * dropped line loses the answer after the rotation is done, and the browser has
 * nothing to come back with but the token it just spent. Long enough for a
 * request to time out and the viewer's next keepalive to follow, and no longer:
 * a stolen token is worth as much as the real one until this has passed.
 */
const REFRESH_RETRY_GRACE_MS = 120_000;

/** Backup codes handed out per enrollment; a new set replaces the old one. */
const RECOVERY_CODE_COUNT = 10;

/**
 * Org setting that turns forced enrollment on. Off, two-factor stays a choice
 * in the profile; on, an account without it is walked through setup at its next
 * password sign-in instead of being let in.
 */
const REQUIRE_MFA_KEY = 'security.requireMfa';

/**
 * The token from a "set up two-factor first" rejection. Signed with the access
 * secret but named, so the HTTP guard, the session gateway and the
 * connection-proxy all refuse it as an identity: it is good for the two setup
 * calls and nothing else, and only until it expires.
 */
const MFA_SETUP_TOKEN_TYPE = 'mfa-setup';
const MFA_SETUP_TOKEN_TTL_SEC = 600;

/**
 * A directory (LDAP / Active Directory) that checks a username and password
 * itself and hands back the Asha account it signed in, or null. The
 * auth-providers module registers it at startup; it imports this module, so
 * this one cannot import it back.
 */
export type DirectoryLogin = (orgId: string, username: string, password: string) => Promise<{ id: string } | null>;

const SIGN_IN_INCLUDE = { credentials: true, twoFactorMethods: true } as const;

@Injectable()
export class AuthService {
  private directoryLogin?: DirectoryLogin;

  constructor(
    private readonly jwt: JwtService,
    private readonly rbac: RbacService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  useDirectoryLogin(fn: DirectoryLogin) {
    this.directoryLogin = fn;
  }

  async login(dto: LoginDto, ip?: string, userAgent?: string) {
    const org = dto.orgSlug ? await prisma.org.findUnique({ where: { slug: dto.orgSlug } }) : null;
    if (dto.orgSlug && (!org || org.status !== 'ACTIVE')) throw new UnauthorizedException('Invalid credentials');
    const candidates = await prisma.user.findMany({
      where: { ...(org ? { orgId: org.id } : {}), OR: [{ email: dto.email }, { username: dto.email }] },
      include: SIGN_IN_INCLUDE,
      take: 2,
    });
    // Emails/usernames are unique per tenant, not globally. Never authenticate
    // whichever row findFirst happens to return when the identity is ambiguous.
    const local = candidates.length === 1 ? candidates[0]! : null;
    // A local password decides for its own account. A name with no password
    // here (unknown, or an account a directory created) goes to the directory,
    // which checks the password itself.
    let viaDirectory = !local?.credentials.some((c) => c.kind === 'PASSWORD');
    const user = viaDirectory ? await this.signInThroughDirectory(org?.id, dto.email, dto.password) : local;
    if (!user) throw new UnauthorizedException('Invalid credentials');
    await this.refuseInactive(user);

    if (!viaDirectory) {
      const cred = user.credentials.find((c) => c.kind === 'PASSWORD');
      if (!cred || !(await verifyPassword(dto.password, cred.secret))) {
        // An account linked to a directory entry opens with that password too,
        // as long as the directory means this account and not a namesake.
        const signedIn = user.federatedFrom
          ? await this.signInThroughDirectory(user.orgId, dto.email, dto.password)
          : null;
        if (signedIn?.id !== user.id) throw new UnauthorizedException('Invalid credentials');
        viaDirectory = true;
      }
    }

    return this.finishSignIn(user, dto.totp, ip, userAgent, viaDirectory ? 'ldap' : undefined);
  }

  /**
   * Sign-in through one named directory (POST auth/ldap/:orgId/:id/login). The
   * directory already checked the password; two-factor still applies, exactly
   * as for a local password.
   */
  async finishDirectorySignIn(userId: string, totp: string | undefined, ip?: string, userAgent?: string) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: SIGN_IN_INCLUDE });
    if (!user) throw new UnauthorizedException('Invalid credentials');
    await this.refuseInactive(user);
    return this.finishSignIn(user, totp, ip, userAgent, 'ldap');
  }

  private async signInThroughDirectory(orgId: string | undefined, username: string, password: string) {
    if (!this.directoryLogin) return null;
    // Without an org slug the sign-in page means the primary org, as on the
    // public provider list.
    const resolvedOrgId =
      orgId ??
      (await prisma.org.findFirst({ where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id;
    if (!resolvedOrgId) return null;
    const signedIn = await this.directoryLogin(resolvedOrgId, username, password);
    if (!signedIn) return null;
    return prisma.user.findUnique({ where: { id: signedIn.id }, include: SIGN_IN_INCLUDE });
  }

  private async refuseInactive(user: { id: string; status: string; isSystemAdmin: boolean; deactivatesAt: Date | null }) {
    // Sellable time-limited accounts: reject an expired license just-in-time
    // (before the ≤60s license-reaper tick) and persist the deactivation +
    // revoke any live refresh tokens. Folded into the same generic rejection as a
    // disabled account so it reveals nothing extra to an unauthenticated caller.
    // System admins are exempt (see license-reaper) so a stray expiry can't lock
    // every admin out.
    const licenseExpired = !user.isSystemAdmin && !!user.deactivatesAt && user.deactivatesAt.getTime() <= Date.now();
    if (user.status !== 'ACTIVE' || licenseExpired) {
      if (licenseExpired && user.status === 'ACTIVE') {
        await prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } }).catch(() => undefined);
        await prisma.refreshToken
          .updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } })
          .catch(() => undefined);
      }
      throw new UnauthorizedException('Invalid credentials');
    }
  }

  /** After the password: the second factor (or forced enrollment), then the session. */
  private async finishSignIn(
    user: Prisma.UserGetPayload<{ include: typeof SIGN_IN_INCLUDE }>,
    totp: string | undefined,
    ip?: string,
    userAgent?: string,
    method?: string,
  ) {
    const confirmedTotp = user.twoFactorMethods.find((m) => m.confirmed && m.type === 'TOTP');
    if (confirmedTotp) {
      if (!totp) throw new UnauthorizedException('Two-factor code required');
      const code = totp.trim();

      if (/^\d{6}$/.test(code)) {
        // Cheap rejection of an obvious replay before spending a crypto verify. The
        // binding decision is consumeTotp() below; this read can go stale.
        if (confirmedTotp.lastUsedAt) {
          const windowStart = Math.floor(Date.now() / TOTP_PERIOD_MS) * TOTP_PERIOD_MS;
          if (confirmedTotp.lastUsedAt.getTime() >= windowStart) {
            throw new UnauthorizedException('Two-factor code already used — wait for the next code');
          }
        }

        const result = await verifyOtp({ secret: this.readTotpSecret(confirmedTotp.secret), token: code });
        if (!result.valid) throw new UnauthorizedException('Invalid two-factor code');
        if (!(await this.consumeTotp(confirmedTotp.id))) {
          throw new UnauthorizedException('Two-factor code already used — wait for the next code');
        }
      } else {
        // Anything that is not six digits can only be a backup code. Same answer
        // as a wrong TOTP, so a guess learns nothing about which one it missed.
        if (!(await this.consumeRecoveryCode(user.id, code))) {
          throw new UnauthorizedException('Invalid two-factor code');
        }
        const remaining = await prisma.twoFactorRecoveryCode.count({ where: { userId: user.id, usedAt: null } });
        await this.audit.record({
          orgId: user.orgId,
          actorUserId: user.id,
          action: 'auth.recovery_code_used',
          ip,
          userAgent,
          metadata: { remaining },
        });
      }
    } else if (await this.orgRequiresTwoFactor(user.orgId)) {
      // The password was right, so say so — but hand back only a setup token, not
      // a session. The client walks the user through enrollment with it.
      throw new UnauthorizedException({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Two-factor setup required',
        code: 'TOTP_SETUP_REQUIRED',
        enrollmentToken: await this.signSetupToken(user),
      });
    }

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.id,
      action: 'auth.login',
      ip,
      userAgent,
      ...(method ? { metadata: { method } } : {}),
    });

    const tokens = await this.issueTokens(user);
    return { ...tokens, user: this.publicUser(user) };
  }

  /**
   * Issue a session for an already-authenticated user (federated SSO: SAML /
   * OIDC / LDAP). The caller is responsible for verifying the external identity
   * and provisioning the user; this only records the login and mints tokens.
   */
  async issueSession(
    user: { id: string; orgId: string; email: string; username: string; displayName: string | null; isSystemAdmin: boolean },
    method: string,
    ip?: string,
    userAgent?: string,
  ) {
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.id,
      action: 'auth.login',
      ip,
      userAgent,
      metadata: { method },
    });
    const tokens = await this.issueTokens(user);
    return { ...tokens, user: this.publicUser(user) };
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync(refreshToken, { secret: this.env.JWT_REFRESH_SECRET });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');

    // Replay detection: a token that was already rotated (revoked) is being
    // presented again. The legitimate client holds the *successor* token, so a
    // hit here means the token leaked and an attacker is replaying it. Burn the
    // entire rotation family — both the thief's and the victim's tokens — which
    // forces a fresh login and contains the breach. Unless the successor may
    // never have reached that client: see rotationWentUnanswered.
    const unanswered = !!stored.revokedAt && (await this.rotationWentUnanswered(stored, stored.revokedAt));
    if (stored.revokedAt && !unanswered) {
      await prisma.refreshToken.updateMany({
        where: { family: stored.family, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record({
        orgId: (await prisma.user.findUnique({ where: { id: stored.userId } }))?.orgId ?? 'unknown',
        actorUserId: stored.userId,
        action: 'auth.refresh_replay_detected',
        metadata: { family: stored.family },
      });
      throw new UnauthorizedException('Refresh token reuse detected — all sessions revoked');
    }

    if (stored.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    // Block a refresh once the account's license has expired (JIT, before the
    // reaper), and persist the deactivation so it can't refresh again. Admins exempt.
    const licenseExpired =
      !!user && !user.isSystemAdmin && !!user.deactivatesAt && user.deactivatesAt.getTime() <= Date.now();
    if (!user || user.status !== 'ACTIVE' || licenseExpired) {
      if (user && licenseExpired && user.status === 'ACTIVE') {
        await prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } }).catch(() => undefined);
      }
      throw new UnauthorizedException('User unavailable');
    }

    // Claim the rotation atomically. Reading revokedAt above and writing it here
    // left a gap, and which way it failed depended only on how the interleaving
    // fell: either both callers minted a live successor into one family, or the
    // slower one arrived after the winner's revoke and took the replay branch
    // above — burning the family, signing the user out of every tab, and filing a
    // theft alert that in fact describes ordinary use. The product opens that
    // second tab itself, so this was reachable without an attacker.
    // A repeated request has nothing left to claim: the rotation is done.
    const claimed = unanswered
      ? null
      : await prisma.refreshToken.updateMany({
          where: { id: stored.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });

    if (unanswered) {
      await this.audit.record({
        orgId: user.orgId,
        actorUserId: stored.userId,
        action: 'auth.refresh_retry_graced',
        metadata: { family: stored.family },
      });
    }

    if (claimed?.count === 0) {
      // Somebody rotated this exact token between our read and our write. If the
      // family still holds a live token minted moments ago, that was the other tab:
      // a race, not a theft. Mint alongside it and leave the family standing.
      // Every other path here — logout, password change, licence expiry, a real
      // replay — leaves no live member, and the burn is the right answer.
      const successor = await prisma.refreshToken.findFirst({
        where: { family: stored.family, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      const raced =
        !!successor && Date.now() - successor.createdAt.getTime() <= REFRESH_RACE_GRACE_MS;

      if (!raced) {
        await prisma.refreshToken.updateMany({
          where: { family: stored.family, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await this.audit.record({
          orgId: user.orgId,
          actorUserId: stored.userId,
          action: 'auth.refresh_replay_detected',
          metadata: { family: stored.family, concurrent: true },
        });
        throw new UnauthorizedException('Refresh token reuse detected — all sessions revoked');
      }

      // Recorded under its own action so the replay alert keeps meaning something.
      await this.audit.record({
        orgId: user.orgId,
        actorUserId: stored.userId,
        action: 'auth.refresh_race_graced',
        metadata: { family: stored.family },
      });
    }

    // Carry the rotation family forward so the full chain stays linked.
    return this.issueTokens(user, stored.family);
  }

  /**
   * Whether a spent token may be back because the answer to its rotation got
   * lost. It is, as far as anyone can tell from here, while the rotation is
   * recent and what it handed out has not been used: a client that rotated the
   * successor clearly had it. A sign-out or a password change revokes the
   * successor as well, so neither can be talked back into a live session.
   */
  private async rotationWentUnanswered(
    stored: { userId: string; family: string },
    rotatedAt: Date,
  ): Promise<boolean> {
    if (Date.now() - rotatedAt.getTime() > REFRESH_RETRY_GRACE_MS) return false;
    const since = await prisma.refreshToken.findMany({
      where: { userId: stored.userId, family: stored.family, createdAt: { gte: rotatedAt } },
      select: { revokedAt: true },
    });
    return since.length > 0 && since.every((token) => token.revokedAt === null);
  }

  async logout(userId: string, refreshToken?: string) {
    const presented = refreshToken
      ? await prisma.refreshToken.findFirst({
          where: { userId, tokenHash: hashToken(refreshToken) },
          select: { family: true },
        })
      : null;
    // The whole family, not just this token: signing out with an expired access
    // token renews it on the way, and the token that came of that is not this one.
    if (presented) {
      await prisma.refreshToken.updateMany({
        where: { userId, family: presented.family, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { ok: true };
  }

  async me(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        groups: { include: { group: true } },
        twoFactorMethods: { where: { confirmed: true } },
        twoFactorRecoveryCodes: { where: { usedAt: null }, select: { id: true } },
      },
    });
    if (!user) throw new UnauthorizedException();
    const permissions = [...(await this.rbac.effectivePermissions(userId))];
    return {
      ...this.publicUser(user),
      groups: user.groups.map((g) => g.group.name),
      permissions,
      twoFactor: {
        enabled: user.twoFactorMethods.length > 0,
        recoveryCodesRemaining: user.twoFactorRecoveryCodes.length,
      },
    };
  }

  /** Step 1: Generate a new TOTP secret and return the OTP URI + QR code data URL. */
  async enrollTotp(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    await this.assertNoConfirmedTotp(userId);
    return this.createPendingTotp(user);
  }

  /** Step 2: Verify the first code, mark the method confirmed, hand out backup codes. */
  async confirmTotp(userId: string, dto: ConfirmTotpDto, orgId?: string) {
    const method = await this.verifyPendingTotp(userId, dto.methodId, dto.code);

    // Mark confirmed but do NOT stamp lastUsedAt here: that field tracks login
    // replay, and setting it at enrollment would make the very first login in the
    // same 30s window fail the "code already used" replay check.
    await this.claimPendingTotp(method.id);
    const recoveryCodes = await this.issueRecoveryCodes(userId);
    await this.audit.record({ orgId, actorUserId: userId, action: 'auth.totp_enabled' });
    return { ok: true, recoveryCodes };
  }

  /**
   * Self-service removal is gone: a stolen session plus one shoulder-surfed code
   * was enough to strip the second factor off an account. Turning it off is now
   * an administrator's reset (POST /users/:id/2fa/reset). The route stays so an
   * older client gets a clear refusal instead of a 404.
   */
  disableTotp(): never {
    throw new ForbiddenException('Only an administrator can turn off two-factor authentication');
  }

  /**
   * Replace the backup codes. Proving the authenticator is still at hand comes
   * first. A wrong code is a 400, not a 401: the session is fine, and a 401 would
   * send the client off to refresh its tokens and replay the same wrong code.
   */
  async regenerateRecoveryCodes(userId: string, code: string, orgId?: string) {
    const method = await prisma.twoFactorMethod.findFirst({ where: { userId, type: 'TOTP', confirmed: true } });
    if (!method) throw new BadRequestException('No confirmed TOTP method enrolled');
    const result = await verifyOtp({ secret: this.readTotpSecret(method.secret), token: code });
    if (!result.valid) throw new BadRequestException('Invalid two-factor code');
    if (!(await this.consumeTotp(method.id))) {
      throw new BadRequestException('Two-factor code already used — wait for the next code');
    }
    const recoveryCodes = await this.issueRecoveryCodes(userId);
    await this.audit.record({ orgId, actorUserId: userId, action: 'auth.recovery_codes_regenerated' });
    return { recoveryCodes };
  }

  /** Forced enrollment, step 1: the setup token from the login rejection buys a QR code. */
  async startTwoFactorSetup(enrollmentToken: string) {
    const user = await this.readSetupToken(enrollmentToken);
    await this.assertNoConfirmedTotp(user.id);
    return this.createPendingTotp(user);
  }

  /**
   * Forced enrollment, step 2: the first code confirms the method and signs the
   * user in. That code is the second factor of this very login, so its window is
   * spent like any other sign-in.
   */
  async finishTwoFactorSetup(dto: FinishTwoFactorSetupDto, ip?: string, userAgent?: string) {
    const user = await this.readSetupToken(dto.enrollmentToken);
    const method = await this.verifyPendingTotp(user.id, dto.methodId, dto.code);

    await this.claimPendingTotp(method.id);
    await this.consumeTotp(method.id);
    const recoveryCodes = await this.issueRecoveryCodes(user.id);
    await this.audit.record({ orgId: user.orgId, actorUserId: user.id, action: 'auth.totp_enabled', ip, userAgent });

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.record({
      orgId: user.orgId,
      actorUserId: user.id,
      action: 'auth.login',
      ip,
      userAgent,
      metadata: { method: 'password+totp-setup' },
    });
    const tokens = await this.issueTokens(user);
    return { ...tokens, user: this.publicUser(user), recoveryCodes };
  }

  /**
   * Issue a short-lived access token that acts AS the target user (system-admin
   * only, same org). The token carries an RFC-8693 `act` claim naming the real
   * admin for the audit trail, is capped at 30 min, and gets NO refresh token —
   * so impersonation cannot be silently extended; it simply expires.
   */
  async impersonate(actor: AuthUser, targetUserId: string) {
    if (!actor.isSystemAdmin) throw new ForbiddenException('Only a system admin can impersonate users');
    if (targetUserId === actor.sub) throw new BadRequestException('You cannot impersonate yourself');
    const target = await prisma.user.findFirst({ where: { id: targetUserId, orgId: actor.orgId } });
    if (!target) throw new NotFoundException('User not found');

    const ttl = Math.min(this.env.JWT_ACCESS_TTL, 1800);
    const accessToken = await this.jwt.signAsync(
      {
        sub: target.id,
        orgId: target.orgId,
        email: target.email,
        isSystemAdmin: target.isSystemAdmin,
        act: { sub: actor.sub, email: actor.email },
      },
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: ttl },
    );
    await this.audit.record({
      orgId: actor.orgId,
      actorUserId: actor.sub,
      action: 'user.impersonate',
      targetType: 'User',
      targetId: target.id,
      metadata: { targetEmail: target.email },
    });
    return { accessToken, expiresIn: ttl, tokenType: 'Bearer', user: this.publicUser(target) };
  }

  /**
   * Step-up authentication (C4): re-verify a fresh TOTP code and mint a
   * short-lived elevated token (`acr: 'step-up'`) for sensitive operations.
   */
  async stepUp(user: AuthUser, totp: string) {
    const method = await prisma.twoFactorMethod.findFirst({
      where: { userId: user.sub, type: 'TOTP', confirmed: true },
    });
    if (!method) throw new BadRequestException('No confirmed TOTP method enrolled');
    const result = await verifyOtp({ secret: this.readTotpSecret(method.secret), token: totp });
    if (!result.valid) throw new UnauthorizedException('Invalid two-factor code');
    // Step-up spends the code like a login does. Without this, a code seen once —
    // over the operator's shoulder, or in a login this account already completed —
    // stayed good for the rest of its window and could be replayed for an elevated
    // token as often as the attacker liked.
    if (!(await this.consumeTotp(method.id))) {
      throw new UnauthorizedException('Two-factor code already used — wait for the next code');
    }
    const ttl = Math.min(this.env.JWT_ACCESS_TTL, 300);
    const accessToken = await this.jwt.signAsync(
      { sub: user.sub, orgId: user.orgId, email: user.email, isSystemAdmin: user.isSystemAdmin, acr: 'step-up' },
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: ttl },
    );
    return { accessToken, expiresIn: ttl, tokenType: 'Bearer', acr: 'step-up' };
  }

  /**
   * Mint an access/refresh pair. On a fresh login `family` is omitted and a new
   * rotation family is created; on refresh the caller passes the existing family
   * so the chain stays linked and replay detection can burn it as a unit.
   */
  private async issueTokens(
    user: { id: string; orgId: string; email: string; isSystemAdmin: boolean },
    family: string = randomToken(8),
  ) {
    const payload = {
      sub: user.id,
      orgId: user.orgId,
      email: user.email,
      isSystemAdmin: user.isSystemAdmin,
      // Which sign-in this belongs to. The connection-proxy passes it on with an
      // open desktop, so that ending the sign-in also ends the desktop's claim to
      // be in use (see SessionReaperService.stillOpen).
      sid: family,
    };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.env.JWT_ACCESS_SECRET,
      expiresIn: this.env.JWT_ACCESS_TTL,
    });
    // A unique jti guarantees every refresh token is a distinct JWT. Without it
    // the payload is just { sub } + second-granularity iat/exp, so two tokens
    // minted for the same user within the same second are byte-identical → same
    // tokenHash → a unique-constraint 500 on create (hit by multi-tab sessions
    // and concurrent 401→refresh retries).
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, jti: randomToken(16) },
      { secret: this.env.JWT_REFRESH_SECRET, expiresIn: this.env.JWT_REFRESH_TTL },
    );
    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        family,
        expiresAt: new Date(Date.now() + this.env.JWT_REFRESH_TTL * 1000),
      },
    });
    return { accessToken, refreshToken, expiresIn: this.env.JWT_ACCESS_TTL, tokenType: 'Bearer' };
  }

  /**
   * Spend the current TOTP window for one method, atomically. Returns false when
   * somebody else already spent it.
   *
   * A code is only as good as its 30-second step, so the step is the thing that
   * has to be consumed exactly once. Reading lastUsedAt, verifying, then writing
   * it back left a gap wide enough for two requests carrying the same six digits:
   * both read the previous window, both verified, both wrote, and both were let
   * in. Moving the precondition into the WHERE clause makes the database the
   * arbiter — the row only advances into this window for the caller whose
   * condition still holds, and Prisma reports whether that was us.
   *
   * Call this only after verifyOtp has succeeded: claiming the window first would
   * let anyone burn a victim's code with six random digits.
   */
  private async consumeTotp(methodId: string, now: number = Date.now()): Promise<boolean> {
    const windowStart = new Date(Math.floor(now / TOTP_PERIOD_MS) * TOTP_PERIOD_MS);
    const claimed = await prisma.twoFactorMethod.updateMany({
      where: { id: methodId, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: windowStart } }] },
      data: { lastUsedAt: new Date(now) },
    });
    return claimed.count === 1;
  }

  /**
   * Spend one backup code, atomically. Same shape as consumeTotp: the condition
   * lives in the WHERE clause, so two requests carrying the same code cannot
   * both get in.
   */
  private async consumeRecoveryCode(userId: string, input: string): Promise<boolean> {
    const code = normalizeRecoveryCode(input);
    if (!code) return false;
    const claimed = await prisma.twoFactorRecoveryCode.updateMany({
      where: { userId, codeHash: hashToken(code), usedAt: null },
      data: { usedAt: new Date() },
    });
    return claimed.count === 1;
  }

  /** A fresh set of backup codes; the previous set, used or not, stops working. */
  private async issueRecoveryCodes(userId: string): Promise<string[]> {
    const codes = new Set<string>();
    while (codes.size < RECOVERY_CODE_COUNT) codes.add(generateRecoveryCode());
    await prisma.$transaction([
      prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
      prisma.twoFactorRecoveryCode.createMany({
        data: [...codes].map((code) => ({ userId, codeHash: hashToken(code) })),
      }),
    ]);
    return [...codes].map((code) => `${code.slice(0, 5)}-${code.slice(5)}`);
  }

  private async createPendingTotp(user: { id: string; email: string }) {
    // One pending enrollment at a time: a QR code from an abandoned attempt must
    // not stay confirmable next to the new one.
    await prisma.twoFactorMethod.deleteMany({ where: { userId: user.id, type: 'TOTP', confirmed: false } });

    const secret = generateSecret();
    const otpUri = generateURI({ issuer: 'Asha', label: user.email, secret });
    const qrDataUrl = await qrcode.toDataURL(otpUri);

    const method = await prisma.twoFactorMethod.create({
      data: {
        userId: user.id,
        type: 'TOTP',
        label: 'Authenticator app',
        secret: `sealed:v1:${seal(secret, this.env.SECRET_SEAL_KEY)}`,
        confirmed: false,
      },
    });

    // The key itself goes back once, for authenticator apps that cannot scan.
    return { methodId: method.id, otpUri, qrDataUrl, secret };
  }

  private async verifyPendingTotp(userId: string, methodId: string, code: string) {
    await this.assertNoConfirmedTotp(userId);
    const method = await prisma.twoFactorMethod.findFirst({
      where: { id: methodId, userId, type: 'TOTP', confirmed: false },
    });
    if (!method) throw new NotFoundException('Pending TOTP enrollment not found');

    const result = await verifyOtp({ secret: this.readTotpSecret(method.secret), token: code });
    if (!result.valid) throw new BadRequestException('Invalid TOTP code');
    return method;
  }

  /**
   * Confirm a pending method, once. Two requests carrying the same first code
   * (a double submit, two tabs) would otherwise both confirm it and both hand out
   * backup codes — and the second set silently voids the first one on screen.
   */
  private async claimPendingTotp(methodId: string) {
    const claimed = await prisma.twoFactorMethod.updateMany({
      where: { id: methodId, confirmed: false },
      data: { confirmed: true },
    });
    if (claimed.count !== 1) throw new NotFoundException('Pending TOTP enrollment not found');
  }

  /** Swapping the authenticator goes through an admin reset, never over the top of a live one. */
  private async assertNoConfirmedTotp(userId: string) {
    const existing = await prisma.twoFactorMethod.findFirst({
      where: { userId, type: 'TOTP', confirmed: true },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException('Two-factor authentication is already on — an administrator can reset it');
    }
  }

  private async orgRequiresTwoFactor(orgId: string): Promise<boolean> {
    const row = await prisma.setting.findUnique({
      where: { scope_orgId_zoneId_key: { scope: 'ORG', orgId, zoneId: '', key: REQUIRE_MFA_KEY } },
      select: { valueJson: true },
    });
    // The raw settings editor has stored booleans as text before; take both.
    return row?.valueJson === true || row?.valueJson === 'true';
  }

  private signSetupToken(user: { id: string; orgId: string }) {
    return this.jwt.signAsync(
      { sub: user.id, orgId: user.orgId, typ: MFA_SETUP_TOKEN_TYPE },
      { secret: this.env.JWT_ACCESS_SECRET, expiresIn: MFA_SETUP_TOKEN_TTL_SEC },
    );
  }

  private async readSetupToken(token: string) {
    let payload: { sub?: string; typ?: string };
    try {
      payload = await this.jwt.verifyAsync(token, { secret: this.env.JWT_ACCESS_SECRET });
    } catch {
      throw new UnauthorizedException('Two-factor setup expired — sign in again');
    }
    // An access token verifies under the same secret; only a setup token counts here.
    if (payload.typ !== MFA_SETUP_TOKEN_TYPE || !payload.sub) {
      throw new UnauthorizedException('Two-factor setup expired — sign in again');
    }
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    const licenseExpired =
      !!user && !user.isSystemAdmin && !!user.deactivatesAt && user.deactivatesAt.getTime() <= Date.now();
    if (!user || user.status !== 'ACTIVE' || licenseExpired) throw new UnauthorizedException('Invalid credentials');
    return user;
  }

  private readTotpSecret(stored: string): string {
    // Explicit version marker: a corrupted encrypted secret must fail closed.
    // Unmarked legacy base32 secrets remain readable until re-enrollment.
    return stored.startsWith('sealed:v1:')
      ? unseal(stored.slice('sealed:v1:'.length), this.env.SECRET_SEAL_KEY)
      : stored;
  }

  private publicUser(user: {
    id: string;
    email: string;
    username: string;
    displayName: string | null;
    orgId: string;
    isSystemAdmin: boolean;
    avatarUrl?: string | null;
    locale?: string;
  }) {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      orgId: user.orgId,
      isSystemAdmin: user.isSystemAdmin,
      avatarUrl: user.avatarUrl ?? null,
      locale: user.locale ?? 'en',
    };
  }
}

function generateRecoveryCode(): string {
  let code = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) {
    code += RECOVERY_CODE_ALPHABET[randomInt(RECOVERY_CODE_ALPHABET.length)];
  }
  return code;
}
