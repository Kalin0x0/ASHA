'use client';

import { create } from 'zustand';

interface AppsState {
  open: boolean;
  openApps: () => void;
  closeApps: () => void;
}

/** Open/close state of the app downloads. Mounted once per shell, like the profile dialog. */
export const useAppsDialog = create<AppsState>((set) => ({
  open: false,
  openApps: () => set({ open: true }),
  closeApps: () => set({ open: false }),
}));
