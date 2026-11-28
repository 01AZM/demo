// apps/admin/lib/nav-api.ts
//
// Typed client for the admin-managed storefront nav-menu API.
//
// Endpoints (all under /api/v1, all require admin JWT):
//   GET    /nav-menu/items                       (list; ?includeDeleted=true optional)
//   POST   /nav-menu/items                       (create)
//   PATCH  /nav-menu/items/:id                   (update)
//   DELETE /nav-menu/items/:id                   (soft delete)
//   POST   /nav-menu/items/:id/restore           (restore)
//   POST   /nav-menu/items/reorder               (reorder within a scope)
//
// The public GET /api/v1/nav-menu/tree endpoint is NOT used by the
// admin — the admin reads/writes via /items which includes soft-
// deleted rows when requested. (See `NavMenuService.listForAdmin`.)
//
// Response types mirror apps/api/src/modules/nav-menu/nav-menu.types.ts
// `NavMenuItemResponse` and `NavMenuListResponse`. Re-declared here
// to match the established apps/admin pattern (admin owns its client
// types). No cross-package import.
//
// Error shape: adminFetch throws Error('[{status}] {message}'). For
// 409 (label collision, re-parenting with children, scope mismatch,
// concurrent reorder) the message is human-readable from the API.
// No special error class is needed in B-3.

import { adminFetch, adminPost } from './api';

// ─── Types ─────────────────────────────────────────────────────────────────

export interface NavMenuAdminItem {
  id: string;
  parentId: string | null;
  label: string;
  href: string;
  position: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface NavMenuAdminList {
  items: NavMenuAdminItem[];
}

export interface CreateNavMenuInput {
  /** null/undefined/omitted ⇒ top-level. */
  parentId?: string | null;
  label: string;
  href: string;
  isActive?: boolean;
}

export type UpdateNavMenuInput = Partial<CreateNavMenuInput>;

export type ReorderScope =
  | { top: 'top' }
  | { parentId: string };

export interface ReorderNavMenuInput {
  scope: ReorderScope;
  orderedIds: string[];
}

// ─── Read ──────────────────────────────────────────────────────────────────

/**
 * List all nav-menu items (admin view).
 *
 * When `includeDeleted` is true, soft-deleted rows are included and
 * can be inspected / restored from the Tree tab.
 */
export function listNavMenu(
  token: string,
  opts: { includeDeleted?: boolean } = {},
): Promise<NavMenuAdminList> {
  const qs = opts.includeDeleted ? '?includeDeleted=true' : '';
  return adminFetch<NavMenuAdminList>(`/nav-menu/items${qs}`, token);
}

// ─── Create / Update ──────────────────────────────────────────────────────

export function createNavMenuItem(
  token: string,
  input: CreateNavMenuInput,
): Promise<NavMenuAdminItem> {
  return adminPost<NavMenuAdminItem>('/nav-menu/items', input, token);
}

// adminFetch with method override — reuses the underlying helper.
async function adminPatch<T>(
  path: string,
  body: unknown,
  token: string,
): Promise<T> {
  return adminFetch<T>(path, token, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function updateNavMenuItem(
  token: string,
  id: string,
  input: UpdateNavMenuInput,
): Promise<NavMenuAdminItem> {
  return adminPatch<NavMenuAdminItem>(`/nav-menu/items/${id}`, input, token);
}

// ─── Soft delete / Restore ─────────────────────────────────────────────────

async function adminDelete(
  path: string,
  token: string,
): Promise<void> {
  // DELETE returns 204 No Content — adminFetch returns undefined on
  // empty body (see apps/admin/lib/api.ts:28-31).
  await adminFetch<void>(path, token, { method: 'DELETE' });
}

export function softDeleteNavMenuItem(
  token: string,
  id: string,
): Promise<void> {
  return adminDelete(`/nav-menu/items/${id}`, token);
}

export function restoreNavMenuItem(
  token: string,
  id: string,
): Promise<NavMenuAdminItem> {
  return adminPost<NavMenuAdminItem>(
    `/nav-menu/items/${id}/restore`,
    {},
    token,
  );
}

// ─── Reorder ───────────────────────────────────────────────────────────────

export function reorderNavMenu(
  token: string,
  input: ReorderNavMenuInput,
): Promise<NavMenuAdminList> {
  return adminPost<NavMenuAdminList>('/nav-menu/items/reorder', input, token);
}
