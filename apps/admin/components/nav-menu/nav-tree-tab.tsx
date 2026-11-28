'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import {
  Banner,
  EmptyState,
  IconButton,
  SkeletonList,
  StatusChip,
  SurfaceCard,
  SurfaceHeader,
} from '@/components/admin-ui';
import { ConfirmModal } from '@/components/modal';
import {
  listNavMenu,
  softDeleteNavMenuItem,
  restoreNavMenuItem,
  type NavMenuAdminItem,
} from '@/lib/nav-api';

interface NavTreeTabProps {
  /** Called when the admin clicks the "+ New" button (B-6 will wire this). */
  onOpenCreate: () => void;
  /** Called when the admin clicks a row's "Edit" button (B-6 will wire this). */
  onOpenEdit: (id: string) => void;

  /** B-7 additions (all optional). */
  onMove?: (id: string, direction: 'up' | 'down') => void;
  busyMove?: boolean;
  /** B-7 reorder error. Distinct from B-5 load/delete/restore errors. */
  treeMoveError?: string | null;
}

type Status =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: NavMenuAdminItem[] };

function labelOf(id: string, status: Status): string {
  if (status.kind !== 'ready') return 'this item';
  const row = status.items.find((r) => r.id === id);
  return row?.label ?? 'this item';
}

export function NavTreeTab({
  onOpenCreate,
  onOpenEdit,
  onMove: onMoveProp,
  busyMove = false,
  treeMoveError = null,
}: NavTreeTabProps) {
  const { data: session } = useSession();
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // B-7: defaulted callbacks for the new Move buttons.
  const onMove = onMoveProp ?? ((_id: string, _direction: 'up' | 'down') => {});

  const load = useCallback(async () => {
    const token = (session as { accessToken?: string } | null)?.accessToken;
    if (!token) return;
    setStatus({ kind: 'loading' });
    try {
      const data = await listNavMenu(token, { includeDeleted });
      setStatus({ kind: 'ready', items: data.items });
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof Error ? e.message : 'Failed to load nav menu',
      });
    }
  }, [session, includeDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    if (status.kind !== 'ready') return null;
    const byParent = new Map<string | null, NavMenuAdminItem[]>();
    for (const row of status.items) {
      const list = byParent.get(row.parentId);
      if (list) list.push(row);
      else byParent.set(row.parentId, [row]);
    }
    return byParent;
  }, [status]);

  const onConfirmDelete = useCallback(async () => {
    const token = (session as { accessToken?: string } | null)?.accessToken;
    const id = confirmDeleteId;
    if (!token || !id) return;
    setBusy(true);
    try {
      await softDeleteNavMenuItem(token, id);
      setConfirmDeleteId(null);
      await load();
    } catch (e) {
      setStatus({
        kind: 'error',
        message: e instanceof Error ? e.message : 'Soft delete failed',
      });
    } finally {
      setBusy(false);
    }
  }, [session, confirmDeleteId, load]);

  const onRestore = useCallback(
    async (id: string) => {
      const token = (session as { accessToken?: string } | null)?.accessToken;
      if (!token) return;
      setBusy(true);
      try {
        await restoreNavMenuItem(token, id);
        await load();
      } catch (e) {
        setStatus({
          kind: 'error',
          message: e instanceof Error ? e.message : 'Restore failed',
        });
      } finally {
        setBusy(false);
      }
    },
    [session, load],
  );

  const toolbarBusy = busy || status.kind === 'loading';

  return (
    <div>
      <Toolbar
        includeDeleted={includeDeleted}
        onToggleIncludeDeleted={setIncludeDeleted}
        onRefresh={() => void load()}
        onNewClick={onOpenCreate}
        busy={toolbarBusy}
      />

      {treeMoveError && <Banner tone="error" message={treeMoveError} />}

      {status.kind === 'error' && (
        <Banner tone="error" message={status.message} />
      )}

      {status.kind === 'loading' && <SkeletonList rows={6} />}

      {status.kind === 'ready' && grouped && (
        <ReadyBody
          items={status.items}
          grouped={grouped}
          onEditClick={onOpenEdit}
          onDeleteClick={setConfirmDeleteId}
          onRestoreClick={(id) => void onRestore(id)}
          onMove={onMove}
          busy={busy}
          busyMove={busyMove}
        />
      )}

      <ConfirmModal
        open={confirmDeleteId !== null}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={onConfirmDelete}
        title="Soft-delete this nav item?"
        message={
          confirmDeleteId
            ? `"${labelOf(confirmDeleteId, status)}" will be hidden from the storefront. You can restore it later from the Tree tab.`
            : ''
        }
        confirmLabel="Soft delete"
        cancelLabel="Cancel"
        tone="danger"
        busy={busy}
      />
    </div>
  );
}

