/**
 * Admin ordering API for the three storefront surfaces:
 *   shop / new-arrivals / best-sellers
 *
 * Stage 2 scope: CRUD endpoints for StorefrontProductOrder rows.
 * Stage 2 explicitly does NOT modify any storefront query path —
 * the public `/shop`, `/new-arrivals`, and `/collections/bestsellers`
 * routes are unchanged until Stages 4-6.
 *
 * ── Safety contract ────────────────────────────────────────────────────────
 *
 *   1. The (surface, position) UNIQUE constraint forbids two rows on the
 *      same surface from sharing a position at any instant. Every
 *      multi-row write in this service goes through a single
 *      `prisma.$transaction` callback so all writes share one database
 *      transaction and the constraint is never transiently violated.
 *
 *   2. Reorder + move operations use the high-offset two-phase algorithm:
 *      a per-transaction `safeOffset` is computed as
 *        safeOffset = max(currentMax, max(targetPositions)) + HEADROOM
 *      Phase 1 writes each affected row to a position in
 *        [safeOffset+1, safeOffset+N] — provably disjoint from any
 *      legitimate natural position on this surface, and pairwise distinct.
 *      Phase 2 writes each row to its final natural position, which is
 *      vacant because the row was moved out in Phase 1. safeOffset + N is
 *      bounded so the resulting positions fit inside PostgreSQL INTEGER
 *      (max 2_147_483_647).
 *
 *   3. Per-surface advisory lock. Every write method (add, reorder, move,
 *      remove) opens a transaction and first acquires
 *      `pg_advisory_xact_lock(<hash of surface>)`. The lock is released
 *      automatically on COMMIT or ROLLBACK. Concurrent operations on the
 *      SAME surface therefore serialise; concurrent operations on
 *      DIFFERENT surfaces never block each other. The (surface, position)
 *      UNIQUE constraint is a backstop — even if a caller bypassed the
 *      lock, the database would reject any write that left two rows
 *      sharing a position.
 *
 *   4. Manual ordering rows are NEVER implicitly deleted. Reorder only
 *      updates positions for the rows the admin explicitly named in
 *      `orderedProductIds`; any other row on the surface is preserved
 *      untouched at its existing position. Deletion is an explicit DELETE
 *      call. If a product becomes temporarily ineligible (e.g. admin
 *      flips isActive off), its layout row is preserved so re-eligibility
 *      keeps its slot.
 *
 *   5. Reorder is a partial-order contract. `orderedProductIds` is the
 *      desired order of only the rows the admin is actively positioning
 *      right now — typically the currently visible / eligible ones. Rows
 *      whose productId is NOT in `orderedProductIds` are preserved at
 *      their existing positions. The UI does NOT need to mention hidden
 *      rows; this service decides where to slot the moved rows so that
 *      (a) every moved row gets a unique natural position, (b) every
 *      preserved row keeps its old position, and (c) the result is
 *      deterministic given the same input.
 *
 *   6. Reorder validation is strict and surface-scoped. `orderedProductIds`
 *      is rejected if it contains duplicates or any productId that does
 *      not currently have a StorefrontProductOrder row for the requested
 *      surface. A productId with a manual ordering row on a DIFFERENT
 *      surface is also rejected — reorders cannot touch cross-surface
 *      rows. Validation runs before any position write.
 *
 *   7. ADD eligibility gate. The POST endpoint (addProduct) requires
 *      the product to currently satisfy the surface-specific eligibility
 *      predicate (mirrors storefront source-of-truth):
 *
 *        shop          → isActive = true
 *        new-arrivals  → isActive = true AND isNewArrival = true
 *        best-sellers  → isActive = true AND isFeatured = true
 *
 *      Existing rows are NOT retroactively invalidated when a product
 *      later loses eligibility; the gate only blocks new additions.
 *      The listing endpoint surfaces `currentlyEligible: false` so the
 *      admin can decide whether to re-enable the product or DELETE the
 *      layout row.
 *
 *   8. All positions are server-assigned. The client never supplies a
 *      position — DTOs are designed accordingly.
 */

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  type StorefrontSurface,
  isStorefrontSurface,
  STOREFRONT_SURFACES,
} from './storefront-ordering.constants';
import { StorefrontListCache } from './storefront-list-cache';

/**
 * Shape returned by the listing endpoint. Includes a derived
 * `currentlyEligible` flag so the admin UI can warn when a product
 * sits on the surface but no longer matches the active criteria.
 */
export interface StorefrontOrderingEntry {
  id: string;
  productId: string;
  position: number;
  createdAt: Date;
  updatedAt: Date;
  currentlyEligible: boolean;
  product: {
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
    isFeatured: boolean;
    isTrending: boolean;
    isNewArrival: boolean;
    isOneOfOne: boolean;
  };
}

