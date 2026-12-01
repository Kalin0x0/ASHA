import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Env, emailEnabled, emailFrom } from '@asha/config';
import { createTransport, type Transporter } from 'nodemailer';
import { ENV } from '../../common/env.module';
import {
  inviteMail,
  type MailLocale,
  mailLocale,
  passwordResetMail,
  type RenderedMail,
  testMail,
} from './mail.templates';

/**
 * Outbound e-mail over SMTP. The single switch is `emailEnabled(env)` (an SMTP
 * host is configured): when off, every send is a no-op that returns `false`, so
 * callers never have to special-case an unconfigured deployment. The transport
 * is built once, lazily, and reused.
 *
 * The service only ever receives a fully-formed link — it never mints or stores
 * tokens. That keeps the secret (the reset/invite token) in the modules that own
 * it and off this seam entirely.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled(): boolean {
    return emailEnabled(this.env);
  }

  private transport(): Transporter | null {
    if (!this.enabled) return null;
    if (!this.transporter) {
      this.transporter = createTransport({
        host: this.env.SMTP_HOST,
        port: this.env.SMTP_PORT,
        secure: this.env.SMTP_SECURE,
        auth: this.env.SMTP_USER ? { user: this.env.SMTP_USER, pass: this.env.SMTP_PASS } : undefined,
      });
    }
    return this.transporter;
  }

  /**
   * Deliver one message. Returns whether it was handed to the transport — a
   * `false` means mail is disabled, not that delivery failed (a real SMTP error
   * throws). Never throws when disabled, so a flow can call it unconditionally.
   */
  async send(to: string, mail: RenderedMail): Promise<boolean> {
    const t = this.transport();
    if (!t) {
      this.logger.warn(`SMTP disabled — not sending "${mail.subject}" to ${to}`);
      return false;
    }
    await t.sendMail({ from: emailFrom(this.env), to, subject: mail.subject, html: mail.html, text: mail.text });
    this.logger.log(`Sent "${mail.subject}" to ${to}`);
    return true;
  }

  /** Check the SMTP connection/credentials without sending (admin diagnostics). */
  async verifyConnection(): Promise<void> {
    const t = this.transport();
    if (!t) throw new Error('SMTP is not configured (SMTP_HOST is empty).');
    await t.verify();
  }

  sendPasswordReset(to: string, link: string, locale: string | null | undefined, expiresInHours: number) {
    return this.send(to, passwordResetMail(mailLocale(locale), link, expiresInHours));
  }

  sendInvite(to: string, link: string, orgName: string, locale: string | null | undefined, expiresInDays: number) {
    return this.send(to, inviteMail(mailLocale(locale), link, orgName, expiresInDays));
  }

  sendTest(to: string, locale: string | null | undefined) {
    return this.send(to, testMail(mailLocale(locale)));
  }

  /** Expose the locale narrowing so callers log/branch on the resolved value. */
  resolveLocale(locale: string | null | undefined): MailLocale {
    return mailLocale(locale);
  }
}
