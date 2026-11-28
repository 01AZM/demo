// Inline the same base-URL pattern as `apps/web/lib/api.ts:3`.
// `API` is declared as a non-exported `const` there, so this file
// re-derives it locally rather than introducing a cross-file
// dependency. Keeping it in sync is mechanical: same env var,
// same default.
const NAV_API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

/**
 * Public response shape from GET /api/v1/nav-menu/tree.
 *
 * Mirrors apps/api/src/modules/nav-menu/nav-menu.types.ts
 * `NavMenuTreeResponse` and `NavMenuItemResponse`. Re-declared
 * here so the storefront does not need a cross-package import.
 *
 * The API's `TransformInterceptor` wraps any 2xx response in
 * `{ success: true, data: NavMenuTreeResponse }`, so we unwrap
 * `data.items` defensively.
 */
export interface NavMenuApiItem {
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

export interface NavMenuApiResponse {
  items: NavMenuApiItem[];
}

/**
 * Failure-tolerant fetch of the active public nav tree.
 *
 * Returns `[]` (NOT throws) on:
 *   - network error
 *   - HTTP non-2xx
 *   - AbortSignal timeout
 *   - malformed JSON
 *   - missing `data` / `items` in the response
 *
 * The storefront's hardcoded `NAV_ITEMS` is the documented
 * fallback; this client is designed to cooperate with that
 * fallback without surfacing API errors to the user.
 *
 * Per Phase B §B.7 the request is uncached. Every storefront
 * render is a fresh API call. The 3s timeout matches
 * `apps/web/lib/api.ts`'s `apiFetch` precedent.
 */
export async function fetchNavMenuTree(): Promise<NavMenuApiItem[]> {
  try {
    const res = await fetch(`${NAV_API_BASE}/nav-menu/tree`, {
      // Phase B §B.7: no caching in Phase B. Every storefront
      // request is a fresh API call.
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as unknown;
    // Unwrap the { success, data } envelope produced by
    // TransformInterceptor on the API side. If the envelope is
    // missing, fall back to the raw payload — defensive against
    // future API changes.
    const data =
      json && typeof json === 'object' && 'data' in json
        ? (json as { data: unknown }).data
        : json;
    if (!data || typeof data !== 'object' || !('items' in data)) {
      return [];
    }
    const items = (data as { items: unknown }).items;
    if (!Array.isArray(items)) return [];
    // Trust the API: rows are already filtered to
    // isActive = true AND deletedAt IS NULL by the API.
    return items as NavMenuApiItem[];
  } catch {
    return [];
  }
}