interface ToolbarProps {
  readonly includeDeleted: boolean;
  readonly onToggleIncludeDeleted: (v: boolean) => void;
  readonly onRefresh: () => void;
  readonly onNewClick: () => void;
  readonly busy: boolean;
}

function Toolbar({
  includeDeleted,
  onToggleIncludeDeleted,
  onRefresh,
  onNewClick,
  busy,
}: ToolbarProps) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4">
      <label className="flex items-center gap-2 font-body text-xs uppercase tracking-[0.2em] text-secondary">
        <input
          type="checkbox"
          checked={includeDeleted}
          disabled={busy}
          onChange={(e) => onToggleIncludeDeleted(e.target.checked)}
          className="h-4 w-4"
        />
        Include soft-deleted
      </label>
      <button
        type="button"
        onClick={onRefresh}
        disabled={busy}
        className="font-body text-xs uppercase tracking-[0.2em] text-secondary hover:text-ink disabled:opacity-50"
      >
        Refresh
      </button>
      <button
        type="button"
        onClick={onNewClick}
        disabled
        title="Available in B-6"
        className="ml-auto bg-ink px-4 py-2 font-body text-xs font-semibold uppercase tracking-[0.2em] text-paper opacity-50 cursor-not-allowed"
      >
        + New
      </button>
    </div>
  );
}

interface ReadyBodyProps {
  readonly items: readonly NavMenuAdminItem[];
  readonly grouped: Map<string | null, NavMenuAdminItem[]>;
  readonly onEditClick: (id: string) => void;
  readonly onDeleteClick: (id: string) => void;
  readonly onRestoreClick: (id: string) => void;
  readonly onMove: (id: string, direction: 'up' | 'down') => void;
  readonly busy: boolean;
  readonly busyMove: boolean;
}

function ReadyBody({
  items,
  grouped,
  onEditClick,
  onDeleteClick,
  onRestoreClick,
  onMove,
  busy,
  busyMove,
}: ReadyBodyProps) {
  const activeTopLevel = (grouped.get(null) ?? []).filter(
    (r) => r.deletedAt === null,
  );

  if (activeTopLevel.length === 0) {
    return (
      <EmptyState
        icon="menu"
        label="No nav items yet"
        description="Create your first top-level button to start building the storefront menu."
      />
    );
  }

  return (
    <>
      <SurfaceCard>
        <SurfaceHeader>Tree</SurfaceHeader>
        <ul className="divide-y divide-outline-variant/10">
          {activeTopLevel.map((parent) => (
            <NavRowGroup
              key={parent.id}
              parent={parent}
              children={(grouped.get(parent.id) ?? []).filter(
                (c) => c.deletedAt === null,
              )}
              onEditClick={onEditClick}
              onDeleteClick={onDeleteClick}
              onRestoreClick={onRestoreClick}
              onMove={onMove}
              busy={busy}
              busyMove={busyMove}
            />
          ))}
        </ul>
      </SurfaceCard>

      <DeletedBucket
        items={items}
        onEditClick={onEditClick}
        onDeleteClick={onDeleteClick}
        onRestoreClick={onRestoreClick}
        busy={busy}
      />
    </>
  );
}

interface NavRowGroupProps {
  readonly parent: NavMenuAdminItem;
  readonly children: readonly NavMenuAdminItem[];
  readonly onEditClick: (id: string) => void;
  readonly onDeleteClick: (id: string) => void;
  readonly onRestoreClick: (id: string) => void;
  readonly onMove: (id: string, direction: 'up' | 'down') => void;
  readonly busy: boolean;
  readonly busyMove: boolean;
}

