'use client';

import { useState, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { useAdminMenuConfig } from '@/lib/admin-menu-config';

export function AdminMenuManager() {
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const {
    groups,
    toggleItem,
    toggleGroup,
    moveItem,
    moveGroup,
    saveToDatabase,
    resetToDefault,
    isSaving,
    hasUnsavedChanges,
  } = useAdminMenuConfig(token);

  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const stats = useMemo(() => {
    let total = 0;
    let enabled = 0;
    for (const g of groups) {
      for (const item of g.items) {
        total++;
        if (item.enabled !== false && g.enabled !== false) enabled++;
      }
    }
    return { total, enabled, disabled: total - enabled };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            item.href.toLowerCase().includes(q) ||
            g.label.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, search]);

  const handleSave = async () => {
    await saveToDatabase();
    setFeedback('Sidebar configuration saved and applied.');
    setTimeout(() => setFeedback(null), 3000);
  };

  const handleReset = async () => {
    if (confirm('Reset all sidebar menu items to default order and visibility?')) {
      await resetToDefault();
      setFeedback('Sidebar reset to default layout.');
      setTimeout(() => setFeedback(null), 3000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-outline-variant/15 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-primary text-2xl" aria-hidden>
              tune
            </span>
            <h3 className="font-headline text-lg font-bold uppercase tracking-wider text-on-surface">
              Admin Sidebar Menu Items
            </h3>
          </div>
          <p className="mt-1 text-xs text-secondary">
            Toggle each menu item ON / OFF to show or hide in the admin sidebar. Reorder items and groups up or down.
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-3">
          {feedback && (
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 bg-emerald-500/10 px-3 py-1.5 rounded-sm">
              {feedback}
            </span>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="border border-outline-variant/30 bg-surface-container-low px-4 py-2 text-xs font-bold uppercase tracking-wider text-secondary hover:bg-surface-container hover:text-on-surface transition-colors"
          >
            Reset Default
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 bg-primary px-6 py-2 text-xs font-bold uppercase tracking-wider text-on-primary hover:opacity-90 transition-opacity disabled:opacity-50 shadow-sm"
          >
            <span className="material-symbols-outlined text-base">save</span>
            {isSaving ? 'Saving…' : hasUnsavedChanges ? 'Save Changes' : 'Saved'}
          </button>
        </div>
      </div>

      {/* Overview pills and search */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 border border-outline-variant/20 bg-surface-container-lowest px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-on-surface">
            <span className="h-2 w-2 rounded-full bg-primary" />
            Total: {stats.total}
          </span>
          <span className="inline-flex items-center gap-1.5 border border-outline-variant/20 bg-surface-container-lowest px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-600">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Active: {stats.enabled}
          </span>
          <span className="inline-flex items-center gap-1.5 border border-outline-variant/20 bg-surface-container-lowest px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-secondary">
            <span className="h-2 w-2 rounded-full bg-secondary/50" />
            Hidden: {stats.disabled}
          </span>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-72">
          <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-secondary">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search admin menus…"
            className="w-full border border-outline-variant/25 bg-surface-container-lowest py-1.5 pl-9 pr-3 text-xs text-on-surface placeholder:text-secondary focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {/* Groups listing */}
      <div className="space-y-6">
        {filteredGroups.map((group, groupIndex) => {
          const isGroupEnabled = group.enabled !== false;
          const groupOriginalIndex = groups.findIndex(
            (g) => g.label.toLowerCase() === group.label.toLowerCase(),
          );

          return (
            <div
              key={group.label}
              className={`rounded-sm border transition-all ${
                isGroupEnabled
                  ? 'border-outline-variant/20 bg-surface-container-lowest'
                  : 'border-outline-variant/15 bg-surface-container-low opacity-60'
              }`}
            >
              {/* Group Header */}
              <div className="flex flex-wrap items-center justify-between border-b border-outline-variant/15 bg-surface-container-low/50 px-5 py-3">
                <div className="flex items-center gap-3">
                  {/* Group Reorder Up/Down */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={groupOriginalIndex === 0}
                      onClick={() => moveGroup(groupOriginalIndex, 'up')}
                      title="Move group up"
                      aria-label={`Move ${group.label} up`}
                      className="flex h-6 w-6 items-center justify-center rounded-sm border border-outline-variant/25 text-secondary hover:bg-surface-container hover:text-on-surface disabled:opacity-30"
                    >
                      <span className="material-symbols-outlined text-sm">keyboard_arrow_up</span>
                    </button>
                    <button
                      type="button"
                      disabled={groupOriginalIndex === groups.length - 1}
                      onClick={() => moveGroup(groupOriginalIndex, 'down')}
                      title="Move group down"
                      aria-label={`Move ${group.label} down`}
                      className="flex h-6 w-6 items-center justify-center rounded-sm border border-outline-variant/25 text-secondary hover:bg-surface-container hover:text-on-surface disabled:opacity-30"
                    >
                      <span className="material-symbols-outlined text-sm">keyboard_arrow_down</span>
                    </button>
                  </div>

                  <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-on-surface">
                    {group.label} Group
                  </span>
                  <span className="text-[10px] text-secondary">
                    ({group.items.filter((i) => i.enabled !== false).length}/{group.items.length} visible)
                  </span>
                </div>

                {/* Group toggle */}
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-secondary">
                    {isGroupEnabled ? 'Group Active' : 'Group Hidden'}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.label)}
                    aria-pressed={isGroupEnabled}
                    title={`Toggle all ${group.label} items`}
                    className={`relative h-5 w-9 rounded-full transition-colors ${
                      isGroupEnabled ? 'bg-primary' : 'bg-surface-container-high'
                    }`}
                  >
                    <div
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        isGroupEnabled ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Items List */}
              <div className="divide-y divide-outline-variant/10">
                {group.items.map((item, itemIndex) => {
                  const isItemEnabled = item.enabled !== false && isGroupEnabled;
                  const isFirst = itemIndex === 0;
                  const isLast = itemIndex === group.items.length - 1;

                  return (
                    <div
                      key={item.href}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 transition-colors ${
                        isItemEnabled
                          ? 'hover:bg-surface-container-low/40'
                          : 'bg-surface-container-low/20 opacity-70'
                      }`}
                    >
                      {/* Left side: Reorder + Icon + Label + Href */}
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Item Reorder Up/Down */}
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={isFirst}
                            onClick={() => moveItem(group.label, itemIndex, 'up')}
                            title="Move item up"
                            aria-label={`Move ${item.label} up`}
                            className="flex h-6 w-6 items-center justify-center rounded-sm border border-outline-variant/25 text-secondary hover:bg-surface-container hover:text-on-surface disabled:opacity-30"
                          >
                            <span className="material-symbols-outlined text-sm">keyboard_arrow_up</span>
                          </button>
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => moveItem(group.label, itemIndex, 'down')}
                            title="Move item down"
                            aria-label={`Move ${item.label} down`}
                            className="flex h-6 w-6 items-center justify-center rounded-sm border border-outline-variant/25 text-secondary hover:bg-surface-container hover:text-on-surface disabled:opacity-30"
                          >
                            <span className="material-symbols-outlined text-sm">keyboard_arrow_down</span>
                          </button>
                        </div>

                        {/* Icon */}
                        <div className="flex h-8 w-8 items-center justify-center rounded-sm border border-outline-variant/20 bg-surface-container-low shrink-0 text-secondary">
                          <span className="material-symbols-outlined text-base">{item.icon}</span>
                        </div>

                        {/* Label & URL */}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-xs font-bold uppercase tracking-wide truncate ${
                                isItemEnabled ? 'text-on-surface' : 'text-secondary'
                              }`}
                            >
                              {item.label}
                            </span>
                            {item.href === '/catalog/nav-menu' && (
                              <span className="text-[9px] uppercase tracking-wider text-primary font-semibold border border-primary/25 px-1 rounded-[2px]">
                                This Page
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-secondary truncate block">
                            {item.href}
                          </span>
                        </div>
                      </div>

                      {/* Right side: Status Pill & Toggle Switch */}
                      <div className="flex items-center gap-4 shrink-0 sm:justify-end">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-sm ${
                            isItemEnabled
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-surface-container-high text-secondary'
                          }`}
                        >
                          {isItemEnabled ? 'ON · Visible' : 'OFF · Hidden'}
                        </span>

                        {/* Toggle switch */}
                        <button
                          type="button"
                          onClick={() => toggleItem(item.href)}
                          aria-pressed={item.enabled !== false}
                          title={`Click to turn ${item.label} ${item.enabled !== false ? 'OFF' : 'ON'}`}
                          className={`relative h-6 w-11 rounded-full transition-colors ${
                            item.enabled !== false ? 'bg-primary' : 'bg-surface-container-high'
                          }`}
                        >
                          <div
                            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                              item.enabled !== false ? 'translate-x-5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
