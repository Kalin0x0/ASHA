'use client';

import { KeyRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

/**
 * Windows sign-in for a desktop that has no credentials stored in Asha.
 *
 * guacd asks for exactly what is missing (`username`, `domain`, `password`), so
 * the form shows only those fields: one account field that takes `DOMAIN\name`
 * or `name@corp.local`, and the password. What is typed goes to guacd for
 * this one connection and is never saved — each person signs in as themselves.
 */
export function CredentialPrompt({
  requiredArgs,
  onSubmit,
  onCancel,
}: {
  requiredArgs: readonly string[];
  onSubmit: (account: string, password: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('viewer');
  const id = useId();
  const askAccount = requiredArgs.includes('username');
  const askPassword = requiredArgs.includes('password');
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [sending, setSending] = useState(false);
  const ready = (!askAccount || account.trim() !== '') && (!askPassword || password !== '');

  return (
    <Card
      elevation={2}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      className="w-[min(calc(100%-2rem),24rem)] p-6 text-start [zoom:var(--viewer-zoom,1)]"
    >
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready || sending) return;
          setSending(true);
          onSubmit(account, password);
        }}
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/30 bg-gold-500/10 text-gold-300">
            <KeyRound className="size-5" aria-hidden />
          </span>
          <div className="space-y-1">
            <h2 id={`${id}-title`} className="font-display text-lg font-medium">
              {t('connect.credentials.title')}
            </h2>
            <p id={`${id}-desc`} className="text-sm text-muted-foreground text-pretty">
              {t('connect.credentials.description')}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {askAccount && (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-account`}>{t('connect.credentials.account')}</Label>
              <Input
                id={`${id}-account`}
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                autoFocus
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                dir="ltr"
                placeholder="DOMAIN\name"
                aria-describedby={`${id}-hint`}
                disabled={sending}
              />
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {t('connect.credentials.accountHint')}
              </p>
            </div>
          )}
          {askPassword && (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-password`}>{t('connect.credentials.password')}</Label>
              <Input
                id={`${id}-password`}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus={!askAccount}
                autoComplete="off"
                dir="ltr"
                disabled={sending}
              />
            </div>
          )}
        </div>

        <p className="text-xs text-muted-foreground">{t('connect.credentials.notStored')}</p>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={sending}>
            {t('connect.credentials.cancel')}
          </Button>
          <Button type="submit" disabled={!ready} loading={sending}>
            {t('connect.credentials.submit')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
