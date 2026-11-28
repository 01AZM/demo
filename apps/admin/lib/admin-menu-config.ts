'use client';

import { useState, useEffect, useCallback } from 'react';
import { adminFetch } from './api';

export interface AdminNavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: string;
  enabled: boolean;
}

export interface AdminNavGroup {
  readonly label: string;
  items: AdminNavItem[];
  enabled?: boolean;
}

export const DEFAULT_ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    label: 'Atelier',
    enabled: true,
    items: [{ href: '/', label: 'Dashboard', icon: 'dashboard', enabled: true }],
  },
  {
    label: 'Catalog',
    enabled: true,
    items: [
      { href: '/products', label: 'Products', icon: 'inventory_2', enabled: true },
      { href: '/catalog/categories', label: 'Categories', icon: 'category', enabled: true },
      { href: '/catalog/collections', label: 'Collections', icon: 'collections_bookmark', enabled: true },
      { href: '/catalog/bundles', label: 'Bundles', icon: 'widgets', enabled: true },
      { href: '/catalog/storefront-ordering', label: 'Storefront Ordering', icon: 'view_list', enabled: true },
      { href: '/catalog/nav-menu', label: 'Nav Menu', icon: 'menu', enabled: true },
    ],
  },
  {
    label: 'Sales',
    enabled: true,
    items: [
      { href: '/orders', label: 'Orders', icon: 'shopping_cart', enabled: true },
      { href: '/returns', label: 'Returns', icon: 'assignment_return', enabled: true },
      { href: '/discounts', label: 'Discounts', icon: 'sell', enabled: true },
      { href: '/pos', label: 'Point of Sale', icon: 'point_of_sale', enabled: true },
    ],
  },
  {
    label: 'Inventory',
    enabled: true,
    items: [{ href: '/inventory', label: 'Stock', icon: 'warehouse', enabled: true }],
  },
  {
    label: 'Content',
    enabled: true,
    items: [
      { href: '/cms',              label: 'Section Rearrange', icon: 'space_dashboard', enabled: true },
      { href: '/cms/media',        label: 'Live Media',        icon: 'auto_awesome',     enabled: true },
      { href: '/cms/home-banners', label: 'Home Banners',      icon: 'view_carousel',   enabled: true },
      { href: '/cms/banners',      label: 'Promo Banners',     icon: 'campaign',        enabled: true },
    ],
  },
  {
    label: 'Marketing',
    enabled: true,
    items: [
      { href: '/marketing/campaigns', label: 'Campaigns', icon: 'campaign',  enabled: true },
      { href: '/reviews',             label: 'Reviews',   icon: 'rate_review', enabled: true },
      { href: '/affiliates',          label: 'Affiliates', icon: 'handshake',  enabled: true },
      { href: '/marketing/facebook',  label: 'Facebook',  icon: 'hub',        enabled: true },
    ],
  },
  {
    label: 'Chat Bot',
    enabled: true,
    items: [
      { href: '/inbox',            label: 'Inbox',        icon: 'inbox',      enabled: true },
      { href: '/bot/synonyms',     label: 'Synonyms',     icon: 'spellcheck', enabled: true },
      { href: '/bot/unrecognized', label: 'Unrecognized', icon: 'help',       enabled: true },
    ],
  },
  {
    label: 'Customers',
    enabled: true,
    items: [{ href: '/customers', label: 'Customers', icon: 'group', enabled: true }],
  },
  {
    label: 'Design',
    enabled: true,
    items: [{ href: '/design', label: 'Homepage', icon: 'dashboard_customize', enabled: true }],
  },
  {
    label: 'Logistics',
    enabled: true,
    items: [{ href: '/courier', label: 'Courier', icon: 'local_shipping', enabled: true }],
  },
  {
    label: 'Finance',
    enabled: true,
    items: [
      { href: '/accounting', label: 'Accounting', icon: 'account_balance', enabled: true },
      { href: '/analytics',  label: 'Analytics',  icon: 'analytics',       enabled: true },
    ],
  },
  {
    label: 'System',
    enabled: true,
    items: [
      { href: '/system/cs-roles',   label: 'CS Role Management', icon: 'manage_accounts',       enabled: true },
      { href: '/system/theme',      label: 'Theme',              icon: 'palette',               enabled: true },
      { href: '/system/users',      label: 'Admin Users',        icon: 'admin_panel_settings',  enabled: true },
      { href: '/system/languages',  label: 'Languages',          icon: 'translate',             enabled: true },
      { href: '/system/currencies', label: 'Currencies',         icon: 'currency_exchange',     enabled: true },
      { href: '/system/audit-log',  label: 'Audit Log',          icon: 'history',               enabled: true },
      { href: '/settings',          label: 'Settings',           icon: 'settings',              enabled: true },
    ],
  },
];

