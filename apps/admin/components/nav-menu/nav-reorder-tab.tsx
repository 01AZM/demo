'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import {
  Banner,
  EmptyState,
  IconButton,
  SkeletonList,
} from '@/components/admin-ui';
import {
  listNavMenu,
  reorderNavMenu,
  type NavMenuAdminItem,
  type ReorderNavMenuInput,
  type ReorderScope,
} from '@/lib/nav-api';

export type ReorderScopeSelection =
  | { kind: 'top' }
  | { kind: 'parent'; parentId: string };

interface NavReorderTabProps {
  readonly refreshKey: number;
  readonly scope: ReorderScopeSelection;
  readonly onChangeScope: (next: ReorderScopeSelection) => void;
  readonly onReordered: () => void;
}

type ListStatus =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: NavMenuAdminItem[] };

function scopeToApiPayload(scope: ReorderScopeSelection): ReorderScope {
  return scope.kind === 'top' ? { top: 'top' } : { parentId: scope.parentId };
}

function scopeToValue(scope: ReorderScopeSelection): string {
  return JSON.stringify(scope);
}

function parseScopeValue(raw: string): ReorderScopeSelection {
  try {
    const obj = JSON.parse(raw) as { kind?: unknown; parentId?: unknown };
    if (obj.kind === 'top') return { kind: 'top' };
    if (obj.kind === 'parent' && typeof obj.parentId === 'string') {
      return { kind: 'parent', parentId: obj.parentId };
    }
  } catch {
    // fall through
  }
  return { kind: 'top' };
}

export function NavReorderTab({
  refreshKey,
  scope,
  onChangeScope,
  onReordered,
}: NavReorderTabProps) {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [listStatus, setListStatus] = useState<ListStatus>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  // Tracks whether the most recent move error was raised by THIS tab
  // (vs the Tree tab). Used so the same error banner is not duplicated.
  const lastMoveErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setListStatus({ kind: 'loading' });
    listNavMenu(token, { includeDeleted: true })
      .then((data) => {
        if (cancelled) return;
        setListStatus({ kind: 'ready', items: data.items });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setListStatus({
          kind: 'error',
          message: e instanceof Error ? e.message : 'Failed to load nav menu',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, refreshKey]);

  const topLevel = useMemo<NavMenuAdminItem[]>(() => {
    if (listStatus.kind !== 'ready') return [];
    return listStatus.items
      .filter((r) => r.parentId === null && r.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }, [listStatus]);

  const list = useMemo<NavMenuAdminItem[]>(() => {
    if (listStatus.kind !== 'ready') return [];
    const filtered =
      scope.kind === 'top'
        ? listStatus.items.filter(
            (r) => r.parentId === null && r.deletedAt === null,
          )
        : listStatus.items.filter(
            (r) =>
              r.parentId === scope.parentId && r.deletedAt === null,
          );
    return filtered.sort(
      (a, b) => a.position - b.position || a.id.localeCompare(b.id),
    );
  }, [listStatus, scope]);

  const onMove = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      if (!token || busy) return;
      const index = list.findIndex((r) => r.id === id);
      if (index === -1) return;
      const swapWith = direction === 'up' ? index - 1 : index + 1;
      // Defensive no-op for first/last (UI matches B-5 pattern of no
      // visible disabled styling on IconButton — but click is a no-op).
      if (swapWith < 0 || swapWith >= list.length) return;

      const next = [...list];
      const a = next[index];
      const b = next[swapWith];
      if (!a || !b) return;
      next[index] = b;
      next[swapWith] = a;
      const orderedIds = next.map((r) => r.id);

      setBusy(true);
      setMoveError(null);
      lastMoveErrorRef.current = null;
      try {
        const input: ReorderNavMenuInput = {
          scope: scopeToApiPayload(scope),
          orderedIds,
        };
        await reorderNavMenu(token, input);
        onReordered();
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Reorder failed';
        lastMoveErrorRef.current = message;
        setMoveError(message);
      } finally {
        setBusy(false);
      }
    },
    [token, busy, list, scope, onReordered],
  );

  // ─── Outer-state guards ─────────────────────────────────────────
  if (listStatus.kind === 'loading') return <SkeletonList rows={4} />;

  if (listStatus.kind === 'error') {
    return (
      <div>
        <Banner tone="error" message={listStatus.message} />
      </div>
    );
  }

  const isEmpty = list.length === 0;

  return (
    <div>
      {moveError && lastMoveErrorRef.current === moveError && (
        <Banner tone="error" message={moveError} />
      )}

      <div className="mb-6 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 font-body text-xs uppercase tracking-[0.2em] text-secondary">
          Scope
          <select
            className="ml-2 min-w-[200px] appearance-none border border-outline-variant/40 bg-surface-container-lowest px-3 py-2 font-body text-sm text-on-surface outline-none transition-colors focus:border-ink disabled:opacity-50"
            value={scopeToValue(scope)}
            disabled={busy}
            onChange={(e) => onChangeScope(parseScopeValue(e.target.value))}
          >
            <option value='{"kind":"top"}'>Top level</option>
            {topLevel.map((p) => (
              <option
                key={p.id}
                value={JSON.stringify({ kind: 'parent', parentId: p.id })}
              >
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isEmpty ? (
        <EmptyState
          icon={scope.kind === 'top' ? 'menu' : 'subdirectory_arrow_right'}
          label={
            scope.kind === 'top'
              ? 'No top-level rows'
              : 'No sub-items'
          }
          description={
            scope.kind === 'top'
              ? 'Create at least one top-level nav button before reordering.'
              : 'This parent has no live sub-items to reorder.'
          }
        />
      ) : (
        <ul className="divide-y divide-outline-variant/10 border border-outline-variant/15 bg-surface-container-lowest">
          {list.map((row) => {
            // First/last boundary checks are handled defensively inside
            // onMove. IconButton has no disabled prop (admin-ui.tsx is
            // frozen), so we don't apply visible disabled styling here.
            return (
              <li
                key={row.id}
                className="flex items-center justify-between gap-4 px-6 py-3"
              >
                <div>
                  <p className="font-body text-sm text-on-surface">{row.label}</p>
                  <p className="font-mono text-[11px] text-secondary">
                    {row.href}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <IconButton
                    icon="arrow_upward"
                    label="Move up"
                    onClick={() => void onMove(row.id, 'up')}
                  />
                  <IconButton
                    icon="arrow_downward"
                    label="Move down"
                    onClick={() => void onMove(row.id, 'down')}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}