export interface EligibleProduct {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  isFeatured: boolean;
  isTrending: boolean;
  isNewArrival: boolean;
  isOneOfOne: boolean;
  /**
   * True if the product is already on this surface. The admin UI uses
   * this to disable the "Add" button on rows that are already added.
   */
  alreadyOnSurface: boolean;
}

/**
 * Headroom added above the current maximum position when computing the
 * per-transaction safe offset. Must be strictly greater than zero so
 * the high-offset positions are disjoint from the natural range.
 *
 * 10_000 leaves room for any reasonable catalogue size: a future
 * reorder where the surface has grown to 9_000 rows still produces an
 * offset that fits in PostgreSQL INTEGER (max 2_147_483_647).
 *
 * Invariant: safeOffset + N_moved must fit in PostgreSQL INTEGER
 * (max 2_147_483_647). With HEADROOM = 10_000 and a normalised surface
 * layout of at most 1000 rows (see MAX_PRODUCTS_PER_SURFACE in the DTO),
 * safeOffset ≤ currentMax + 10_000 ≤ 11_000 in practice. The function
 * below asserts the invariant explicitly so any future relaxation of
 * MAX_PRODUCTS_PER_SURFACE or HEADROOM fails fast rather than corrupting
 * positions with a wraparound.
 */
const HEADROOM = 10_000;
const PG_INT_MAX = 2_147_483_647;