export const ADMIN_MENU_STORAGE_KEY = 'denimisia:admin_menu_config_v2';
export const ADMIN_MENU_UPDATED_EVENT = 'denimisia:admin-menu-updated';

/**
 * Merge saved configuration with default groups so newly added features/pages
 * in codebase are never accidentally lost if someone has an older config.
 */
export function mergeWithDefaultGroups(raw: unknown): AdminNavGroup[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_ADMIN_NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.map((i) => ({ ...i })),
    }));
  }

  const rawGroups = raw as Array<{ label?: string; enabled?: boolean; items?: Array<Partial<AdminNavItem>> }>;
  const defaultGroupsMap = new Map<string, AdminNavGroup>();
  for (const dg of DEFAULT_ADMIN_NAV_GROUPS) {
    defaultGroupsMap.set(dg.label.toLowerCase(), dg);
  }

  const merged: AdminNavGroup[] = [];

  // 1. Process groups from saved config in order
  for (const rg of rawGroups) {
    if (!rg.label) continue;
    const defaultGroup = defaultGroupsMap.get(rg.label.toLowerCase());
    if (!defaultGroup) continue;

    const defaultItemsMap = new Map<string, AdminNavItem>();
    for (const item of defaultGroup.items) {
      defaultItemsMap.set(item.href, item);
    }

    const items: AdminNavItem[] = [];
    if (Array.isArray(rg.items)) {
      for (const ri of rg.items) {
        if (!ri.href) continue;
        const defaultItem = defaultItemsMap.get(ri.href);
        if (defaultItem) {
          items.push({
            ...defaultItem,
            enabled: ri.enabled !== false,
          });
          defaultItemsMap.delete(ri.href);
        }
      }
    }

    // Append any default items that weren't in saved config
    for (const remaining of defaultItemsMap.values()) {
      items.push({ ...remaining });
    }

    merged.push({
      label: defaultGroup.label,
      enabled: rg.enabled !== false,
      items,
    });
    defaultGroupsMap.delete(defaultGroup.label.toLowerCase());
  }

  // 2. Append any default groups not present in saved config
  for (const remainingGroup of defaultGroupsMap.values()) {
    merged.push({
      ...remainingGroup,
      items: remainingGroup.items.map((i) => ({ ...i })),
    });
  }

  return merged;
}

export function loadLocalAdminMenuConfig(): AdminNavGroup[] {
  if (typeof window === 'undefined') {
    return DEFAULT_ADMIN_NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.map((i) => ({ ...i })),
    }));
  }
  try {
    const raw = window.localStorage.getItem(ADMIN_MENU_STORAGE_KEY);
    if (!raw) return mergeWithDefaultGroups(null);
    return mergeWithDefaultGroups(JSON.parse(raw));
  } catch {
    return mergeWithDefaultGroups(null);
  }
}

export function saveLocalAdminMenuConfig(groups: AdminNavGroup[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ADMIN_MENU_STORAGE_KEY, JSON.stringify(groups));
    window.dispatchEvent(new CustomEvent(ADMIN_MENU_UPDATED_EVENT, { detail: groups }));
  } catch {
    // Ignore storage quota errors
  }
}

