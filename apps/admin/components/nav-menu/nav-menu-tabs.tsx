'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import { NavTreeTab } from './nav-tree-tab';
import { AdminMenuManager } from './admin-menu-manager';

export type Tab = 'admin-menu' | 'tree' | 'edit' | 'reorder';
export type EditableTab = 'admin-menu' | 'tree' | 'edit' | 'reorder';

interface NavMenuTabsProps {
  /** B-5 contract. Called when the admin clicks "+ New" in the Tree tab. */
  onOpenCreate?: () => void;
  /** B-5 contract. Called when the admin clicks a row's "Edit" button. */
  onOpenEdit?: (id: string) => void;

  /** B-6 additions (all optional, all additive). */
  editPanel?: ReactNode;
  onSelectEdit?: () => void;
  treeRefreshKey?: number;

  /** Controlled active-tab state. When set, `NavMenuTabs` is fully
   *  controlled and `onActiveChange` is required. */
  controlledActive?: EditableTab;
  onActiveChange?: (key: EditableTab) => void;

  /** B-7 additions (all optional, all additive). */
  reorderPanel?: ReactNode;
  onSelectReorder?: () => void;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  busyMove?: boolean;
  treeMoveError?: string | null;
}

const TABS: readonly { key: Tab; label: string; gate: null }[] = [
  { key: 'admin-menu', label: 'Admin Sidebar Menu', gate: null },
  { key: 'tree', label: 'Storefront Tree', gate: null },
  { key: 'edit', label: 'Storefront Edit', gate: null },
  { key: 'reorder', label: 'Storefront Reorder', gate: null },
];

export function NavMenuTabs(props: NavMenuTabsProps = {}) {
  const [internalActive, setInternalActive] = useState<Tab>('admin-menu');
  const onOpenCreate = props.onOpenCreate ?? (() => {});
  const onOpenEdit = props.onOpenEdit ?? ((_id: string) => {});
  const onSelectEdit = props.onSelectEdit ?? (() => {});
  const onSelectReorder = props.onSelectReorder ?? (() => {});

  const active: Tab = props.controlledActive ?? internalActive;

  const setActive = (key: Tab) => {
    if (props.controlledActive === undefined) {
      setInternalActive(key);
    }
    props.onActiveChange?.(key);
  };

  const selectTab = (key: Tab) => {
    if (key === 'edit') onSelectEdit();
    if (key === 'reorder') onSelectReorder();
    setActive(key);
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label="Nav Menu tabs"
        className="mb-6 flex border-b border-outline-variant/20"
      >
        {TABS.map((t) => {
          const isActive = t.key === active;
          const enabled = true;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              disabled={!enabled}
              onClick={() => enabled && selectTab(t.key)}
              className={
                'px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] ' +
                (isActive
                  ? 'border-b-2 border-primary text-primary font-bold'
                  : 'border-b-2 border-transparent text-secondary hover:text-ink')
              }
            >
              {t.label}
              {!enabled && t.gate && (
                <span className="ml-2 text-[10px] tracking-[0.1em] text-secondary/60">
                  · {t.gate}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {active === 'admin-menu' && <AdminMenuManager />}

      {active === 'tree' && (
        <NavTreeTab
          key={props.treeRefreshKey}
          onOpenCreate={onOpenCreate}
          onOpenEdit={onOpenEdit}
          onMove={props.onMove}
          busyMove={props.busyMove}
          treeMoveError={props.treeMoveError}
        />
      )}
      {active === 'edit' && (
        props.editPanel ?? (
          <div className="rounded-lg border border-dashed border-outline-variant/40 p-6">
            <p className="font-body text-xs uppercase tracking-[0.2em] text-secondary">
              Edit · B-6
            </p>
          </div>
        )
      )}
      {active === 'reorder' && (
        props.reorderPanel ?? (
          <div className="rounded-lg border border-dashed border-outline-variant/40 p-6">
            <p className="font-body text-xs uppercase tracking-[0.2em] text-secondary">
              Reorder · B-7
            </p>
          </div>
        )
      )}
    </div>
  );
}