'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface ThumbEntry {
  /** SVG/PNG data URL of the last-session screenshot. */
  dataUrl: string;
  /** ISO timestamp of when the thumbnail was captured. */
  capturedAt: string;
}

interface ThumbnailState {
  thumbs: Record<string, ThumbEntry>;
  setThumb: (workspaceId: string, entry: ThumbEntry) => void;
  clearThumb: (workspaceId: string) => void;
}

/**
 * How many previews to keep. The viewer re-snapshots the live desktop every few
 * seconds and keys each entry by session, so without a cap the map grows one
 * JPEG per session forever and the whole thing is re-serialised to localStorage
 * on every write. That eventually fills the ~5 MB origin quota, after which
 * *every* setItem on this origin throws — the auth-token store included, which
 * surfaces as viewer errors and unexpected sign-outs. The switcher only ever
 * shows a handful of recent previews, so keep that many and drop the rest.
 */
const MAX_THUMBS = 24;

/** Keep only the newest {@link MAX_THUMBS} entries, by capture time. */
function capRecent(thumbs: Record<string, ThumbEntry>): Record<string, ThumbEntry> {
  const entries = Object.entries(thumbs);
  if (entries.length <= MAX_THUMBS) return thumbs;
  entries.sort(([, a], [, b]) => b.capturedAt.localeCompare(a.capturedAt));
  return Object.fromEntries(entries.slice(0, MAX_THUMBS));
}

/**
 * localStorage, but a write that overflows the quota never throws back into the
 * caller — which here is a capture timer or whatever React render triggered it,
 * none of which can handle it. On overflow we drop our own key (freeing the room
 * the previews were hogging) and skip the write; previews are disposable and the
 * in-memory cap already bounds what we try to store. Every method no-ops on the
 * server, so persist hydrates to an empty cache there exactly as the default would.
 */
const guardedStorage = createJSONStorage<ThumbnailState>(() => ({
  getItem: (name: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(name)),
  setItem: (name: string, value: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      try {
        window.localStorage.removeItem(name);
      } catch {
        /* storage disabled entirely (private mode, blocked) — nothing to do */
      }
    }
  },
  removeItem: (name: string) => {
    if (typeof window !== 'undefined') window.localStorage.removeItem(name);
  },
}));

/**
 * Per-browser thumbnail cache. Maps workspaceId → last-session screenshot.
 * Persisted to localStorage so the preview survives reloads.
 * In mock mode it is pre-seeded with SVG placeholders; in live mode the
 * streaming viewer captures a real screenshot when the session terminates.
 */
export const useThumbnails = create<ThumbnailState>()(
  persist(
    (set) => ({
      thumbs: {},
      setThumb: (workspaceId, entry) =>
        set((s) => ({ thumbs: capRecent({ ...s.thumbs, [workspaceId]: entry }) })),
      clearThumb: (workspaceId) =>
        set((s) => {
          const next = { ...s.thumbs };
          delete next[workspaceId];
          return { thumbs: next };
        }),
    }),
    { name: 'asha-workspace-thumbs', storage: guardedStorage },
  ),
);
