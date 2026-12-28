'use client';

import { Reorder, useDragControls } from 'framer-motion';
import { ArrowLeft, ArrowRight, GripVertical } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { WorkspaceCard } from '@/components/composite/workspace-card';
import { reorderVisible, useFavorites } from '@/lib/favorites-store';
import type { Workspace } from '@/lib/types';

/**
 * Horizontal shelf of a user's favorite desktops. Cards can be dragged by
 * their grip handle to reorder — the new order persists via the favorites
 * store and propagates everywhere favorites are shown.
 */
export function FavoritesRail({
  items,
  onLaunch,
  launchingId,
  onToggleFavorite,
}: {
  items: Workspace[];
  onLaunch: (id: string) => void;
  launchingId: string | null;
  onToggleFavorite: (id: string) => void;
}) {
  const reorder = useFavorites((s) => s.reorder);

  return (
    <Reorder.Group
      as="div"
      axis="x"
      values={items}
      onReorder={(next: Workspace[]) =>
        reorder(
          reorderVisible(
            useFavorites.getState().ids,
            next.map((w) => w.id),
          ),
        )
      }
      className="flex gap-5 overflow-x-auto pb-2 [scrollbar-width:thin]"
    >
      {items.map((ws, index) => (
        <FavoriteRailItem
          key={ws.id}
          workspace={ws}
          position={index}
          items={items}
          onLaunch={onLaunch}
          launching={launchingId === ws.id}
          onToggleFavorite={onToggleFavorite}
        />
      ))}
    </Reorder.Group>
  );
}

function FavoriteRailItem({
  workspace,
  position,
  items,
  onLaunch,
  launching,
  onToggleFavorite,
}: {
  workspace: Workspace;
  position: number;
  items: Workspace[];
  onLaunch: (id: string) => void;
  launching: boolean;
  onToggleFavorite: (id: string) => void;
}) {
  const controls = useDragControls();
  const ux = useTranslations('common.audit');
  function move(amount: number) {
    const ids = items.map((w) => w.id);
    ids.splice(position, 1);
    ids.splice(position + amount, 0, workspace.id);
    const store = useFavorites.getState();
    store.reorder(reorderVisible(store.ids, ids));
  }

  return (
    <Reorder.Item
      as="div"
      value={workspace}
      dragListener={false}
      dragControls={controls}
      className="group/rail relative w-[min(100%,274px)] shrink-0"
      whileDrag={{ scale: 1.03, zIndex: 30, cursor: 'grabbing' }}
    >
      {items.length > 1 && (
        <div className="shelf-sort">
          <button
            type="button"
            disabled={position === 0}
            aria-label={ux('moveBefore') + ' · ' + workspace.friendlyName}
            onClick={() => move(-1)}
          >
            <ArrowLeft size={14} className="rtl:rotate-180" />
          </button>
          <span
            aria-hidden
            className="cursor-grab touch-none p-1"
            onPointerDown={(e) => controls.start(e)}
          >
            <GripVertical size={14} />
          </span>
          <button
            type="button"
            disabled={position === items.length - 1}
            aria-label={ux('moveAfter') + ' · ' + workspace.friendlyName}
            onClick={() => move(1)}
          >
            <ArrowRight size={14} className="rtl:rotate-180" />
          </button>
        </div>
      )}

      <WorkspaceCard
        workspace={workspace}
        onLaunch={onLaunch}
        launching={launching}
        favorite
        onToggleFavorite={onToggleFavorite}
      />
    </Reorder.Item>
  );
}
