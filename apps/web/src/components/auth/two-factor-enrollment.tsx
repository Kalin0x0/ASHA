'use client';

import { Check, Copy, Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** "JBSWY3DPEHPK3PXP" → "JBSW Y3DP EHPK 3PXP": far easier to type over by hand. */
export function groupSecret(secret: string): string {
  return secret.replace(/\s+/g, '').match(/.{1,4}/g)?.join(' ') ?? secret;
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      /* clipboard blocked (insecure origin, permissions) — the text stays selectable */
    }
  };
  return { copied, copy };
}

const WELL = 'rounded-lg border border-border-subtle bg-[color-mix(in_srgb,var(--surface-1)_55%,transparent)]';

/**
 * The QR code to scan, and the same key written out for apps — or people — that
 * cannot scan. The key is the whole secret; it is shown once, during setup only.
 */
export function AuthenticatorQr({ qrDataUrl, secret, className }: { qrDataUrl: string; secret: string; className?: string }) {
  const t = useTranslations('auth.twoFactor');
  const { copied, copy } = useCopy();
  return (
    <div className={cn('flex flex-col items-center gap-4 sm:flex-row sm:items-start', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
      <img
        src={qrDataUrl}
        alt={t('qrAlt')}
        width={160}
        height={160}
        className="size-40 shrink-0 rounded-lg border border-border-subtle bg-white p-2"
      />
      <div className="flex w-full min-w-0 flex-1 flex-col gap-2">
        <p className="text-sm text-muted-foreground">{t('manualHint')}</p>
        <code
          dir="ltr"
          className={cn(WELL, 'block select-all break-all px-3 py-2.5 text-center font-mono text-sm tracking-wider sm:text-start')}
        >
          {groupSecret(secret)}
        </code>
        <Button type="button" size="sm" variant="ghost" className="self-center sm:self-start" onClick={() => void copy(secret)}>
          {copied ? <Check className="text-success-400" aria-hidden /> : <Copy aria-hidden />}
          <span aria-live="polite">{copied ? t('copied') : t('copyKey')}</span>
        </Button>
      </div>
    </div>
  );
}

/**
 * The backup codes, shown exactly once. Copy and download are there so they end
 * up somewhere other than this screen; the acknowledgement keeps "Continue" from
 * being the reflex click that loses them.
 */
export function RecoveryCodesPanel({
  codes,
  account,
  doneLabel,
  onDone,
  busy,
}: {
  codes: string[];
  /** Written into the downloaded file so the right account's codes are found later. */
  account?: string;
  doneLabel: string;
  onDone: () => void;
  busy?: boolean;
}) {
  const t = useTranslations('auth.twoFactor');
  const { copied, copy } = useCopy();
  const [saved, setSaved] = useState(false);
  const ackId = useId();

  const download = () => {
    const lines = [t('fileTitle'), ...(account ? [account] : []), new Date().toISOString().slice(0, 10), '', ...codes, ''];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'asha-backup-codes.txt';
    link.click();
    // Some browsers start the download after click() returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="flex flex-col gap-4">
      <ol dir="ltr" className={cn(WELL, 'grid grid-cols-2 gap-x-6 gap-y-2.5 p-4 font-mono text-[15px] tabular-nums tracking-wide')}>
        {codes.map((code) => (
          <li key={code} className="select-all text-center">
            {code}
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-2 gap-2.5">
        <Button type="button" variant="secondary" className="w-full" onClick={() => void copy(codes.join('\n'))}>
          {copied ? <Check className="text-success-400" aria-hidden /> : <Copy aria-hidden />}
          <span aria-live="polite">{copied ? t('copied') : t('copyCodes')}</span>
        </Button>
        <Button type="button" variant="secondary" className="w-full" onClick={download}>
          <Download aria-hidden />
          {t('download')}
        </Button>
      </div>

      <label htmlFor={ackId} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          id={ackId}
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="size-4 shrink-0 accent-gold-500"
        />
        {t('savedConfirm')}
      </label>

      <Button type="button" size="lg" className="h-11 w-full" disabled={!saved} loading={busy} onClick={onDone}>
        {doneLabel}
      </Button>
    </div>
  );
}
