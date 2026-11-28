/**
 * Shared constants for the storefront-ordering admin module.
 *
 * Surfaces are the three storefront lists the admin can curate:
 *   - shop          → /shop (default product listing)
 *   - new-arrivals  → /new-arrivals
 *   - best-sellers  → /collections/bestsellers
 *
 * Eligibility logic on the storefront side is unchanged — these constants
 * are only used by the admin ordering endpoints. The Best Sellers
 * Featured → Trending → Recent fallback lives in apps/web and is not
 * touched by Stage 2.
 */

/** Whitelist of valid surface keys. */
export const STOREFRONT_SURFACES = [
  'shop',
  'new-arrivals',
  'best-sellers',
  'trending',
  'one-of-one',
  'pre-order',
] as const;
export type StorefrontSurface = (typeof STOREFRONT_SURFACES)[number];

export function isStorefrontSurface(value: unknown): value is StorefrontSurface {
  return (
    typeof value === 'string' &&
    (STOREFRONT_SURFACES as readonly string[]).includes(value)
  );
}

/**
 * High offset used by the two-phase reorder algorithm.
 *
 * The (surface, position) UNIQUE constraint forbids two rows on the same
 * surface from sharing a position at any instant. To safely rewrite every
 * position on a surface we first move all rows to a disjoint "high"
 * range — positions in [BASE+1, BASE+N] — which is provably disjoint from
 * the natural [1, currentMax] range the rows currently occupy. After the
 * move, the natural range is fully vacant, so Phase 2 can place each row
 * at its target position without colliding with any other row.
 *
 * Int4 max is ~2.147 billion. 1 billion is comfortably above any realistic
 * storefront ordering (the entire catalogue) and far below overflow.
 */
export const HIGH_OFFSET_BASE = 1_000_000_000;

/**
 * Maximum number of products the admin can place on a single surface.
 *
 * Defence-in-depth cap so a malicious client cannot manufacture a reorder
 * payload of 10 million cuids and OOM the transaction. The shop has
 * hundreds of products at most; 1000 leaves 4 orders of magnitude of headroom.
 */
export const MAX_PRODUCTS_PER_SURFACE = 1000;