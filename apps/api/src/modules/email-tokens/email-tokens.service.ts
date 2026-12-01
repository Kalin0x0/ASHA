import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { type Env } from '@asha/config';
import { hashPassword, hashToken, randomToken } from '@asha/crypto';
import { type EmailTokenKind, prisma, runUnscoped } from '@asha/db';
import { ENV } from '../../common/env.module';
import { MailService } from '../mail/mail.service';

/** Reset links are short-lived; an invite is something an admin sets up ahead. */
const RESET_TTL_HOURS = 1;
const INVITE_TTL_DAYS = 7;

/** What a redeemed token resolves to — the account the link belongs to. */
interface TokenUser {
  id: string;
  orgId: string;
  email: string;
  locale: string;
  status: string;
}

/**
 * Mint, send and redeem the single-use e-mail tokens behind password reset and
 * invite acceptance. Deliberately free of auth/user module dependencies so both
 * AuthController (the public redeem routes) and UsersService (sending an invite)
 * can use it without a circular import.
 *
 * Only the sha256 hash of a token is stored; the plaintext exists only in the
 * mailed link. Redeeming is atomic — the `updateMany … where usedAt IS NULL`
 * guard means two clicks on the same link cannot both set a password.
 */
@Injectable()
export class EmailTokensService {
  private readonly logger = new Logger(EmailTokensService.name);

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly mail: MailService,
  ) {}

  // ── Password reset ──────────────────────────────────────────────────────────

  /**
   * Start a reset. The return value is identical whether or not the address
   * matches an account, so the caller can hand it straight back without leaking
   * which e-mails are registered. Only ACTIVE accounts qualify — an INVITED user
   * has no password yet and belongs on the invite path.
   */
  async requestPasswordReset(email: string, orgSlug?: string): Promise<{ ok: true }> {
    const ok = { ok: true } as const;
    const org = orgSlug ? await prisma.org.findUnique({ where: { slug: orgSlug } }) : null;
    if (orgSlug && !org) return ok;

    // Email is unique per tenant, not globally. Without a slug an address can
    // match more than one tenant; never guess which — skip silently, exactly as
    // login refuses an ambiguous identity.
    const candidates = await runUnscoped(() =>
      prisma.user.findMany({
        where: { email: email.toLowerCase(), status: 'ACTIVE', ...(org ? { orgId: org.id } : {}) },
        select: { id: true, orgId: true, email: true, locale: true, status: true },
        take: 2,
      }),
    );
    if (candidates.length !== 1) return ok;
    const user = candidates[0]!;

    if (!this.mail.enabled) {
      this.logger.warn('Password reset requested but SMTP is disabled — no mail sent');
      return ok;
    }
    const token = await this.mint(user, 'PASSWORD_RESET', hoursFromNow(RESET_TTL_HOURS));
    await this.mail.sendPasswordReset(user.email, this.link('reset-password', token), user.locale, RESET_TTL_HOURS);
    return ok;
  }

  /** Redeem a reset token: set the new password and revoke every live session. */
  async resetPassword(token: string, password: string): Promise<{ ok: true }> {
    const user = await this.redeem(token, 'PASSWORD_RESET');
    await this.setPassword(user.id, password);
    // A reset is also how a user locks out whoever knew the old password, so
    // invalidate outstanding refresh tokens.
    await runUnscoped(() =>
      prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    );
    return { ok: true };
  }

  // ── Invite ───────────────────────────────────────────────────────────────────

  /** Mint and mail an invite for an already-created INVITED account. */
  async sendInvite(user: { id: string; orgId: string; email: string; locale: string }, orgName: string): Promise<boolean> {
    if (!this.mail.enabled) {
      this.logger.warn(`Invite for ${user.email} not sent — SMTP is disabled`);
      return false;
    }
    const token = await this.mint(user, 'INVITE', daysFromNow(INVITE_TTL_DAYS));
    return this.mail.sendInvite(user.email, this.link('accept-invite', token), orgName, user.locale, INVITE_TTL_DAYS);
  }

  /** Redeem an invite: set the first password and activate the account. */
  async acceptInvite(token: string, password: string): Promise<{ ok: true }> {
    const user = await this.redeem(token, 'INVITE');
    await this.setPassword(user.id, password);
    if (user.status !== 'ACTIVE') {
      await runUnscoped(() => prisma.user.update({ where: { id: user.id }, data: { status: 'ACTIVE' } }));
    }
    return { ok: true };
  }

  /** Validate a token without redeeming it, for the page to prefill the address. */
  async preview(token: string): Promise<{ email: string; kind: EmailTokenKind }> {
    const row = await runUnscoped(() =>
      prisma.emailToken.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: { select: { email: true } } },
      }),
    );
    if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('This link is invalid or has expired.');
    }
    return { email: row.user.email, kind: row.kind };
  }

  // ── internals ─────────────────────────────────────────────────────────────────

  private async mint(
    user: { id: string; orgId: string },
    kind: EmailTokenKind,
    expiresAt: Date,
  ): Promise<string> {
    const token = randomToken(32);
    await prisma.emailToken.create({
      data: { orgId: user.orgId, userId: user.id, kind, tokenHash: hashToken(token), expiresAt },
    });
    return token;
  }

  private async redeem(token: string, kind: EmailTokenKind): Promise<TokenUser> {
    const invalid = new BadRequestException('This link is invalid or has expired.');
    const row = await runUnscoped(() =>
      prisma.emailToken.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: { select: { id: true, orgId: true, email: true, locale: true, status: true } } },
      }),
    );
    if (!row || row.kind !== kind || row.usedAt || row.expiresAt.getTime() <= Date.now()) throw invalid;
    // Atomic single-use: only the click that flips usedAt from NULL wins.
    const consumed = await runUnscoped(() =>
      prisma.emailToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } }),
    );
    if (consumed.count !== 1) throw invalid;
    return row.user;
  }

  private async setPassword(userId: string, password: string): Promise<void> {
    const secret = await hashPassword(password);
    const cred = await prisma.userCredential.findFirst({ where: { userId, kind: 'PASSWORD' } });
    if (cred) await prisma.userCredential.update({ where: { id: cred.id }, data: { secret } });
    else await prisma.userCredential.create({ data: { userId, kind: 'PASSWORD', secret } });
  }

  private link(path: string, token: string): string {
    return `${this.env.ASHA_PUBLIC_URL.replace(/\/+$/, '')}/${path}?token=${token}`;
  }
}

function hoursFromNow(h: number): Date {
  return new Date(Date.now() + h * 3_600_000);
}
function daysFromNow(d: number): Date {
  return new Date(Date.now() + d * 86_400_000);
}