function NavRowGroup({
  parent,
  children,
  onEditClick,
  onDeleteClick,
  onRestoreClick,
  onMove,
  busy,
  busyMove,
}: NavRowGroupProps) {
  return (
    <>
      <NavRow
        item={parent}
        indent={false}
        onEditClick={onEditClick}
        onDeleteClick={onDeleteClick}
        onRestoreClick={onRestoreClick}
        onMove={onMove}
        busy={busy}
        busyMove={busyMove}
      />
      {children.map((c) => (
        <NavRow
          key={c.id}
          item={c}
          indent
          onEditClick={onEditClick}
          onDeleteClick={onDeleteClick}
          onRestoreClick={onRestoreClick}
          onMove={onMove}
          busy={busy}
          busyMove={busyMove}
        />
      ))}
    </>
  );
}

interface NavRowProps {
  readonly item: NavMenuAdminItem;
  readonly indent: boolean;
  readonly onEditClick: (id: string) => void;
  readonly onDeleteClick: (id: string) => void;
  readonly onRestoreClick: (id: string) => void;
  readonly onMove: (id: string, direction: 'up' | 'down') => void;
  readonly busy: boolean;
  readonly busyMove: boolean;
}

function NavRow({
  item,
  indent,
  onEditClick,
  onDeleteClick,
  onRestoreClick,
  onMove,
  busy,
  busyMove,
}: NavRowProps) {
  const isDeleted = item.deletedAt !== null;
  return (
    <li
      className={
        'flex items-center justify-between gap-4 px-6 py-3 ' +
        (indent ? 'pl-12 ' : '') +
        (isDeleted ? 'opacity-60' : '')
      }
    >
      <div className="flex items-center gap-3">
        {indent && (
          <span
            className="material-symbols-outlined text-secondary"
            aria-hidden
          >
            subdirectory_arrow_right
          </span>
        )}
        <div>
          <p className="font-body text-sm text-on-surface">{item.label}</p>
          <p className="font-mono text-[11px] text-secondary">{item.href}</p>
        </div>
        {isDeleted && <StatusChip label="Deleted" tone="warning" />}
        {!isDeleted && !item.isActive && (
          <StatusChip label="Inactive" tone="neutral" />
        )}
      </div>

      <div className="flex items-center gap-1">
        <IconButton
          icon="arrow_upward"
          label="Move up"
          onClick={() => onMove(item.id, 'up')}
        />
        <IconButton
          icon="arrow_downward"
          label="Move down"
          onClick={() => onMove(item.id, 'down')}
        />
        <button
          type="button"
          disabled
          title="Available in B-6"
          onClick={() => onEditClick(item.id)}
          className="flex h-8 items-center gap-1 px-2 font-body text-xs uppercase tracking-[0.2em] text-secondary opacity-50 cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-base" aria-hidden>
            edit
          </span>
          Edit
        </button>
        {isDeleted ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onRestoreClick(item.id)}
            className="flex h-8 items-center gap-1 px-2 font-body text-xs uppercase tracking-[0.2em] text-secondary hover:text-ink"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              restore
            </span>
            Restore
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onDeleteClick(item.id)}
            className="flex h-8 w-8 items-center justify-center text-secondary transition-colors hover:text-primary"
            aria-label="Soft delete"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>
              delete
            </span>
          </button>
        )}
      </div>
    </li>
  );
}

interface DeletedBucketProps {
  readonly items: readonly NavMenuAdminItem[];
  readonly onEditClick: (id: string) => void;
  readonly onDeleteClick: (id: string) => void;
  readonly onRestoreClick: (id: string) => void;
  readonly busy: boolean;
}

function DeletedBucket({
  items,
  onEditClick,
  onDeleteClick,
  onRestoreClick,
  busy,
}: DeletedBucketProps) {
  const deleted = items.filter((r) => r.deletedAt !== null);
  if (deleted.length === 0) return null;
  // Deleted rows render the same NavRow shape but Move is no-op'd.
  return (
    <SurfaceCard className="mt-6">
      <SurfaceHeader>Deleted</SurfaceHeader>
      <ul className="divide-y divide-outline-variant/10">
        {deleted.map((row) => (
          <NavRow
            key={row.id}
            item={row}
            indent={false}
            onEditClick={onEditClick}
            onDeleteClick={onDeleteClick}
            onRestoreClick={onRestoreClick}
            onMove={() => {}}
            busy={busy}
            busyMove={false}
          />
        ))}
      </ul>
    </SurfaceCard>
  );
}
