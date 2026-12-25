'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { findNavItem } from '@/lib/nav';

export function RouteTitle() {
  const path = usePathname();
  const t = useTranslations('shell.nav');
  useEffect(() => {
    const item = findNavItem(path)?.item;
    const set = () => {
      const heading = document.querySelector('main h1, body h1')?.textContent?.trim();
      const label = heading || (item ? t(`items.${item.key}`) : path.split('/')[1] || t('items.workstation'));
      const title=label+' · ASHA';
      if (label && document.title!==title) document.title=title;
    };
    set();
    const observer = new MutationObserver(() => {
      if (document.querySelector('h1')) {
        set();
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    // Streaming metadata may replace the title after the page has hydrated.
    const head=new MutationObserver(set);
    head.observe(document.head,{childList:true,subtree:true,characterData:true});
    return () => {observer.disconnect(); head.disconnect()};
  }, [path, t]);
  return null;
}
