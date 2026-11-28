'use client';

import { useCallback, useState } from 'react';
import { useSession } from 'next-auth/react';
import { NavMenuTabs } from './nav-menu-tabs';
import { NavEditTab, type NavEditTarget } from './nav-edit-tab';
import {
  NavReorderTab,
  type ReorderScopeSelection,
} from './nav-reorder-tab';
import {
  listNavMenu,
  reorderNavMenu,
  type ReorderNavMenuInput,
  type ReorderScope,
} from '@/lib/nav-api';

type ActiveTab = 'admin-menu' | 'tree' | 'edit' | 'reorder';

function scopeToApiPayload(scope: ReorderScopeSelection): ReorderScope {
  return scope.kind === 'top' ? { top: 'top' } : { parentId: scope.parentId };
}

export function NavMenuPage() {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  // ─── Default to admin-menu management tab ───────────────────────
  const [activeTab, setActiveTab] = useState<ActiveTab>('admin-menu');
  const [target, setTarget] = useState<NavEditTarget>({ kind: 'create' });
  const [refreshTick, setRefreshTick] = useState(0);

  // ─── B-7 additions ──────────────────────────────────────────────
  const [reorderScope, setReorderScope] = useState<ReorderScopeSelection>({
    kind: 'top',
  });
  const [reorderRefreshKey, setReorderRefreshKey] = useState(0);
  const [busyMove, setBusyMove] = useState(false);
  const [treeMoveError, setTreeMoveError] = useState<string | null>(null);

  // ─── B-6 callbacks (unchanged) ──────────────────────────────────
  const onOpenCreate = useCallback(() => {
    setTarget({ kind: 'create' });
    setActiveTab('edit');
  }, []);

  const onOpenEdit = useCallback((id: string) => {
    setTarget({ kind: 'edit', id });
    setActiveTab('edit');
  }, []);

  const onCancel = useCallback(() => {
    setActiveTab('tree');
  }, []);

  const onSaved = useCallback(() => {
    setRefreshTick((t) => t + 1);
    setActiveTab('tree');
  }, []);

  // ─── B-7 callbacks ──────────────────────────────────────────────
  const onReordered = useCallback(() => {
    setRefreshTick((t) => t + 1);
    setReorderRefreshKey((k) => k + 1);
    setActiveTab('tree');
  }, []);

  const onTreeMove = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      if (!token || busyMove) return;
      setBusyMove(true);
      setTreeMoveError(null);
      try {
        const data = await listNavMenu(token, { includeDeleted: true });
        const row = data.items.find((r) => r.id === id);
        if (!row) {
          setTreeMoveError('This item no longer exists.');
          return;
        }

        const parentId = row.parentId;
        const siblings = data.items
          .filter(
            (r) =>
              r.parentId === parentId && r.deletedAt === null,
          )
          .sort(
            (a, b) => a.position - b.position || a.id.localeCompare(b.id),
          );

        const index = siblings.findIndex((r) => r.id === id);
        if (index === -1) return;
        const swapWith = direction === 'up' ? index - 1 : index + 1;
        if (swapWith < 0 || swapWith >= siblings.length) return;

        const next = [...siblings];
        const a = next[index];
        const b = next[swapWith];
        if (!a || !b) return;
        next[index] = b;
        next[swapWith] = a;
        const orderedIds = next.map((r) => r.id);

        const input: ReorderNavMenuInput = {
          scope: scopeToApiPayload(
            parentId === null
              ? { kind: 'top' }
              : { kind: 'parent', parentId },
          ),
          orderedIds,
        };
        await reorderNavMenu(token, input);
        setRefreshTick((t) => t + 1);
        setReorderRefreshKey((k) => k + 1);
      } catch (e) {
        setTreeMoveError(e instanceof Error ? e.message : 'Reorder failed');
      } finally {
        setBusyMove(false);
      }
    },
    [token, busyMove],
  );

  return (
    <NavMenuTabs
      onOpenCreate={onOpenCreate}
      onOpenEdit={onOpenEdit}
      onSelectEdit={() => {
        /* host controls activeTab directly; strip-click is no-op here */
      }}
      controlledActive={activeTab}
      onActiveChange={setActiveTab}
      treeRefreshKey={refreshTick}
      editPanel={
        <NavEditTab
          key={target.kind === 'edit' ? target.id : 'create'}
          target={target}
          onCancel={onCancel}
          onSaved={onSaved}
        />
      }
      onSelectReorder={() => {
        /* host controls activeTab directly; strip-click is no-op here */
      }}
      onMove={onTreeMove}
      busyMove={busyMove}
      treeMoveError={treeMoveError}
      reorderPanel={
        <NavReorderTab
          key={reorderRefreshKey}
          refreshKey={reorderRefreshKey}
          scope={reorderScope}
          onChangeScope={setReorderScope}
          onReordered={onReordered}
        />
      }
    />
  );
}