/**
 * Localized transactional e-mail bodies (reset / invite / connectivity test).
 *
 * Kept deliberately plain: inline styles only, one accent colour, no external
 * assets — the combination most mail clients render without mangling. Every
 * mail carries both an HTML part and a text fallback, and the action link is
 * always printed in full so a client that strips the button still works. The
 * `fa` copy is right-to-left (the layout flips on `dir`) and uses natural
 * written Persian.
 */

export type MailLocale = 'en' | 'de' | 'fa';

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

/** Narrow any locale string to one we have copy for, defaulting to English. */
export function mailLocale(locale: string | null | undefined): MailLocale {
  const l = (locale ?? '').slice(0, 2).toLowerCase();
  return l === 'de' || l === 'fa' ? l : 'en';
}

const ACCENT = '#0f766e'; // teal — the product accent, used only for the button
const INK = '#0f172a';
const MUTED = '#64748b';

function layout(locale: MailLocale, inner: string): string {
  const rtl = locale === 'fa';
  const dir = rtl ? 'rtl' : 'ltr';
  const align = rtl ? 'right' : 'left';
  return [
    `<!doctype html><html lang="${locale}" dir="${dir}">`,
    '<body style="margin:0;background:#f1f5f9;padding:24px;">',
    `<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;`,
    `padding:32px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;`,
    `color:${INK};text-align:${align};direction:${dir};">`,
    `<div style="font-size:20px;font-weight:700;letter-spacing:-0.01em;margin-bottom:20px;">Asha</div>`,
    inner,
    '</div></body></html>',
  ].join('');
}

function button(href: string, label: string, locale: MailLocale): string {
  const rtl = locale === 'fa';
  return (
    `<div style="text-align:${rtl ? 'right' : 'left'};margin:24px 0;">` +
    `<a href="${href}" style="display:inline-block;background:${ACCENT};color:#ffffff;` +
    `text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px;font-size:15px;">${label}</a>` +
    '</div>'
  );
}

function para(text: string): string {
  return `<p style="font-size:15px;line-height:1.6;margin:0 0 14px;">${text}</p>`;
}

function fallbackLink(href: string, locale: MailLocale): string {
  const label = {
    en: 'Or paste this link into your browser:',
    de: 'Oder füge diesen Link in deinen Browser ein:',
    fa: 'یا این پیوند را در مرورگر خود باز کنید:',
  }[locale];
  return (
    `<p style="font-size:13px;line-height:1.5;color:${MUTED};margin:18px 0 0;">${label}<br>` +
    `<span style="word-break:break-all;color:${ACCENT};">${href}</span></p>`
  );
}

export function passwordResetMail(locale: MailLocale, link: string, expiresInHours: number): RenderedMail {
  const copy = {
    en: {
      subject: 'Reset your Asha password',
      heading: 'Reset your password',
      intro: 'We received a request to reset the password for your Asha account. Click the button below to choose a new one.',
      action: 'Reset password',
      expiry: `This link expires in ${expiresInHours} hour${expiresInHours === 1 ? '' : 's'}.`,
      ignore: "If you didn't request this, you can safely ignore this e-mail — your password stays unchanged.",
    },
    de: {
      subject: 'Asha-Passwort zurücksetzen',
      heading: 'Passwort zurücksetzen',
      intro: 'Es wurde angefordert, das Passwort für dein Asha-Konto zurückzusetzen. Klicke auf den Button, um ein neues zu vergeben.',
      action: 'Passwort zurücksetzen',
      expiry: `Dieser Link ist ${expiresInHours} Stunde${expiresInHours === 1 ? '' : 'n'} gültig.`,
      ignore: 'Wenn du das nicht angefordert hast, ignoriere diese E-Mail einfach — dein Passwort bleibt unverändert.',
    },
    fa: {
      subject: 'بازنشانی گذرواژه‌ی آشا',
      heading: 'بازنشانی گذرواژه',
      intro: 'درخواست بازنشانی گذرواژه‌ی حساب آشای شما دریافت شد. برای انتخاب گذرواژه‌ی تازه روی دکمه‌ی زیر بزنید.',
      action: 'بازنشانی گذرواژه',
      expiry: `این پیوند تا ${expiresInHours} ساعت دیگر معتبر است.`,
      ignore: 'اگر این درخواست از سوی شما نبوده، می‌توانید این ایمیل را نادیده بگیرید؛ گذرواژه‌ی شما بدون تغییر می‌ماند.',
    },
  }[locale];
  const inner =
    `<h1 style="font-size:18px;margin:0 0 14px;">${copy.heading}</h1>` +
    para(copy.intro) +
    button(link, copy.action, locale) +
    para(`<span style="color:${MUTED};font-size:13px;">${copy.expiry}</span>`) +
    para(`<span style="color:${MUTED};font-size:13px;">${copy.ignore}</span>`) +
    fallbackLink(link, locale);
  const text = `${copy.heading}\n\n${copy.intro}\n\n${copy.action}: ${link}\n\n${copy.expiry}\n${copy.ignore}`;
  return { subject: copy.subject, html: layout(locale, inner), text };
}

