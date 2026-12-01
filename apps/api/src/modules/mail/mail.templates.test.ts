import { describe, expect, it } from 'vitest';
import { inviteMail, mailLocale, passwordResetMail, testMail } from './mail.templates';

describe('mailLocale', () => {
  it('passes through the three supported locales', () => {
    expect(mailLocale('en')).toBe('en');
    expect(mailLocale('de')).toBe('de');
    expect(mailLocale('fa')).toBe('fa');
  });

  it('takes only the language subtag and defaults the rest to English', () => {
    expect(mailLocale('de-DE')).toBe('de');
    expect(mailLocale('fa-IR')).toBe('fa');
    expect(mailLocale('fr')).toBe('en');
    expect(mailLocale(null)).toBe('en');
    expect(mailLocale(undefined)).toBe('en');
    expect(mailLocale('')).toBe('en');
  });
});

describe('transactional mail bodies', () => {
  const link = 'https://asha.example/reset-password?token=abc123';

  it('embeds the action link in both the button and the plain-text fallback', () => {
    const mail = passwordResetMail('en', link, 1);
    // The link must survive even when a client strips the HTML button.
    expect(mail.html).toContain(link);
    expect(mail.text).toContain(link);
  });

  it('singularises the expiry window', () => {
    expect(passwordResetMail('en', link, 1).html).toContain('1 hour');
    expect(passwordResetMail('en', link, 2).html).toContain('2 hours');
    expect(inviteMail('en', link, 'Acme', 1).html).toContain('1 day');
    expect(inviteMail('en', link, 'Acme', 7).html).toContain('7 days');
  });

  it('names the inviting org in the invite', () => {
    const mail = inviteMail('de', link, 'Naiemi GmbH', 7);
    expect(mail.subject).toContain('Naiemi GmbH');
    expect(mail.html).toContain('Naiemi GmbH');
  });

  it('renders Persian right-to-left with a matching lang', () => {
    const mail = passwordResetMail('fa', link, 1);
    expect(mail.html).toContain('dir="rtl"');
    expect(mail.html).toContain('lang="fa"');
    // A sanity check that the copy is actually Persian, not an English fallback.
    expect(mail.subject).toContain('گذرواژه');
  });

  it('keeps non-Persian locales left-to-right', () => {
    expect(passwordResetMail('en', link, 1).html).toContain('dir="ltr"');
    expect(passwordResetMail('de', link, 1).html).toContain('dir="ltr"');
  });

  it('gives every mail a subject, html and text part', () => {
    for (const mail of [passwordResetMail('en', link, 1), inviteMail('en', link, 'Acme', 7), testMail('en')]) {
      expect(mail.subject.length).toBeGreaterThan(0);
      expect(mail.html).toContain('<html');
      expect(mail.text.length).toBeGreaterThan(0);
    }
  });
});
