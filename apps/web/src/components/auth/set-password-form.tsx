'use client';

import { ApiError } from '@/lib/api/client';
import { useAudit, Notice } from '@/components/audit-ui';
import { CheckCircle2, CircleAlert, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { acceptInvite, previewEmailToken, resetPassword } from '@/lib/api/endpoints';

const ALERT =
  'flex gap-2.5 rounded-md border border-destructive/45 bg-destructive/10 px-3.5 py-3 text-sm';
const MIN_PASSWORD = 8;

type Status = 'unavailable' | 'checking' | 'ready' | 'invalid' | 'done';

/**
 * Shared "set a password from a mailed link" form for both the reset and invite
 * flows — they differ only in which endpoint redeems the token and in the copy,
 * so one component keyed by `mode` carries both. It validates the token on mount
 * (so an expired link fails before the user types a password) and shows the
 * address the link belongs to, read-only.
 */
export function SetPasswordForm({ mode, token }: { mode: 'reset' | 'invite'; token: string }) {
  const ux = useAudit();
  const t = useTranslations('auth.email');
  const [status, setStatus] = useState<Status>('checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tooShort = password.length > 0 && password.length < MIN_PASSWORD;
  const mismatch = confirm.length > 0 && confirm !== password;
  const [attempt, retry] = useState(0);
  const failure = (err: unknown) =>
    setStatus(
      err instanceof ApiError && [400, 404, 410].includes(err.status) ? 'invalid' : 'unavailable',
    );
  useEffect(() => {
    setStatus('checking');
    let active = true;
    if (!token) {
      setStatus('invalid');
      return;
    }
    previewEmailToken(token)
      .then((r) => {
        if (!active) return;
        const destination = r.kind === 'INVITE' ? 'invite' : 'reset';
        if (destination !== mode) {
          location.replace(
            (destination === 'invite' ? '/accept-invite' : '/reset-password') +
              '?token=' +
              encodeURIComponent(token),
          );
          return;
        }
        setEmail(r.email);
        setStatus('ready');
      })
      .catch((err) => active && failure(err));
    return () => {
      active = false;
    };
  }, [token, mode, attempt]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) {
      setError(t('passwordTooShort'));
      return;
    }
    if (password !== confirm) {
      setError(t('passwordMismatch'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === 'reset') await resetPassword({ token, password });
      else await acceptInvite({ token, password });
      setStatus('done');
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  }

  if (status === 'unavailable')
    return <Notice retry={() => retry((v) => v + 1)}>{ux('errorLink')}</Notice>;
  if (status === 'checking') {
    return (
      <p role="status" className="text-center text-sm text-muted-foreground">
        {t('checking')}
      </p>
    );
  }

  if (status === 'invalid') {
    return (
      <div className="text-center" role="status">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-destructive/40 bg-destructive/10 text-destructive">
          <CircleAlert className="size-6" aria-hidden />
        </span>
        <h1 className="mt-6 font-display text-xl font-semibold">{t('linkInvalidTitle')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {mode === 'reset' ? t('linkInvalidReset') : t('linkInvalidInvite')}
        </p>
        <Button asChild size="lg" className="mt-6 h-11 w-full">
          <Link href={mode === 'reset' ? '/forgot-password' : '/login'}>
            {mode === 'reset' ? t('forgotTitle') : t('goToSignIn')}
          </Link>
        </Button>
      </div>
    );
  }

  if (status === 'done') {
    return (
      <div className="text-center" role="status">
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-success/30 bg-success/10 text-success">
          <CheckCircle2 className="size-6" aria-hidden />
        </span>
        <h1 className="mt-6 font-display text-xl font-semibold">
          {mode === 'reset' ? t('resetDoneTitle') : t('inviteDoneTitle')}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {mode === 'reset' ? t('resetDone') : t('inviteDone')}
        </p>
        <Button asChild size="lg" className="mt-6 h-11 w-full">
          <Link href="/login">{t('goToSignIn')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold tracking-[-0.01em]">
        {mode === 'reset' ? t('resetTitle') : t('inviteTitle')}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {mode === 'reset' ? t('resetIntro') : t('inviteIntro')}
      </p>

      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="account-email">{t('emailLabel')}</Label>
          <Input
            id="account-email"
            type="email"
            value={email}
            dir="ltr"
            readOnly
            disabled
            className="h-11"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="new-password">{t('newPasswordLabel')}</Label>
          <div className="relative">
            <Input
              id="new-password"
              name="new-password"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              aria-describedby="password-guide"
              aria-invalid={tooShort}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              className="h-11 pe-12 text-base sm:text-sm"
              minLength={MIN_PASSWORD}
              required
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? t('hidePassword') : t('showPassword')}
              aria-pressed={show}
              className="ring-gold-focus absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-e-md text-muted-foreground transition-colors hover:text-foreground"
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <p
            id="password-guide"
            className={tooShort ? 'text-xs text-warning' : 'text-xs text-muted-foreground'}
          >
            {t('passwordHint')}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="confirm-password">{t('confirmPasswordLabel')}</Label>
          <Input
            id="confirm-password"
            name="confirm-password"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirm}
            aria-invalid={mismatch}
            aria-describedby={mismatch ? 'password-mismatch' : undefined}
            onChange={(e) => {
              setConfirm(e.target.value);
              setError(null);
            }}
            className="h-11 text-base sm:text-sm"
            required
          />
        </div>

        {mismatch && (
          <p role="status" id="password-mismatch" className="text-sm text-destructive">
            {t('passwordMismatch')}
          </p>
        )}
        {error && !mismatch && (
          <div role="alert" className={ALERT}>
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        <Button type="submit" loading={busy} size="lg" className="h-11 w-full">
          {mode === 'reset' ? t('resetSubmit') : t('inviteSubmit')}
        </Button>
      </form>
    </div>
  );
}