export function useAdminMenuConfig(token?: string) {
  const [groups, setGroups] = useState<AdminNavGroup[]>(() => loadLocalAdminMenuConfig());
  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Sync from localStorage and listen to updates
  useEffect(() => {
    const handleUpdate = () => {
      setGroups(loadLocalAdminMenuConfig());
    };
    window.addEventListener(ADMIN_MENU_UPDATED_EVENT, handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener(ADMIN_MENU_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Sync from DB settings on mount
  useEffect(() => {
    let active = true;

    async function loadConfig() {
      // 1. Try local fast Next.js API route
      try {
        const res = await fetch('/api/settings', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          if (active && data?.storeInfo?.adminMenuConfig) {
            const remoteGroups = mergeWithDefaultGroups(data.storeInfo.adminMenuConfig);
            setGroups(remoteGroups);
            saveLocalAdminMenuConfig(remoteGroups);
            return;
          }
        }
      } catch {}

      // 2. Fall back to Render API
      if (token) {
        try {
          const res = await adminFetch<{
            storeInfo?: {
              adminMenuConfig?: AdminNavGroup[];
            };
          }>('/settings', token);
          if (active && res?.storeInfo?.adminMenuConfig) {
            const remoteGroups = mergeWithDefaultGroups(res.storeInfo.adminMenuConfig);
            setGroups(remoteGroups);
            saveLocalAdminMenuConfig(remoteGroups);
          }
        } catch {}
      }
    }

    void loadConfig();

    return () => {
      active = false;
    };
  }, [token]);

  // Toggle single item ON/OFF
  const toggleItem = useCallback((href: string, nextEnabled?: boolean) => {
    setGroups((prev) => {
      const next = prev.map((g) => ({
        ...g,
        items: g.items.map((item) => {
          if (item.href === href) {
            return {
              ...item,
              enabled: nextEnabled !== undefined ? nextEnabled : !item.enabled,
            };
          }
          return item;
        }),
      }));
      setHasUnsavedChanges(true);
      saveLocalAdminMenuConfig(next);
      return next;
    });
  }, []);

  // Toggle whole group ON/OFF
  const toggleGroup = useCallback((groupLabel: string, nextEnabled?: boolean) => {
    setGroups((prev) => {
      const next = prev.map((g) => {
        if (g.label.toLowerCase() === groupLabel.toLowerCase()) {
          const targetState = nextEnabled !== undefined ? nextEnabled : !(g.enabled !== false);
          return {
            ...g,
            enabled: targetState,
            items: g.items.map((i) => ({ ...i, enabled: targetState })),
          };
        }
        return g;
      });
      setHasUnsavedChanges(true);
      saveLocalAdminMenuConfig(next);
      return next;
    });
  }, []);

  // Reorder item within its group
  const moveItem = useCallback((groupLabel: string, index: number, direction: 'up' | 'down') => {
    setGroups((prev) => {
      const next = prev.map((g) => {
        if (g.label.toLowerCase() !== groupLabel.toLowerCase()) return g;
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= g.items.length) return g;
        const items = [...g.items];
        const currentItem = items[index];
        const swapItem = items[targetIndex];
        if (!currentItem || !swapItem) return g;
        items[index] = swapItem;
        items[targetIndex] = currentItem;
        return { ...g, items };
      });
      setHasUnsavedChanges(true);
      saveLocalAdminMenuConfig(next);
      return next;
    });
  }, []);

  // Reorder group up or down
  const moveGroup = useCallback((index: number, direction: 'up' | 'down') => {
    setGroups((prev) => {
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const next = [...prev];
      const current = next[index];
      const swap = next[targetIndex];
      if (!current || !swap) return prev;
      next[index] = swap;
      next[targetIndex] = current;
      setHasUnsavedChanges(true);
      saveLocalAdminMenuConfig(next);
      return next;
    });
  }, []);

  // Save to DB
  const saveToDatabase = useCallback(async () => {
    setIsSaving(true);
    saveLocalAdminMenuConfig(groups);

    let saved = false;
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          storeInfo: {
            adminMenuConfig: groups,
          },
        }),
      });
      if (res.ok) saved = true;
    } catch {}

    if (!saved && token) {
      try {
        await adminFetch('/settings', token, {
          method: 'PATCH',
          body: JSON.stringify({
            storeInfo: {
              adminMenuConfig: groups,
            },
          }),
        });
      } catch {
        // Local already updated
      }
    }
    setIsSaving(false);
    setHasUnsavedChanges(false);
  }, [groups, token]);

  // Reset to default
  const resetToDefault = useCallback(async () => {
    const defaults = DEFAULT_ADMIN_NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.map((i) => ({ ...i })),
    }));
    setGroups(defaults);
    saveLocalAdminMenuConfig(defaults);
    setHasUnsavedChanges(true);

    let saved = false;
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          storeInfo: {
            adminMenuConfig: defaults,
          },
        }),
      });
      if (res.ok) saved = true;
    } catch {}

    if (!saved && token) {
      try {
        await adminFetch('/settings', token, {
          method: 'PATCH',
          body: JSON.stringify({
            storeInfo: {
              adminMenuConfig: defaults,
            },
          }),
        });
      } catch {
        // Ignored
      }
    }
    setHasUnsavedChanges(false);
  }, [token]);

  return {
    groups,
    toggleItem,
    toggleGroup,
    moveItem,
    moveGroup,
    saveToDatabase,
    resetToDefault,
    isSaving,
    hasUnsavedChanges,
  };
}