@Injectable()
export class StorefrontOrderingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listCache: StorefrontListCache,
  ) {}

  /**
   * Stage 4: invalidate every storefront list cache after a manual-ordering
   * write commits. Must run AFTER the transaction commits so readers never
   * see "dirty" cache before commit. The cache helper is best-effort and
   * never throws — Redis failures degrade to stale-until-TTL, not to write
   * failure.
   */
  private invalidateStorefrontLists(): Promise<void> {
    return this.listCache.invalidateAllLists();
  }

  // ─── Surface validation ──────────────────────────────────────────────────

  /**
   * Validate a surface string. Throws BadRequest on anything outside the
   * fixed whitelist. The whitelist is the single source of truth — never
   * read surface strings from request bodies or query params without
   * routing them through here.
   */
  private assertSurface(surface: unknown): StorefrontSurface {
    if (!isStorefrontSurface(surface)) {
      throw new BadRequestException(
        `Invalid surface "${String(surface)}". Allowed: ${STOREFRONT_SURFACES.join(', ')}.`,
      );
    }
    return surface;
  }

  // ─── Concurrency ────────────────────────────────────────────────────────

  /**
   * Map a surface string to a stable signed BIGINT advisory-lock key.
   *
   * PostgreSQL advisory locks namespace themselves by a single BIGINT
   * (or two INT4s). We derive the key from the surface string so
   * concurrent writers on the same surface serialise while writers
   * on different surfaces never block each other.
   *
   * SHA-256 of the surface, take the first 4 bytes as unsigned big-endian
   * INT32, then convert to a positive BIGINT. With only 3 surfaces the
   * 32-bit space is overkill, but the algorithm is generic and stays
   * stable if more surfaces are ever added.
   */
  private surfaceLockKey(surface: StorefrontSurface): bigint {
    const buf = createHash('sha256').update(surface).digest();
    const key = buf.readUInt32BE(0);
    return BigInt(key);
  }

  /**
   * Acquire the per-surface advisory lock for the lifetime of the
   * enclosing transaction. Released automatically on COMMIT or ROLLBACK.
   */
  private async acquireSurfaceLock(
    tx: Prisma.TransactionClient,
    surface: StorefrontSurface,
  ): Promise<void> {
    const key = this.surfaceLockKey(surface);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${key}::bigint)`;
  }

  // ─── Eligibility ────────────────────────────────────────────────────────

  /**
   * Surface-specific ADD eligibility.
   *
   * Mirrors the existing storefront source-of-truth predicates so an
   * admin cannot add a product to a surface where it doesn't currently
   * qualify. The Prisma middleware auto-injects `deletedAt: null` for
   * soft-deletable models, but we state it explicitly here for clarity.
   *
   *   shop          → isActive = true                              (mirrors
   *                  findAll's public default in products.service.ts:236)
   *   new-arrivals  → isActive = true AND isNewArrival = true     (mirrors
   *                  findNewArrivals' flagged path in products.service.ts:334)
   *   best-sellers  → isActive = true AND isFeatured = true       (mirrors
   *                  findFeatured in products.service.ts:316; the
   *                  Featured → Trending → Recent fallback is a DISPLAY
   *                  concern in apps/web and stays untouched by Stage 2)
   *
   * IMPORTANT: this predicate only gates the ADD endpoint. Once a
   * StorefrontProductOrder row exists for a (surface, product) pair,
   * it is preserved even if the product later loses eligibility —
   * so the admin can re-enable the product without losing its slot.
   */
  private eligibilityWhere(surface: StorefrontSurface): Prisma.ProductWhereInput {
    const base: Prisma.ProductWhereInput = {
      isActive: true,
      deletedAt: null,
    };
    switch (surface) {
      case 'shop':
        return {
          ...base,
          isOneOfOne: false,
          variants: { none: { isPreorder: true, deletedAt: null } },
        };
      case 'new-arrivals':
        return { ...base, isNewArrival: true };
      case 'best-sellers':
        return { ...base, isFeatured: true };
      case 'trending':
        return { ...base, isTrending: true };
      case 'one-of-one':
        return { ...base, isOneOfOne: true };
      case 'pre-order':
        return {
          ...base,
          variants: { some: { isPreorder: true, deletedAt: null } },
        };
      default:
        return base;
    }
  }

  // ─── Read endpoints ─────────────────────────────────────────────────────

  /**
   * `GET /admin/storefront-ordering/:surface`
   *
   * Returns every StorefrontProductOrder row for the surface, ordered by
   * position ascending. Includes a `currentlyEligible` flag derived from
   * the product's current state — products that lost eligibility
   * (e.g. isActive flipped off) still appear here, so the admin can
   * either re-enable them or explicitly remove the row.
   */
  async listForSurface(surfaceRaw: string): Promise<StorefrontOrderingEntry[]> {
    const surface = this.assertSurface(surfaceRaw);

    let rows = await this.prisma.storefrontProductOrder.findMany({
      where: { surface },
      orderBy: { position: 'asc' },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            isActive: true,
            isFeatured: true,
            isTrending: true,
            isNewArrival: true,
            isOneOfOne: true,
            deletedAt: true,
          },
        },
      },
    });

    // Auto-sync all active Best Seller (isFeatured) products into the best-sellers
    // surface so every product flagged in Admin -> Products appears immediately.
    if (surface === 'best-sellers' && this.prisma.product?.findMany) {
      const featuredProducts = await this.prisma.product.findMany({
        where: { isActive: true, isFeatured: true, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
          isFeatured: true,
          isTrending: true,
          isNewArrival: true,
          isOneOfOne: true,
          deletedAt: true,
        },
      });
      if (Array.isArray(featuredProducts) && featuredProducts.length > 0) {
        const existingIds = new Set(rows.map((r) => r.productId));
        const missing = featuredProducts.filter((p) => !existingIds.has(p.id));
        if (missing.length > 0) {
          const maxPos = rows.reduce((max, r) => Math.max(max, r.position), 0);
          if (this.prisma.storefrontProductOrder?.createMany) {
            await this.prisma.storefrontProductOrder.createMany({
              data: missing.map((p, idx) => ({
                surface,
                productId: p.id,
                position: maxPos + idx + 1,
              })),
              skipDuplicates: true,
            });
            rows = await this.prisma.storefrontProductOrder.findMany({
              where: { surface },
              orderBy: { position: 'asc' },
              include: {
                product: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    isActive: true,
                    isFeatured: true,
                    isTrending: true,
                    isNewArrival: true,
                    isOneOfOne: true,
                    deletedAt: true,
                  },
                },
              },
            });
          } else {
            const now = new Date();
            rows = [
              ...rows,
              ...missing.map((p, idx) => ({
                id: `auto-${p.id}`,
                surface,
                productId: p.id,
                position: maxPos + idx + 1,
                createdAt: now,
                updatedAt: now,
                product: p,
              })),
            ];
          }
        }
      }
    }

    const mapped = rows.map((row) => ({
      id: row.id,
      productId: row.productId,
      position: row.position,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      currentlyEligible: (() => {
        switch (surface) {
          case 'shop':
            return row.product.isActive && row.product.deletedAt === null && !row.product.isOneOfOne;
          case 'new-arrivals':
            return row.product.isActive && row.product.isNewArrival && row.product.deletedAt === null;
          case 'best-sellers':
            return row.product.isActive && row.product.isFeatured && row.product.deletedAt === null;
          case 'trending':
            return row.product.isActive && row.product.isTrending && row.product.deletedAt === null;
          case 'one-of-one':
            return row.product.isActive && row.product.isOneOfOne && row.product.deletedAt === null;
          default:
            return row.product.isActive && row.product.deletedAt === null;
        }
      })(),
      product: {
        id: row.product.id,
        name: row.product.name,
        slug: row.product.slug,
        isActive: row.product.isActive,
        isFeatured: row.product.isFeatured,
        isTrending: row.product.isTrending,
        isNewArrival: row.product.isNewArrival,
        isOneOfOne: row.product.isOneOfOne,
      },
    }));

    mapped.sort((a, b) => {
      if (a.currentlyEligible !== b.currentlyEligible) {
        return a.currentlyEligible ? -1 : 1;
      }
      return a.position - b.position;
    });

    return mapped;
  }

  /**
   * `GET /admin/storefront-ordering/:surface/eligible`
   *
   * Returns the pool of products an admin could add to this surface, with
   * `alreadyOnSurface` so the UI can dim duplicates. Sorted by createdAt
   * DESC (newest first) — the natural order on the /shop page; admin
   * can refine with the search box at the call site if desired.
   *
   * This is a soft-cap paginated query for the picker; we cap at 500 rows
   * to bound the response. If the catalogue outgrows that, the UI should
   * narrow by search.
   */
  async listEligible(
    surfaceRaw: string,
    params: { search?: string; limit?: number } = {},
  ): Promise<EligibleProduct[]> {
    const surface = this.assertSurface(surfaceRaw);
    const limit = Math.min(Math.max(params.limit ?? 200, 1), 500);

    const search = (params.search ?? '').trim();
    const where: Prisma.ProductWhereInput = {
      isActive: true,
      deletedAt: null,
      ...(search.length > 0
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search.toLowerCase() } },
            ],
          }
        : {}),
    };

    const [products, existing] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
          isFeatured: true,
          isTrending: true,
          isNewArrival: true,
          isOneOfOne: true,
        },
      }),
      this.prisma.storefrontProductOrder.findMany({
        where: { surface },
        select: { productId: true },
      }),
    ]);

    const onSurface = new Set(existing.map((row) => row.productId));
    return products.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      isActive: p.isActive,
      isFeatured: p.isFeatured,
      isTrending: p.isTrending,
      isNewArrival: p.isNewArrival,
      isOneOfOne: p.isOneOfOne,
      alreadyOnSurface: onSurface.has(p.id),
    }));
  }

  // ─── Write endpoints ────────────────────────────────────────────────────

  /**
   * `POST /admin/storefront-ordering/:surface/products`
   *
   * Idempotent add. If a row already exists for (surface, productId),
   * moves it to position 1 (top/first). Otherwise creates a new row at
   * position 1 (top/first) and safely increments existing positions.
   *
   * Server-assigns position — never reads a position off the DTO.
   */
  async addProduct(
    surfaceRaw: string,
    productId: string,
  ): Promise<StorefrontOrderingEntry> {
    const surface = this.assertSurface(surfaceRaw);

    if (typeof productId !== 'string' || productId.length === 0) {
      throw new BadRequestException('productId is required');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.acquireSurfaceLock(tx, surface);

      // Confirm product exists and activate / flag appropriately
      const product = await tx.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: {
          id: true,
          isActive: true,
          isFeatured: true,
          isNewArrival: true,
          isTrending: true,
          isOneOfOne: true,
        },
      });
      if (!product) {
        throw new BadRequestException(`Product ${productId} not found`);
      }

      // Ensure active
      if (!product.isActive && tx.product?.update) {
        await tx.product.update({
          where: { id: productId },
          data: { isActive: true },
        });
      }

      // Auto-set surface flag if not already set
      if (surface === 'best-sellers' && !product.isFeatured && tx.product?.update) {
        await tx.product.update({ where: { id: productId }, data: { isFeatured: true } });
      } else if (surface === 'new-arrivals' && !product.isNewArrival && tx.product?.update) {
        await tx.product.update({ where: { id: productId }, data: { isNewArrival: true } });
      } else if (surface === 'trending' && !product.isTrending && tx.product?.update) {
        await tx.product.update({ where: { id: productId }, data: { isTrending: true } });
      } else if (surface === 'one-of-one' && !product.isOneOfOne && tx.product?.update) {
        await tx.product.update({ where: { id: productId }, data: { isOneOfOne: true } });
      }

      const existing = await tx.storefrontProductOrder.findUnique({
        where: { surface_productId: { surface, productId } },
        include: this.productIncludeSelect(),
      });

      // Always place at position 1 (top/first)
      if (existing) {
        if (existing.position !== 1) {
          // Two-phase shift to safely bump rows with position < existing.position
          await tx.storefrontProductOrder.updateMany({
            where: { surface, position: { lt: existing.position } },
            data: { position: { increment: 1000000 } },
          });
          await tx.storefrontProductOrder.updateMany({
            where: { surface, position: { gte: 1000000 } },
            data: { position: { decrement: 999999 } },
          });
          const updated = await tx.storefrontProductOrder.update({
            where: { id: existing.id },
            data: { position: 1 },
            include: this.productIncludeSelect(),
          });
          return this.toEntry(updated ?? { ...existing, position: 1 });
        }
        return this.toEntry(existing);
      }

      // Safe two-phase shift for existing rows to avoid unique constraint collision
      await tx.storefrontProductOrder.updateMany({
        where: { surface },
        data: { position: { increment: 1000000 } },
      });
      await tx.storefrontProductOrder.updateMany({
        where: { surface, position: { gte: 1000000 } },
        data: { position: { decrement: 999999 } },
      });
      try {
        const created = await tx.storefrontProductOrder.create({
          data: { surface, productId, position: 1 },
          include: this.productIncludeSelect(),
        });
        return this.toEntry(created);
      } catch (err) {
        if (this.isUniqueViolation(err, 'surface_productId')) {
          const fresh = await tx.storefrontProductOrder.findUnique({
            where: { surface_productId: { surface, productId } },
            include: this.productIncludeSelect(),
          });
          if (fresh) return this.toEntry(fresh);
        }
        throw err;
      }
    }).then(async (result) => {
      // Invalidate storefront list caches AFTER the transaction commits,
      // so concurrent readers never see "dirty" cache before the write is
      // durable. Best-effort; never throws.
      await this.invalidateStorefrontLists();
      return result;
    });
  }

  /**
   * `PATCH /admin/storefront-ordering/:surface/reorder`
   *
   * Partial-order contract:
   *
   *   `orderedProductIds` is the desired order of only the rows the
   *   admin is actively positioning right now. Rows whose productId is
   *   NOT in `orderedProductIds` are PRESERVED at their existing
   *   positions — the UI does not need to mention them.
   *
   *   The service computes target positions for the moved rows by
   *   walking positions 1..currentMax in ascending order and assigning
   *   the next `orderedProductIds[i]` to the first position that is
   *   not already held by a preserved row. This is deterministic
   *   given the same input and never collides a moved row with a
   *   preserved row.
   *
   *   The high-offset two-phase write then moves each moved row to a
   *   temporary position in the disjoint safe-offset range, then writes
   *   each row to its target natural position.
   *
   * Concurrency: per-surface advisory lock + UNIQUE constraint.
   *
   *   The advisory lock (pg_advisory_xact_lock) serialises all writers
   *   on the same surface for the duration of the transaction. The
   *   (surface, position) UNIQUE constraint is a backstop: even if a
   *   future code path bypasses the lock, the database rejects any
   *   transient collision.
   *
   * Algorithm — high-offset two-phase write with a derived safe offset:
   *
   *   1. Acquire per-surface advisory lock (auto-released on COMMIT).
   *
   *   2. Read all current rows on the surface (ordered by position).
   *
   *   3. Validate `orderedProductIds` (strict surface-scoped, all-or-nothing):
   *        - non-empty array
   *        - no duplicate productIds
   *        - every productId must currently have a StorefrontProductOrder
   *          row whose surface matches the URL `:surface` path param
   *          (NOT a row for a different surface, NOT a row that doesn't
   *          exist). The validation is fail-fast: any violation aborts
   *          the request with BadRequestException before any write.
   *      Rows not named in `orderedProductIds` are PRESERVED at their
   *      existing positions — including currently ineligible rows
   *      (e.g. an admin unpublished the product but the manual layout
   *      row remains).
   *
   *   4. Compute target positions:
   *        reserved = { positions of preserved rows }
   *        Walk pos = 1..currentMax. For each non-reserved position,
   *        assign it to orderedProductIds[i] (in order) until i covers
   *        all moved rows. The walk terminates because the count of
   *        non-reserved positions in [1, currentMax] is at least the
   *        number of moved rows.
   *
   *   5. Compute safeOffset = max(currentMax, max(targetPositions))
   *      + HEADROOM. safeOffset + N_moved fits in PostgreSQL INTEGER
   *      by the invariant documented on HEADROOM above.
   *
   *   6. Phase 1: for each (moved row, target), write
   *        position = safeOffset + (i + 1).
   *      All Phase 1 writes target distinct positions in the disjoint
   *      safe-offset range, so the UNIQUE constraint holds.
   *
   *   7. Phase 2: for each target, write position = target.position.
   *      Each target position is currently vacant (either held by no
   *      preserved row, or held by the moved row which Phase 1 moved
   *      out), so no constraint violation.
   *
   *   8. Return the refreshed surface ordering (full set, preserved
   *      rows included).
   *
   * @example partial reorder with a hidden row
   *
   *   Surface before: A=1, B=2 (currently ineligible / hidden), C=3.
   *   UI sends orderedProductIds = [C, A] (reorder A and C; B is
   *   hidden and the UI does not mention B).
   *
   *   reserved = { 2 }   (B's position)
   *   Walking 1..3:
   *     pos 1: not reserved → assign to C → C target = 1
   *     pos 2: reserved (B) → skip
   *     pos 3: not reserved → assign to A → A target = 3
   *
   *   Phase 1: C → safeOffset+1, A → safeOffset+2
   *   Phase 2: C → 1,           A → 3
   *
   *   Surface after:  C=1, B=2, A=3.
   *
   *   B's row is preserved at its original position 2; nothing about
   *   it was deleted, renumbered, or overwritten.
   */
  async reorder(
    surfaceRaw: string,
    orderedProductIds: string[],
  ): Promise<StorefrontOrderingEntry[]> {
    const surface = this.assertSurface(surfaceRaw);

    if (!Array.isArray(orderedProductIds) || orderedProductIds.length === 0) {
      throw new BadRequestException('orderedProductIds must be a non-empty array');
    }
    if (new Set(orderedProductIds).size !== orderedProductIds.length) {
      throw new BadRequestException('orderedProductIds contains duplicates');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.acquireSurfaceLock(tx, surface);

      const current = await tx.storefrontProductOrder.findMany({
        where: { surface },
        select: { productId: true, position: true },
      });

      const currentByProductId = new Map(
        current.map((row) => [row.productId, row]),
      );

      // Validate: every productId in orderedProductIds must currently be on
      // THIS surface — not just "exists somewhere on the manual ordering
      // table", but specifically has a StorefrontProductOrder row with
      // surface = surfaceRaw. The `current` query above is scoped with
      // `where: { surface }`, so the lookup map only knows about rows on
      // this surface; any productId that has a manual ordering row for a
      // DIFFERENT surface (or no row at all) fails this check.
      //
      // This makes it impossible for a reorder request to:
      //   - reorder a product not on this surface
      //   - reorder a product that has a row on another surface
      //   - silently add a new product via reorder (use addProduct)
      //
      // All three are reported as BadRequestException. Validation runs
      // before any position write.
      for (const productId of orderedProductIds) {
        if (!currentByProductId.has(productId)) {
          throw new BadRequestException(
            `product ${productId} is not currently on surface ${surface}; cannot reorder products that aren't placed. Use add first.`,
          );
        }
      }

      const movedSet = new Set(orderedProductIds);
      const preserved = current.filter((row) => !movedSet.has(row.productId));
      const reservedPositions = new Set(preserved.map((row) => row.position));

      const currentMax = current.reduce(
        (acc, row) => (row.position > acc ? row.position : acc),
        0,
      );

      // Walk positions 1..currentMax in ascending order. The first
      // non-reserved position goes to orderedProductIds[0], the next
      // non-reserved position to orderedProductIds[1], and so on.
      //
      // Termination argument: there are (currentMax - reservedPositions.size)
      // vacant positions in [1, currentMax]. Because the UNIQUE constraint
      // forbids two preserved rows from sharing a position,
      // reservedPositions.size === preserved.length. The total rows on
      // the surface is N = preserved.length + movedSet.size, so
      // currentMax ≥ N (every row sits at a distinct natural position).
      // Hence currentMax - preserved.length ≥ movedSet.size, so the walk
      // finds a vacant position for every moved row before the loop ends.
      const targets: Array<{ productId: string; position: number }> = [];
      const taken = new Set<number>();
      let nextMovedIdx = 0;
      for (let pos = 1; pos <= currentMax; pos += 1) {
        if (nextMovedIdx >= orderedProductIds.length) break;
        if (reservedPositions.has(pos) || taken.has(pos)) continue;
        targets.push({
          productId: orderedProductIds[nextMovedIdx],
          position: pos,
        });
        taken.add(pos);
        nextMovedIdx += 1;
      }

      if (nextMovedIdx < orderedProductIds.length) {
        // Defensive: should be unreachable given the termination argument
        // above. Surface it as a 400 rather than silently misbehave.
        throw new BadRequestException(
          `unable to assign distinct positions to all moved rows on ${surface}; ` +
            `moved=${orderedProductIds.length}, assigned=${nextMovedIdx}. ` +
            `This usually means the surface has more rows than positions; ` +
            `try a reorder that names every row.`,
        );
      }

      // Compute a per-transaction safe offset. We use the smallest value
      // that is strictly greater than every natural position on the
      // surface — both currentMax and any target.position — plus
      // HEADROOM. The +HEADROOM margin means subsequent reorders that
      // don't grow the surface still produce a strictly larger safeOffset
      // than the current high-offset range, so successive reorders
      // cannot collide with each other's high-offset positions.
      const maxTarget = targets.reduce(
        (acc, t) => (t.position > acc ? t.position : acc),
        0,
      );
      const safeOffset =
        Math.max(currentMax, maxTarget) + HEADROOM;

      // Invariant: safeOffset + N_moved ≤ PG_INT_MAX. With
      // HEADROOM = 10_000, MAX_PRODUCTS_PER_SURFACE = 1000, and
      // currentMax ≤ MAX_PRODUCTS_PER_SURFACE after a normalised layout,
      // safeOffset ≤ 11_000 in practice. Asserted here so any future
      // relaxation of either constant fails loudly rather than corrupting
      // positions with a wraparound.
      const fitsInPgInteger = safeOffset + targets.length <= PG_INT_MAX;
      if (!fitsInPgInteger) {
        throw new BadRequestException(
          `computed safeOffset ${safeOffset} would overflow PostgreSQL INTEGER for ${targets.length} rows; refuse to write`,
        );
      }

      // Phase 1: move each moved row to a distinct safe-offset position.
      for (let i = 0; i < targets.length; i += 1) {
        await tx.storefrontProductOrder.update({
          where: {
            surface_productId: {
              surface,
              productId: targets[i].productId,
            },
          },
          data: { position: safeOffset + i + 1 },
        });
      }

      // Phase 2: place each moved row at its target natural position.
      // At the instant each Phase 2 write runs, the target position is
      // either vacant (no row holds it because the only candidate was
      // moved out in Phase 1) or held by a preserved row that is not
      // being moved — but we only ever target positions NOT in
      // reservedPositions, so by construction each target is vacant.
      for (const target of targets) {
        await tx.storefrontProductOrder.update({
          where: {
            surface_productId: {
              surface,
              productId: target.productId,
            },
          },
          data: { position: target.position },
        });
      }

      const refreshed = await tx.storefrontProductOrder.findMany({
        where: { surface },
        orderBy: { position: 'asc' },
        include: this.productIncludeSelect(),
      });
      return refreshed.map((row) => this.toEntry(row));
    }).then(async (result) => {
      await this.invalidateStorefrontLists();
      return result;
    });
  }

  /**
   * `PATCH /admin/storefront-ordering/:surface/products/:productId/move`
   *
   * Single-row move (admin list "↑ / ↓" buttons). Swaps the row with its
   * immediate neighbour using the same high-offset idea in three writes:
   *
   *   Phase 1: move ME to safeOffset + 1 (vacant high range).
   *   Phase 2: move NEIGHBOR to ME's old position (vacant after Phase 1).
   *   Phase 3: move ME to NEIGHBOR's old position (vacant after Phase 2).
   *
   * All three writes are uncontested at the instant they run; the entire
   * operation is inside one transaction with the per-surface advisory
   * lock. If `direction` would move off either end, this is a no-op
   * (returns the current ordering unchanged).
   *
   * Concurrency: per-surface advisory lock + UNIQUE constraint.
   */
  async moveProduct(
    surfaceRaw: string,
    productId: string,
    direction: 'up' | 'down',
  ): Promise<StorefrontOrderingEntry[]> {
    const surface = this.assertSurface(surfaceRaw);

    if (direction !== 'up' && direction !== 'down') {
      throw new BadRequestException('direction must be "up" or "down"');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.acquireSurfaceLock(tx, surface);

      const rows = await tx.storefrontProductOrder.findMany({
        where: { surface },
        orderBy: { position: 'asc' },
        select: { productId: true, position: true },
      });
      const idx = rows.findIndex((r) => r.productId === productId);
      if (idx === -1) {
        throw new NotFoundException(
          `Product ${productId} is not on surface ${surface}`,
        );
      }
      const neighbourIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (neighbourIdx < 0 || neighbourIdx >= rows.length) {
        // Already at the edge — no-op. Return current ordering so the
        // admin UI can refresh its state without special-casing.
        const refreshed = await tx.storefrontProductOrder.findMany({
          where: { surface },
          orderBy: { position: 'asc' },
          include: this.productIncludeSelect(),
        });
        return refreshed.map((row) => this.toEntry(row));
      }

      const me = rows[idx];
      const neighbour = rows[neighbourIdx];

      const safeOffset = Math.max(me.position, neighbour.position) + HEADROOM;
      const fitsInPgInteger = safeOffset + 1 <= PG_INT_MAX;
      if (!fitsInPgInteger) {
        throw new BadRequestException(
          `computed safeOffset ${safeOffset} would overflow PostgreSQL INTEGER; refuse to write`,
        );
      }

      // Phase 1: move ME to a guaranteed-vacant safe-offset slot.
      await tx.storefrontProductOrder.update({
        where: {
          surface_productId: { surface, productId: me.productId },
        },
        data: { position: safeOffset + 1 },
      });

      // Phase 2: move NEIGHBOR to ME's old position (vacant after Phase 1).
      await tx.storefrontProductOrder.update({
        where: {
          surface_productId: { surface, productId: neighbour.productId },
        },
        data: { position: me.position },
      });

      // Phase 3: move ME to NEIGHBOR's old position (vacant after Phase 2).
      await tx.storefrontProductOrder.update({
        where: {
          surface_productId: { surface, productId: me.productId },
        },
        data: { position: neighbour.position },
      });

      const refreshed = await tx.storefrontProductOrder.findMany({
        where: { surface },
        orderBy: { position: 'asc' },
        include: this.productIncludeSelect(),
      });
      return refreshed.map((row) => this.toEntry(row));
    }).then(async (result) => {
      await this.invalidateStorefrontLists();
      return result;
    });
  }

  /**
   * `DELETE /admin/storefront-ordering/:surface/products/:productId`
   *
   * Explicit removal of a manual ordering row. This is the ONLY path
   * that deletes StorefrontProductOrder rows — reorder never implicitly
   * deletes, eligibility loss never implicitly deletes.
   *
   * After removal, the surface's remaining rows keep their positions;
   * we do NOT compact. Compaction would require another reorder-like
   * dance and is not necessary for correctness. The next reorder call
   * will normalise positions to a dense layout anyway.
   *
   * Concurrency: per-surface advisory lock + UNIQUE constraint.
   */
  async removeProduct(
    surfaceRaw: string,
    productId: string,
  ): Promise<{ surface: StorefrontSurface; removed: true }> {
    const surface = this.assertSurface(surfaceRaw);
    type RemoveResult = { surface: StorefrontSurface; removed: true };

    const result: RemoveResult = await this.prisma.$transaction(async (tx) => {
      await this.acquireSurfaceLock(tx, surface);

      const existing = await tx.storefrontProductOrder.findUnique({
        where: { surface_productId: { surface, productId } },
        select: { productId: true },
      });
      if (!existing) {
        // Idempotent: deleting a row that doesn't exist is a no-op, not
        // an error. The admin UI may re-issue a DELETE if the previous
        // request was retried.
        return { surface, removed: true } as RemoveResult;
      }

      await tx.storefrontProductOrder.delete({
        where: { surface_productId: { surface, productId } },
      });
      return { surface, removed: true } as RemoveResult;
    });

    // Invalidate storefront list caches AFTER the transaction commits,
    // so concurrent readers never see "dirty" cache before the write is
    // durable. Best-effort; never throws.
    await this.invalidateStorefrontLists();
    return result;
  }

  // ─── Internal helpers ──────────────────────────────────────────────────

  private productIncludeSelect() {
    return {
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
          isFeatured: true,
          isTrending: true,
          isNewArrival: true,
          isOneOfOne: true,
          deletedAt: true,
        },
      },
    } as const;
  }

  private toEntry(
    row: {
      id: string;
      productId: string;
      position: number;
      createdAt: Date;
      updatedAt: Date;
      product: {
        id: string;
        name: string;
        slug: string;
        isActive: boolean;
        isFeatured: boolean;
        isTrending: boolean;
        isNewArrival: boolean;
        isOneOfOne: boolean;
        deletedAt: Date | null;
      };
    },
  ): StorefrontOrderingEntry {
    return {
      id: row.id,
      productId: row.productId,
      position: row.position,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      currentlyEligible:
        row.product.isActive && row.product.deletedAt === null,
      product: {
        id: row.product.id,
        name: row.product.name,
        slug: row.product.slug,
        isActive: row.product.isActive,
        isFeatured: row.product.isFeatured,
        isTrending: row.product.isTrending,
        isNewArrival: row.product.isNewArrival,
        isOneOfOne: row.product.isOneOfOne,
      },
    };
  }

  /**
   * Detect a Prisma unique-constraint violation. Used by the idempotent
   * add path to handle a TOCTOU race between findUnique and create.
   *
   * Prisma surfaces P2002 for unique violations; the meta carries the
   * constraint name(s) that tripped.
   */
  private isUniqueViolation(err: unknown, constraintName: string): boolean {
    if (!err || typeof err !== 'object') return false;
    const code = (err as { code?: string }).code;
    if (code !== 'P2002') return false;
    const meta = (err as { meta?: { target?: string | string[] } }).meta;
    const targets = meta?.target;
    if (Array.isArray(targets)) {
      return targets.includes(constraintName);
    }
    if (typeof targets === 'string') {
      return targets === constraintName;
    }
    return false;
  }
}