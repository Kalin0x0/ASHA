'use client';

import { useEffect, useState } from 'react';
import { reportClientError } from '@/lib/error-report';

/**
 * Last-resort boundary: catches crashes in the root layout itself, so it
 * replaces <html>/<body> and runs OUTSIDE the i18n provider — strings are
 * intentionally plain. The failure is still captured automatically.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [lang,setLang]=useState<'de'|'en'|'fa'>('en');
  const [title,description,reference,retry]={
    en:['Something went wrong','An unexpected error occurred. Please try again.','Reference','Try again'],
    de:['Etwas ist schiefgegangen','Ein unerwarteter Fehler ist aufgetreten. Bitte versuche es erneut.','Referenz','Erneut versuchen'],
    fa:['خطایی رخ داد','یک خطای غیرمنتظره رخ داد. دوباره تلاش کنید.','شناسه','تلاش دوباره'],
  }[lang];
  useEffect(() => {
    const locale=document.cookie.match(/(?:^|; *)asha-locale=(de|en|fa)/)?.[1]??navigator.language.slice(0,2);
    if(locale==='de'||locale==='fa')setLang(locale);
    reportClientError({
      errorName: error.name || 'Error',
      message: error.message || 'Fatal render error',
      stack: error.stack,
      component: 'web',
      severity: 'CRITICAL',
    });
  }, [error]);

  return (
    <html lang={lang} dir={lang==='fa'?'rtl':'ltr'}>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(145deg,#241a44,#0d1020 50%)',
          color: '#faf6ef',
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        }}
      >
        <div style={{ maxWidth: 440, padding: 32, border: '1px solid #343953',borderRadius: 20,background:'#191e32', textAlign: 'center' }}>
          <div
            style={{
              width: 56,
              height: 56,
              margin: '0 auto 20px',
              borderRadius: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(210,104,95,0.1)',
              border: '1px solid rgba(210,104,95,0.3)',
              fontSize: 28,
            }}
          >
            ⚠
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 500, margin: '0 0 8px' }}>{title}</h1>
          <p style={{ fontSize: 14, color: '#c9c2d7', margin: '0 0 16px' }}>
            {description}
          </p>
          {error.digest && (
            <p style={{ fontSize: 12, color: '#a49cba', fontFamily: 'ui-monospace, monospace' }}>
              {reference} · {error.digest}
            </p>
          )}
          <button
            onClick={reset}
            style={{
              marginTop: 20,
              padding: '10px 20px',
              borderRadius: 8,
              border: 'none',
              background: '#6d35d9',
              color: '#ffffff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {retry}
          </button>
        </div>
      </body>
    </html>
  );
}