export function inviteMail(
  locale: MailLocale,
  link: string,
  orgName: string,
  expiresInDays: number,
): RenderedMail {
  const copy = {
    en: {
      subject: `You're invited to ${orgName} on Asha`,
      heading: `Welcome to ${orgName}`,
      intro: `You've been invited to ${orgName} on Asha — a secure workspace you reach from your browser. Set a password to activate your account.`,
      action: 'Set your password',
      expiry: `This invitation expires in ${expiresInDays} day${expiresInDays === 1 ? '' : 's'}.`,
    },
    de: {
      subject: `Einladung zu ${orgName} auf Asha`,
      heading: `Willkommen bei ${orgName}`,
      intro: `Du wurdest zu ${orgName} auf Asha eingeladen — einem sicheren Arbeitsplatz direkt im Browser. Vergib ein Passwort, um dein Konto zu aktivieren.`,
      action: 'Passwort festlegen',
      expiry: `Diese Einladung ist ${expiresInDays} Tag${expiresInDays === 1 ? '' : 'e'} gültig.`,
    },
    fa: {
      subject: `دعوت به ${orgName} در آشا`,
      heading: `به ${orgName} خوش آمدید`,
      intro: `شما به ${orgName} در آشا دعوت شده‌اید؛ یک میزکار امن که از درون مرورگر در دسترس است. برای فعال‌سازی حساب خود یک گذرواژه تعیین کنید.`,
      action: 'تعیین گذرواژه',
      expiry: `این دعوت‌نامه تا ${expiresInDays} روز دیگر معتبر است.`,
    },
  }[locale];
  const inner =
    `<h1 style="font-size:18px;margin:0 0 14px;">${copy.heading}</h1>` +
    para(copy.intro) +
    button(link, copy.action, locale) +
    para(`<span style="color:${MUTED};font-size:13px;">${copy.expiry}</span>`) +
    fallbackLink(link, locale);
  const text = `${copy.heading}\n\n${copy.intro}\n\n${copy.action}: ${link}\n\n${copy.expiry}`;
  return { subject: copy.subject, html: layout(locale, inner), text };
}

export function testMail(locale: MailLocale): RenderedMail {
  const copy = {
    en: {
      subject: 'Asha SMTP test',
      heading: 'SMTP is working',
      body: 'This is a test message from Asha. If you can read it, outbound e-mail is configured correctly.',
    },
    de: {
      subject: 'Asha-SMTP-Test',
      heading: 'SMTP funktioniert',
      body: 'Dies ist eine Testnachricht von Asha. Wenn du sie lesen kannst, ist der E-Mail-Versand korrekt eingerichtet.',
    },
    fa: {
      subject: 'آزمایش SMTP آشا',
      heading: 'SMTP کار می‌کند',
      body: 'این یک پیام آزمایشی از آشاست. اگر آن را می‌بینید، ارسال ایمیل به‌درستی پیکربندی شده است.',
    },
  }[locale];
  const inner = `<h1 style="font-size:18px;margin:0 0 14px;">${copy.heading}</h1>` + para(copy.body);
  return { subject: copy.subject, html: layout(locale, inner), text: `${copy.heading}\n\n${copy.body}` };
}
