'use client';

import { useEffect, useState, type CSSProperties } from 'react';

/**
 * How large the viewer's own controls have to be drawn on a touch screen.
 *
 * With "Desktop site" switched on, a phone lays the page out about 980 px wide
 * and shrinks the result until it fits. A 44 px button is then less than half
 * that size under the finger, and every width breakpoint believes it is looking
 * at a laptop. The desktop itself does not mind, it is fitted to the screen
 * either way, but the toolbar, the key bar and the panel have to undo the
 * shrinking and arrange themselves for the width the eye sees.
 */
export interface TouchChrome {
  /** CSS `zoom` that brings the controls back to their intended size. */
  zoom: number;
  /** Not enough width for the whole toolbar: an upright phone. */
  narrow: boolean;
  /** Enough for the buttons, but not for decoration: a phone held sideways. */
  tight: boolean;
  /** The page reaches the edge of the screen, and with it the camera cutout.
   *  Chrome reports the cutout even while it keeps the page clear of it. */
  edgeToEdge: boolean;
}

/** Tailwind's `sm`, which the toolbar goes by where the page is not shrunk. */
const NARROW_WIDTH = 640;
const TIGHT_WIDTH = 1024;

const AS_LAID_OUT: TouchChrome = { zoom: 1, narrow: false, tight: false, edgeToEdge: false };

/** `pageScale` is visualViewport.scale: below 1 only on a page shrunk to fit. */
export function touchChrome(layoutWidth: number, pageScale: number, screenWidth: number): TouchChrome {
  const scale = pageScale > 0 ? Math.min(1, pageScale) : 1;
  const width = layoutWidth * scale;
  return {
    zoom: Math.round(100 / scale) / 100,
    narrow: width < NARROW_WIDTH,
    tight: width < TIGHT_WIDTH,
    edgeToEdge: width > screenWidth - 2,
  };
}

/** For the viewer's root; everything drawn over or around the desktop reads it. */
export function touchChromeStyle({ zoom, edgeToEdge }: TouchChrome): CSSProperties {
  return {
    '--viewer-zoom': zoom,
    '--cutout-left': edgeToEdge ? 'env(safe-area-inset-left, 0px)' : '0px',
    '--cutout-right': edgeToEdge ? 'env(safe-area-inset-right, 0px)' : '0px',
  } as CSSProperties;
}

/** iPhones report the upright size whichever way they are held. */
function screenWidth(): number {
  const { width, height, orientation } = window.screen;
  return orientation?.type.startsWith('landscape') ? Math.max(width, height) : Math.min(width, height);
}

const same = (a: TouchChrome, b: TouchChrome) =>
  a.zoom === b.zoom && a.narrow === b.narrow && a.tight === b.tight && a.edgeToEdge === b.edgeToEdge;

/** Follows the page while the device is turned or goes fullscreen, both of which
 *  can switch the shrinking on and off. Leaves a mouse-driven window alone. */
export function useTouchChrome(touch: boolean): TouchChrome {
  const [chrome, setChrome] = useState(AS_LAID_OUT);

  useEffect(() => {
    if (!touch) return;
    const vv = window.visualViewport;
    const measure = () => {
      const next = touchChrome(document.documentElement.clientWidth, vv?.scale ?? 1, screenWidth());
      setChrome((now) => (same(now, next) ? now : next));
    };
    measure();
    window.addEventListener('resize', measure);
    vv?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      vv?.removeEventListener('resize', measure);
    };
  }, [touch]);

  return chrome;
}
