import type { NavMenuApiItem } from './nav-api';
import type { NavMenuItem, NavSubItem } from './constants';

/**
 * Map a DB-tree response (from GET /api/v1/nav-menu/tree) to
 * the storefront's existing `NavMenuItem[]` shape.
 *
 * Mapping rules:
 *   - Top-level rows (parentId IS NULL) become top-level entries.
 *   - Sub-items are grouped under ONE section per parent,
 *     titled with the parent's label. This matches today's
 *     visual grouping (Shop > [Women, Men], Series > [Tops,
 *     Pants]) and keeps the dropdown shape uniform.
 *   - Rows with no children emit `{ label, href }` — same as
 *     the existing `About` fallback.
 *   - `featuredImages` is intentionally NOT emitted on the
 *     DB-tree path. Featured images continue to come from the
 *     existing PageSlot system via `buildNavWithCollections`
 *     in B-2. Documented simplification.
 *
 * Pure function. Defensive: sorts the input by
 * (parentId, position, id) defensively even though the API
 * already sorts.
 *
 * Returns `[]` if `tree` is empty. Empty result is the
 * caller's signal to fall back to NAV_ITEMS — see
 * `getStorefrontNavItems` below.
 */
export function mapNavApiToStorefront(
  tree: readonly NavMenuApiItem[],
): NavMenuItem[] {
  if (tree.length === 0) return [];

  // Defensive sort.
  const sorted = [...tree].sort((a, b) => {
    if (a.parentId === null && b.parentId !== null) return -1;
    if (a.parentId !== null && b.parentId === null) return 1;
    if (a.parentId !== b.parentId) {
      return (a.parentId ?? '').localeCompare(b.parentId ?? '');
    }
    if (a.position !== b.position) return a.position - b.position;
    return a.id.localeCompare(b.id);
  });

  const byParent = new Map<string | null, NavMenuApiItem[]>();
  for (const row of sorted) {
    const key = row.parentId;
    const list = byParent.get(key);
    if (list) list.push(row);
    else byParent.set(key, [row]);
  }

  const topLevel = byParent.get(null) ?? [];
  const result: NavMenuItem[] = [];
  for (const parent of topLevel) {
    const children = byParent.get(parent.id) ?? [];
    if (children.length === 0) {
      result.push({ label: parent.label, href: parent.href });
      continue;
    }
    const subItems: NavSubItem[] = children.map((c) => ({
      label: c.label,
      href: c.href,
    }));
    result.push({
      label: parent.label,
      href: parent.href,
      sections: [{ title: parent.label, items: subItems }],
    });
  }
  return result;
}

/**
 * Decide which nav source to render. Empty DB tree ⇒ fallback.
 * Otherwise use the DB-tree mapping.
 *
 * Callers are server components (e.g. app/layout.tsx). They
 * should call this with the result of `fetchNavMenuTree()` and
 * use the returned `NavMenuItem[]` as they use `NAV_ITEMS`
 * today.
 */
export function getStorefrontNavItems(
  tree: readonly NavMenuApiItem[],
  fallback: readonly NavMenuItem[],
): NavMenuItem[] {
  const cleanTree = tree.filter(
    (item) =>
      item.label.toLowerCase().trim() !== 'new arrivals' &&
      item.label.toLowerCase().trim() !== 'new arrival' &&
      item.href !== '/new-arrivals'
  );
  if (cleanTree.length === 0) return [...fallback];
  const mapped = mapNavApiToStorefront(cleanTree);
  return mapped.length === 0 ? [...fallback] : mapped;
}
