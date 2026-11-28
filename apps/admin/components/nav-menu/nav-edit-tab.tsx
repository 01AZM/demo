'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Banner, PrimaryButton, SkeletonList } from '@/components/admin-ui';
import { ConfirmModal } from '@/components/modal';
import {
  createNavMenuItem,
  listNavMenu,
  softDeleteNavMenuItem,
  updateNavMenuItem,
  type NavMenuAdminItem,
  type UpdateNavMenuInput,
} from '@/lib/nav-api';
import { NavMenuForm, type NavMenuFormValue } from './nav-menu-form';
import { assertValidHrefClient } from './nav-menu-href';

export type NavEditTarget =
  | { kind: 'create' }
  | { kind: 'edit'; id: string };

interface NavEditTabProps {
  readonly target: NavEditTarget;
  readonly onCancel: () => void;
  readonly onSaved: () => void;
}

const EMPTY: NavMenuFormValue = {
  parentId: null,
  label: '',
  href: '',
  isActive: true,
};

type ListStatus =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; items: NavMenuAdminItem[] };

export function NavEditTab({ target, onCancel, onSaved }: NavEditTabProps) {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const [listStatus, setListStatus] = useState<ListStatus>({ kind: 'loading' });
  const [value, setValue] = useState<NavMenuFormValue>(EMPTY);
  const originalRef = useRef<NavMenuFormValue>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // ─── Derived values that the callback dep arrays need to reference ────
  // `editingRow` is read by both useCallback closures below, so its
  // declaration must lexically precede them. It is a pure derivation of
  // `listStatus.items` and `target`. When `listStatus.kind !== 'ready'`,
  // we substitute an empty array so `find` returns undefined and
  // `editingRow` becomes `null` — the callbacks' own `if (!editingRow)
  // return;` guards then keep their bodies inert on the loading / error
  // renders.
  const items = listStatus.kind === 'ready' ? listStatus.items : [];
  const editingRow =
    target.kind === 'edit' ? items.find((r) => r.id === target.id) ?? null : null;

  // ─── Hooks that must run on every render (before any early return) ────
  // These two useCallbacks used to live after the outer-state guards, which
  // meant the loading / error / not-found renders skipped them entirely.
  // That made the hook count change as listStatus transitioned from
  // 'loading' to 'ready', producing Minified React error #310. Moving them
  // above the early returns keeps the hook order stable on every render.
  const onSubmit = useCallback(async () => {
    if (!token) return;
    if (!value.label.trim() || !value.href.trim()) return;
    // Client-side href mirror (Phase B §"Validation/security rules" #3 +
    // §"Risks and assumptions" #4). Fail fast before making the API call.
    const hrefErr = assertValidHrefClient(value.href.trim());
    if (hrefErr) {
      setSubmitError(hrefErr);
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      if (target.kind === 'create') {
        await createNavMenuItem(token, {
          parentId: value.parentId,
          label: value.label.trim(),
          href: value.href.trim(),
          isActive: value.isActive,
        });
      } else {
        if (!editingRow) return;
        const o = originalRef.current;
        const patch: UpdateNavMenuInput = {};
        if (value.parentId !== o.parentId) patch.parentId = value.parentId;
        if (value.label !== o.label) patch.label = value.label.trim();
        if (value.href !== o.href) patch.href = value.href.trim();
        if (value.isActive !== o.isActive) patch.isActive = value.isActive;
        await updateNavMenuItem(token, editingRow.id, patch);
      }
      onSaved();
    } catch (e) {
      setBusy(false);
      setSubmitError(e instanceof Error ? e.message : 'Save failed');
    }
  }, [token, target, editingRow, value, onSaved]);

  const onConfirmDelete = useCallback(async () => {
    if (!token || !editingRow) return;
    setBusy(true);
    try {
      await softDeleteNavMenuItem(token, editingRow.id);
      setConfirmDelete(false);
      onSaved();
    } catch (e) {
      setBusy(false);
      setConfirmDelete(false);
      setSubmitError(e instanceof Error ? e.message : 'Soft delete failed');
    }
  }, [token, editingRow, onSaved]);

  // Defensive narrowing guard (unreachable in well-typed callers).
  if (target.kind === 'edit' && typeof target.id !== 'string') {
    return (
      <div>
        <Banner tone="error" message="Invalid edit target." />
        <button
          type="button"
          onClick={onCancel}
          className="mt-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
        >
          Back to Tree
        </button>
      </div>
    );
  }

  // Fetch once on mount. Re-runs only if the host changes the key
  // (i.e. navigates to a different target).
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
  }, [token]);

  // Hydrate the form once the list is ready.
  useEffect(() => {
    if (listStatus.kind !== 'ready') return;
    if (target.kind === 'create') {
      setValue(EMPTY);
      originalRef.current = EMPTY;
      return;
    }
    const row = listStatus.items.find((r) => r.id === target.id);
    if (!row) return; // outer guard surfaces the "no longer exists" case
    const hydrated: NavMenuFormValue = {
      parentId: row.parentId,
      label: row.label,
      href: row.href,
      isActive: row.isActive,
    };
    setValue(hydrated);
    originalRef.current = hydrated;
  }, [listStatus, target]);

  // ─── Outer-state guards (rendered in priority order) ─────────────
  if (listStatus.kind === 'loading') return <SkeletonList rows={4} />;

  if (listStatus.kind === 'error') {
    return (
      <div>
        <Banner tone="error" message={listStatus.message} />
        <button
          type="button"
          onClick={onCancel}
          className="mt-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
        >
          Back to Tree
        </button>
      </div>
    );
  }

  if (target.kind === 'edit' && !editingRow) {
    return (
      <div>
        <Banner tone="error" message="This item no longer exists." />
        <button
          type="button"
          onClick={onCancel}
          className="mt-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-secondary hover:text-on-surface"
        >
          Back to Tree
        </button>
      </div>
    );
  }

  const topLevel = items.filter((r) => r.parentId === null);
  const childCount =
    editingRow
      ? items.filter(
          (r) => r.parentId === editingRow.id && r.deletedAt === null,
        ).length
      : 0;
  const parentLocked = target.kind === 'edit' && childCount > 0;
  const isDeletedItem = editingRow?.deletedAt != null;

  const canSubmit =
    !!token &&
    !busy &&
    value.label.trim().length > 0 &&
    value.href.trim().length > 0;

  return (
    <div>
      {submitError && <Banner tone="error" message={submitError} />}

      <div className="mb-6">
        <p className="font-body text-[10px] font-bold uppercase tracking-[0.25em] text-secondary">
          {target.kind === 'create' ? 'Create nav item' : 'Edit nav item'}
        </p>
        {editingRow && (
          <p className="mt-1 font-mono text-[11px] text-secondary">
            {editingRow.label} · {editingRow.href}
          </p>
        )}
      </div>

      <NavMenuForm
        value={value}
        onChange={setValue}
        topLevel={topLevel}
        parentLocked={parentLocked}
        disabled={busy}
        busy={busy}
      />

      <div className="mt-6 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-secondary transition-colors hover:text-on-surface disabled:opacity-50"
        >
          Cancel
        </button>
        {isDeletedItem ? (
          <Banner
            tone="info"
            message="This item is already soft-deleted. Restore it from the Tree tab to make it active again."
          />
        ) : (
          target.kind === 'edit' && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
              className="px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-[#c62828] transition-colors hover:text-[#a01818] disabled:opacity-50"
            >
              Delete
            </button>
          )
        )}
        <PrimaryButton
          icon="check"
          onClick={() => void onSubmit()}
          disabled={!canSubmit}
          type="button"
        >
          {busy ? 'Saving…' : 'Save'}
        </PrimaryButton>
      </div>

      <ConfirmModal
        open={confirmDelete}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void onConfirmDelete()}
        title="Soft-delete this nav item?"
        message={`"${
          editingRow?.label ?? value.label.trim()
        }" will be hidden from the storefront. You can restore it later from the Tree tab.`}
        confirmLabel="Soft delete"
        cancelLabel="Cancel"
        tone="danger"
        busy={busy}
      />
    </div>
  );
}