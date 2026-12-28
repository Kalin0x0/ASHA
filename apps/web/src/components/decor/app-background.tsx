'use client';

import { useEffect, useState } from 'react';
import { backgroundById, DEFAULT_BACKGROUND_ID } from '@/lib/backgrounds';
import { useBackground } from '@/lib/background-store';
import { cn } from '@/lib/utils';

/** Resolve the user's personal wallpaper consistently after hydration. */
export function useWallpaper() {
  const presetId = useBackground((s) => s.presetId);
  const customImageUrl = useBackground((s) => s.customImageUrl);

  // The store rehydrates from localStorage on the client; render the default on
  // the server / first paint to avoid a hydration mismatch, then switch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const preset = backgroundById(mounted ? presetId : DEFAULT_BACKGROUND_ID);
  const custom = mounted ? customImageUrl : null;
  // A photo wallpaper: an explicit custom URL wins, else the preset's bundled src.
  const photoSrc = custom ?? preset.src ?? null;

  const image = photoSrc ? 'url(' + JSON.stringify(photoSrc) + ')' : preset.image;
  return { preset, image, isPhoto: !!photoSrc, isHorizon: !custom && preset.id === 'horizon' };
}

/**
 * App-wide wallpaper — a fixed, full-viewport layer behind ALL content (portal
 * and admin). Reads the user's chosen preset (or custom image) from the
 * background store. Sits at z-0; chrome and opaque cards float above it (they
 * carry `relative z-10`). Photo wallpapers get a theme-aware scrim, bloom
 * presets a theme-aware vignette, so text stays readable in either theme.
 * `dim` (the admin console) pushes the wallpaper further back so data leads.
 */
export function AppBackground({ dim = false }: { dim?: boolean }) {
  const { preset, image, isPhoto, isHorizon } = useWallpaper();
  return (
    <div
      data-horizon={isHorizon}
      className="fixed inset-0 z-0 overflow-hidden bg-background"
      aria-hidden
    >
      {isPhoto ? (
        <>
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: image }} />
          <div
            className={cn('absolute inset-0', dim ? 'wallpaper-scrim-strong' : 'wallpaper-scrim')}
          />
        </>
      ) : (
        <>
          <div
            className="bg-wallpaper absolute inset-0"
            style={{ backgroundImage: preset.image }}
          />
          {preset.grid && <div className="absolute inset-0 bg-grid opacity-50" />}
          <div className="wallpaper-vignette absolute inset-0" />
          {dim && <div className="absolute inset-0 bg-background/45" />}
        </>
      )}
    </div>
  );
}
