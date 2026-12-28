'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Workspace } from '@/lib/types';

const STORAGE_KEY = 'asha-favorites';

interface FavoritesState {
  /** Ordered list of favorited workspace IDs (order is user-controlled). */
  ids: string[];
  /** Whether the user has ever changed their favorites. An empty list is then their choice. */
  chosen: boolean;
  isFavorite: (id: string) => boolean;
  toggle: (id: string) => void;
  add: (id: string) => void;
  remove: (id: string) => void;
  /** Replace the favorite order — used by drag-to-reorder. */
  reorder: (ids: string[]) => void;
}

/**
 * Per-browser workspace favorites. Persisted to localStorage so a user's
 * starred desktops survive reloads. Backend-agnostic — works in both mock
 * and live modes (favorites are a UI preference, not server state).
 */
export const useFavorites = create<FavoritesState>()(
  persist(
    (set, get) => ({
      ids: [],
      chosen: false,
      isFavorite: (id) => get().ids.includes(id),
      toggle: (id) =>
        set((s) => ({
          ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id],
          chosen: true,
        })),
      add: (id) => set((s) => (s.ids.includes(id) ? s : { ids: [...s.ids, id], chosen: true })),
      remove: (id) => set((s) => ({ ids: s.ids.filter((x) => x !== id), chosen: true })),
      reorder: (ids) => set({ ids, chosen: true }),
    }),
    { name: STORAGE_KEY },
  ),
);

// Every tab keeps its own copy. One that missed a change would write the old
// list back on its next star, and the favorite removed elsewhere would return.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) void useFavorites.persist.rehydrate();
  });
}

// Reordering a filtered shelf must leave every hidden favorite in its original slot.
export function reorderVisible(ids: string[], visible: string[]): string[] {
  const next = new Set(visible);
  let i = 0;
  return ids.map((id) => (next.has(id) ? visible[i++]! : id));
}

/** Resolve favorite IDs to items, preserving the stored (user) order. */
export function orderByFavorites<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return ids.map((id) => byId.get(id)).filter((x): x is T => Boolean(x));
}

/**
 * What the dock shows: the favorites in the user's order, then running
 * workspaces that aren't favorites. Someone who never picked one gets every
 * workspace, so a first visit doesn't start with an empty dock.
 */
export function dockWorkspaces(
  workspaces: Workspace[],
  favorites: { ids: string[]; chosen: boolean },
  runningNames: Set<string>,
): Workspace[] {
  const enabled = workspaces
    .filter((w) => w.enabled)
    .sort((a, b) => a.friendlyName.localeCompare(b.friendlyName));
  const favs = orderByFavorites(enabled, favorites.ids);
  if (!favorites.chosen && favs.length === 0) return enabled;
  return [...favs, ...enabled.filter((w) => !favs.includes(w) && runningNames.has(w.friendlyName))];
}
