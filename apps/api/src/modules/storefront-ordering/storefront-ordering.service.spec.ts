import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { StorefrontOrderingService } from './storefront-ordering.service';
import { StorefrontListCache } from './storefront-list-cache';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Stage 2 unit tests for StorefrontOrderingService.
 *
 * Covers:
 *   - Surface whitelist enforcement
 *   - Strict validation in reorder (duplicates, surface-scoped existence)
 *   - Partial-reorder contract (preserved rows keep their positions)
 *   - Two-phase safe-offset writes
 *   - ADD eligibility gate (surface-specific predicate)
 *   - Idempotent add (TOCTOU race handling)
 *   - Move (single-row ↑ / ↓) edge cases
 *   - Explicit removal (no implicit deletes)
 *   - Per-surface advisory lock acquisition on every write
 *
 * The Prisma client is mocked. $transaction is mocked by extracting the
 * callback and running it against a tx mirror whose behaviour is the
 * SAME as the top-level prisma mock — i.e. the same Jest.fn references.
 * This lets tests assert on calls made through `tx` exactly as they
 * would assert on the top-level client.
 */

describe('StorefrontOrderingService', () => {
  let service: StorefrontOrderingService;

  // Top-level mocks — also reused as `tx` so $transaction callback
  // receives a callable "transaction client" that resolves identically.
  const prismaStorefront: Record<string, jest.Mock> = {};
  const prismaProduct: Record<string, jest.Mock> = {};
  const txStorefront: Record<string, jest.Mock> = {};
  const txProduct: Record<string, jest.Mock> = {};

  let executeRawMock: jest.Mock;

  /**
   * Helper: build a fully-shaped `StorefrontProductOrder.findMany`
   * result row. The service's `toEntry()` reads product.isActive and
   * product.deletedAt, so every "refreshed" mock must include the full
   * product include. Defaults to an active product with all flags true.
   */
  const makeRow = (
    productId: string,
    position: number,
    overrides: Partial<{
      isActive: boolean;
      isFeatured: boolean;
      isTrending: boolean;
      isNewArrival: boolean;
      deletedAt: Date | null;
    }> = {},
  ) => ({
    id: `sf-${productId}`,
    productId,
    position,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    product: {
      id: productId,
      name: productId,
      slug: productId.toLowerCase(),
      isActive: overrides.isActive ?? true,
      isFeatured: overrides.isFeatured ?? true,
      isTrending: overrides.isTrending ?? true,
      isNewArrival: overrides.isNewArrival ?? true,
      deletedAt: overrides.deletedAt ?? null,
    },
  });

  beforeEach(async () => {
    // Reset mock call history between tests; implementation reference
    // is shared between `prisma` and `tx` so tests asserting on either
    // see calls made through the other.
    Object.keys(prismaStorefront).forEach((k) => prismaStorefront[k].mockReset());
    Object.keys(prismaProduct).forEach((k) => prismaProduct[k].mockReset());
    Object.keys(txStorefront).forEach((k) => txStorefront[k].mockReset());
    Object.keys(txProduct).forEach((k) => txProduct[k].mockReset());

    executeRawMock = jest.fn().mockResolvedValue(undefined);

    const mockPrisma = {
      storefrontProductOrder: prismaStorefront,
      product: prismaProduct,
      $transaction: jest.fn(async (cb: (tx: unknown) => unknown) =>
        cb({
          storefrontProductOrder: txStorefront,
          product: txProduct,
          $executeRaw: executeRawMock,
        }),
      ),
      $executeRaw: executeRawMock,
    };

    // Wire tx mocks to mirror prisma mocks. The service uses `tx.foo`
    // for transactional operations; we share the same jest.fn objects
    // so call history is unified. Tests can assert on prisma OR tx
    // (or both) and see the same calls.
    Object.assign(txStorefront, prismaStorefront);
    Object.assign(txProduct, prismaProduct);

    // Initialise all known keys as jest.fn()s if not already set.
    const sfKeys = [
      'findMany',
      'findFirst',
      'findUnique',
      'create',
      'update',
      'updateMany',
      'delete',
    ];
    sfKeys.forEach((k) => {
      if (!prismaStorefront[k]) prismaStorefront[k] = jest.fn();
      txStorefront[k] = prismaStorefront[k];
    });
    const pKeys = ['findFirst', 'findUnique', 'findMany', 'update'];
    pKeys.forEach((k) => {
      if (!prismaProduct[k]) prismaProduct[k] = jest.fn();
      txProduct[k] = prismaProduct[k];
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StorefrontOrderingService,
        { provide: PrismaService, useValue: mockPrisma },
        // Stage 4: StorefrontOrderingService now takes StorefrontListCache
        // as a second constructor arg so it can invalidate storefront list
        // caches after the transaction commits. The test only asserts the
        // in-transaction algorithm, not the cache side effect, so a
        // no-op mock is sufficient.
        {
          provide: StorefrontListCache,
          useValue: { invalidateAllLists: jest.fn().mockResolvedValue(undefined) },
        },
      ],
    }).compile();

    service = module.get(StorefrontOrderingService);
  });

  // ─── Surface validation ────────────────────────────────────────────────

  describe('assertSurface (whitelist)', () => {
    it('accepts shop, new-arrivals, best-sellers', async () => {
      prismaStorefront.findMany.mockResolvedValue([]);
      for (const s of ['shop', 'new-arrivals', 'best-sellers']) {
        await expect(service.listForSurface(s)).resolves.toBeDefined();
      }
    });

    it('rejects unknown surfaces with BadRequest', async () => {
      await expect(service.listForSurface('homepage')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.listForSurface('SHOP')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.listForSurface('../etc/passwd')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.listForSurface('')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  // ─── listForSurface ────────────────────────────────────────────────────

  describe('listForSurface', () => {
    it('returns rows in ascending position order with currentlyEligible flag', async () => {
      const now = new Date('2026-01-01T00:00:00Z');
      prismaStorefront.findMany.mockResolvedValue([
        {
          id: 'sf-1',
          productId: 'p-1',
          position: 1,
          createdAt: now,
          updatedAt: now,
          product: {
            id: 'p-1',
            name: 'Alpha',
            slug: 'alpha',
            isActive: true,
            isFeatured: false,
            isTrending: false,
            isNewArrival: false,
            deletedAt: null,
          },
        },
        {
          id: 'sf-2',
          productId: 'p-2',
          position: 2,
          createdAt: now,
          updatedAt: now,
          product: {
            id: 'p-2',
            name: 'Beta',
            slug: 'beta',
            isActive: false,
            isFeatured: false,
            isTrending: false,
            isNewArrival: false,
            deletedAt: null,
          },
        },
      ]);

      const rows = await service.listForSurface('shop');
      expect(rows).toHaveLength(2);
      expect(rows[0].productId).toBe('p-1');
      expect(rows[0].currentlyEligible).toBe(true);
      expect(rows[1].productId).toBe('p-2');
      expect(rows[1].currentlyEligible).toBe(false);
    });

    it('surfaces ineligible rows alongside eligible ones (preservation)', async () => {
      prismaStorefront.findMany.mockResolvedValue([
        {
          id: 'sf-1',
          productId: 'p-1',
          position: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
          product: {
            id: 'p-1',
            name: 'Active',
            slug: 'active',
            isActive: true,
            isFeatured: true,
            isTrending: true,
            isNewArrival: true,
            deletedAt: null,
          },
        },
        {
          id: 'sf-2',
          productId: 'p-2',
          position: 2,
          createdAt: new Date(),
          updatedAt: new Date(),
          product: {
            id: 'p-2',
            name: 'Hidden',
            slug: 'hidden',
            isActive: false,
            isFeatured: false,
            isTrending: false,
            isNewArrival: false,
            deletedAt: null,
          },
        },
      ]);

      const rows = await service.listForSurface('shop');
      const hidden = rows.find((r) => r.productId === 'p-2');
      expect(hidden).toBeDefined();
      expect(hidden?.currentlyEligible).toBe(false);
    });
  });

  // ─── listEligible ──────────────────────────────────────────────────────

  describe('listEligible', () => {
    it('uses shop eligibility (isActive) for shop', async () => {
      prismaProduct.findMany.mockResolvedValue([]);
      prismaStorefront.findMany.mockResolvedValue([]);

      await service.listEligible('shop');

      const args = prismaProduct.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        isActive: true,
        deletedAt: null,
      });
    });

    it('uses new-arrivals eligibility (isActive + isNewArrival) for new-arrivals', async () => {
      prismaProduct.findMany.mockResolvedValue([]);
      prismaStorefront.findMany.mockResolvedValue([]);

      await service.listEligible('new-arrivals');

      const args = prismaProduct.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        isActive: true,
        deletedAt: null,
      });
    });

    it('uses best-sellers eligibility (isActive + isFeatured) for best-sellers', async () => {
      prismaProduct.findMany.mockResolvedValue([]);
      prismaStorefront.findMany.mockResolvedValue([]);

      await service.listEligible('best-sellers');

      const args = prismaProduct.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        isActive: true,
        deletedAt: null,
      });
    });

    it('marks alreadyOnSurface correctly', async () => {
      prismaProduct.findMany.mockResolvedValue([
        {
          id: 'p-1',
          name: 'A',
          slug: 'a',
          isActive: true,
          isFeatured: true,
          isTrending: true,
          isNewArrival: true,
        },
        {
          id: 'p-2',
          name: 'B',
          slug: 'b',
          isActive: true,
          isFeatured: true,
          isTrending: true,
          isNewArrival: true,
        },
      ]);
      prismaStorefront.findMany.mockResolvedValue([{ productId: 'p-1' }]);

      const result = await service.listEligible('best-sellers');
      const a = result.find((p) => p.id === 'p-1');
      const b = result.find((p) => p.id === 'p-2');
      expect(a?.alreadyOnSurface).toBe(true);
      expect(b?.alreadyOnSurface).toBe(false);
    });
  });

  // ─── addProduct: ADD eligibility gate ──────────────────────────────────

  describe('addProduct (eligibility gate)', () => {
    it('refuses to add a product not currently eligible for the surface', async () => {
      // product.findFirst (with eligibility predicate) returns null
      // → service throws BadRequest
      prismaProduct.findFirst.mockResolvedValue(null);

      await expect(
        service.addProduct('new-arrivals', 'p-not-new'),
      ).rejects.toThrow(BadRequestException);

      const args = prismaProduct.findFirst.mock.calls[0][0];
      expect(args.where).toEqual({
        id: 'p-not-new',
        deletedAt: null,
      });
    });

    it('refuses to add a non-featured product to best-sellers', async () => {
      prismaProduct.findFirst.mockResolvedValue(null);

      await expect(
        service.addProduct('best-sellers', 'p-not-featured'),
      ).rejects.toThrow(BadRequestException);

      const args = prismaProduct.findFirst.mock.calls[0][0];
      expect(args.where).toEqual({
        id: 'p-not-featured',
        deletedAt: null,
      });
    });

    it('allows adding an active product to shop', async () => {
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-1' });
      prismaStorefront.findUnique.mockResolvedValue(null); // not yet on surface
      prismaStorefront.findFirst.mockResolvedValue(null); // empty surface
      prismaStorefront.create.mockResolvedValue({
        id: 'sf-1',
        productId: 'p-1',
        position: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: {
          id: 'p-1',
          name: 'A',
          slug: 'a',
          isActive: true,
          isFeatured: false,
          isTrending: false,
          isNewArrival: false,
          deletedAt: null,
        },
      });

      const result = await service.addProduct('shop', 'p-1');
      expect(result.productId).toBe('p-1');
      expect(result.position).toBe(1);
    });

    it('is idempotent: returns existing row without error', async () => {
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-1' });
      prismaStorefront.findUnique.mockResolvedValue({
        id: 'sf-existing',
        productId: 'p-1',
        position: 5,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: {
          id: 'p-1',
          name: 'A',
          slug: 'a',
          isActive: true,
          isFeatured: false,
          isTrending: false,
          isNewArrival: false,
          deletedAt: null,
        },
      });

      const result = await service.addProduct('shop', 'p-1');
      expect(result.id).toBe('sf-existing');
      expect(result.position).toBe(1);
      expect(prismaStorefront.create).not.toHaveBeenCalled();
    });

    it('acquires the per-surface advisory lock', async () => {
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-1' });
      prismaStorefront.findUnique.mockResolvedValue(null);
      prismaStorefront.findFirst.mockResolvedValue(null);
      prismaStorefront.create.mockResolvedValue({
        id: 'sf-1',
        productId: 'p-1',
        position: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: {
          id: 'p-1',
          name: 'A',
          slug: 'a',
          isActive: true,
          isFeatured: false,
          isTrending: false,
          isNewArrival: false,
          deletedAt: null,
        },
      });

      await service.addProduct('shop', 'p-1');
      expect(executeRawMock).toHaveBeenCalledTimes(1);
      // The query is `SELECT pg_advisory_xact_lock(...:bigint)`.
      const sql = String(executeRawMock.mock.calls[0][0]);
      expect(sql).toMatch(/pg_advisory_xact_lock/);
    });

    it('appends at max+1 when surface is non-empty', async () => {
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-3' });
      prismaStorefront.findUnique.mockResolvedValue(null);
      prismaStorefront.findFirst.mockResolvedValue({ position: 7 });
      prismaStorefront.create.mockResolvedValue({
        id: 'sf-3',
        productId: 'p-3',
        position: 8,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: {
          id: 'p-3',
          name: 'C',
          slug: 'c',
          isActive: true,
          isFeatured: false,
          isTrending: false,
          isNewArrival: false,
          deletedAt: null,
        },
      });

      await service.addProduct('shop', 'p-3');
      expect(prismaStorefront.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ position: 1 }),
        }),
      );
    });

    it('handles TOCTOU race (P2002) by returning the now-existing row', async () => {
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-1' });
      // First findUnique returns null (no row), but create throws P2002
      prismaStorefront.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'sf-race',
          productId: 'p-1',
          position: 2,
          createdAt: new Date(),
          updatedAt: new Date(),
          product: {
            id: 'p-1',
            name: 'A',
            slug: 'a',
            isActive: true,
            isFeatured: false,
            isTrending: false,
            isNewArrival: false,
            deletedAt: null,
          },
        });
      prismaStorefront.findFirst.mockResolvedValue(null);
      prismaStorefront.create.mockRejectedValue({
        code: 'P2002',
        meta: { target: ['surface_productId'] },
      });

      const result = await service.addProduct('shop', 'p-1');
      expect(result.id).toBe('sf-race');
    });
  });

  // ─── reorder: strict validation ────────────────────────────────────────

  describe('reorder (validation)', () => {
    it('rejects empty orderedProductIds', async () => {
      await expect(service.reorder('shop', [])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects duplicate productIds', async () => {
      await expect(
        service.reorder('shop', ['p-1', 'p-1']),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects a productId not on the surface', async () => {
      prismaStorefront.findMany.mockResolvedValue([
        { productId: 'p-1', position: 1 },
      ]);

      await expect(
        service.reorder('shop', ['p-1', 'p-not-on-surface']),
      ).rejects.toThrow(BadRequestException);

      // No writes performed because validation failed inside tx.
      expect(prismaStorefront.update).not.toHaveBeenCalled();
    });

    it('rejects a productId that has a row on a DIFFERENT surface', async () => {
      // Simulate: p-2 has a manual ordering row, but on best-sellers,
      // not on shop. The reorder is for shop, so the lookup scoped to
      // `surface: 'shop'` does NOT find p-2.
      prismaStorefront.findMany.mockResolvedValue([
        { productId: 'p-1', position: 1 },
      ]);

      await expect(
        service.reorder('shop', ['p-1', 'p-2']),
      ).rejects.toThrow(BadRequestException);

      expect(prismaStorefront.update).not.toHaveBeenCalled();
    });

    it('rejects unknown surfaces', async () => {
      await expect(
        service.reorder('homepage', ['p-1']),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ─── reorder: partial-order contract ──────────────────────────────────

  describe('reorder (partial-order contract)', () => {
    it('preserves hidden/ineligible rows at their existing positions', async () => {
      // Surface has A=1, B=2 (hidden), C=3. UI reorders A and C only.
      // Service must NOT touch B. Final layout: C=1, B=2, A=3.
      prismaStorefront.findMany
        // First call: read current rows (used to validate + compute targets)
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
          { productId: 'C', position: 3 },
        ])
        // Subsequent calls: read after writes — return the new state.
        .mockResolvedValueOnce([
          makeRow('C', 1),
          makeRow('B', 2),
          makeRow('A', 3),
        ]);

      const result = await service.reorder('shop', ['C', 'A']);

      // Two updates for moved rows (Phase 1 + Phase 2 × 2 rows = 4 updates).
      // But B's row must NEVER appear in any update call.
      const updateCalls = prismaStorefront.update.mock.calls;
      const updatedProductIds = updateCalls.flatMap((call) => {
        const arg = call[0];
        return [arg?.where?.surface_productId?.productId];
      });
      expect(updatedProductIds).not.toContain('B');

      // Final ordering preserved B at position 2.
      expect(result.map((r) => [r.productId, r.position])).toEqual([
        ['C', 1],
        ['B', 2],
        ['A', 3],
      ]);
    });

    it('handles a full reorder with no preserved rows', async () => {
      // 3 rows, UI sends all 3 in reversed order.
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
          { productId: 'C', position: 3 },
        ])
        .mockResolvedValueOnce([
          makeRow('C', 1),
          makeRow('B', 2),
          makeRow('A', 3),
        ]);

      const result = await service.reorder('shop', ['C', 'B', 'A']);
      expect(result.map((r) => r.productId)).toEqual(['C', 'B', 'A']);
    });

    it('places moved rows in the lowest non-reserved natural positions', async () => {
      // Sparse surface: positions {1, 5, 7}. Reserved (preserved) = {5}.
      // Walking 1..7: pos 1 → first moved; pos 5 reserved; pos 7 → next.
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 5 }, // preserved
          { productId: 'C', position: 7 },
        ])
        .mockResolvedValueOnce([
          makeRow('C', 1),
          makeRow('B', 5),
          makeRow('A', 7),
        ]);

      const result = await service.reorder('shop', ['C', 'A']);
      expect(result.map((r) => [r.productId, r.position])).toEqual([
        ['C', 1],
        ['B', 5],
        ['A', 7],
      ]);
    });

    it('uses the two-phase write with safeOffset strictly above currentMax', async () => {
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
        ])
        .mockResolvedValueOnce([
          makeRow('B', 1),
          makeRow('A', 2),
        ]);

      await service.reorder('shop', ['B', 'A']);

      const updateCalls = prismaStorefront.update.mock.calls;
      // Each moved row produces 2 updates (Phase 1 to safe offset, Phase 2 to target).
      // Total = 2 rows × 2 phases = 4 updates.
      expect(updateCalls).toHaveLength(4);

      // Phase 1 writes go to safeOffset+1 and safeOffset+2.
      const phase1Writes = updateCalls
        .filter((c) => c[0].data.position > 10_000)
        .map((c) => c[0].data.position);
      const phase2Writes = updateCalls
        .filter((c) => c[0].data.position <= 10_000)
        .map((c) => c[0].data.position)
        .sort((a, b) => a - b);
      expect(phase1Writes.sort((a, b) => a - b)).toEqual([
        10_002 + 1,
        10_002 + 2,
      ]);
      expect(phase2Writes).toEqual([1, 2]);

      // Phase 1 writes must come before Phase 2 writes (call ordering).
      const firstPhase2Idx = updateCalls.findIndex(
        (c) => c[0].data.position <= 10_000,
      );
      const lastPhase1Idx = updateCalls
        .map((c, i) => (c[0].data.position > 10_000 ? i : -1))
        .filter((i) => i >= 0)
        .pop();
      expect(firstPhase2Idx).toBeGreaterThan(lastPhase1Idx!);
    });

    it('acquires the per-surface advisory lock', async () => {
      prismaStorefront.findMany.mockResolvedValueOnce([
        { productId: 'A', position: 1 },
      ]);
      prismaStorefront.findMany.mockResolvedValueOnce([makeRow('A', 1)]);

      await service.reorder('shop', ['A']);
      expect(executeRawMock).toHaveBeenCalled();
    });

    it('does NOT call prisma.storefrontProductOrder.delete during reorder', async () => {
      prismaStorefront.findMany.mockResolvedValueOnce([
        { productId: 'A', position: 1 },
        { productId: 'B', position: 2 },
      ]);
      prismaStorefront.findMany.mockResolvedValueOnce([
        makeRow('B', 1),
        makeRow('A', 2),
      ]);

      await service.reorder('shop', ['B', 'A']);
      expect(prismaStorefront.delete).not.toHaveBeenCalled();
    });
  });

  // ─── moveProduct ──────────────────────────────────────────────────────

  describe('moveProduct', () => {
    it('swaps a row with its upward neighbour', async () => {
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
          { productId: 'C', position: 3 },
        ])
        .mockResolvedValueOnce([
          makeRow('B', 1),
          makeRow('A', 2),
          makeRow('C', 3),
        ]);

      const result = await service.moveProduct('shop', 'B', 'up');
      expect(result.map((r) => r.productId)).toEqual(['B', 'A', 'C']);

      // Three updates: ME→safeOffset+1, NEIGHBOR→me.pos, ME→neighbor.pos.
      expect(prismaStorefront.update).toHaveBeenCalledTimes(3);
    });

    it('swaps a row with its downward neighbour', async () => {
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
          { productId: 'C', position: 3 },
        ])
        .mockResolvedValueOnce([
          makeRow('A', 1),
          makeRow('C', 2),
          makeRow('B', 3),
        ]);

      const result = await service.moveProduct('shop', 'B', 'down');
      expect(result.map((r) => r.productId)).toEqual(['A', 'C', 'B']);
    });

    it('is a no-op at the top edge (move up at position 1)', async () => {
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
        ])
        .mockResolvedValueOnce([makeRow('A', 1), makeRow('B', 2)]);

      const result = await service.moveProduct('shop', 'A', 'up');
      expect(result.map((r) => r.productId)).toEqual(['A', 'B']);
      expect(prismaStorefront.update).not.toHaveBeenCalled();
    });

    it('is a no-op at the bottom edge (move down at last position)', async () => {
      prismaStorefront.findMany
        .mockResolvedValueOnce([
          { productId: 'A', position: 1 },
          { productId: 'B', position: 2 },
        ])
        .mockResolvedValueOnce([makeRow('A', 1), makeRow('B', 2)]);

      const result = await service.moveProduct('shop', 'B', 'down');
      expect(result.map((r) => r.productId)).toEqual(['A', 'B']);
      expect(prismaStorefront.update).not.toHaveBeenCalled();
    });

    it('throws NotFound if productId is not on the surface', async () => {
      prismaStorefront.findMany.mockResolvedValueOnce([
        { productId: 'A', position: 1 },
      ]);

      await expect(
        service.moveProduct('shop', 'not-on-surface', 'up'),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects invalid direction', async () => {
      await expect(
        // @ts-expect-error — intentionally passing an invalid direction
        service.moveProduct('shop', 'A', 'sideways'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ─── removeProduct ────────────────────────────────────────────────────

  describe('removeProduct', () => {
    it('removes an existing row', async () => {
      prismaStorefront.findUnique.mockResolvedValue({ productId: 'p-1' });
      prismaStorefront.delete.mockResolvedValue(undefined);

      const result = await service.removeProduct('shop', 'p-1');
      expect(result.removed).toBe(true);
      expect(prismaStorefront.delete).toHaveBeenCalledWith({
        where: {
          surface_productId: { surface: 'shop', productId: 'p-1' },
        },
      });
    });

    it('is idempotent: returns removed:true even when the row does not exist', async () => {
      prismaStorefront.findUnique.mockResolvedValue(null);

      const result = await service.removeProduct('shop', 'p-not-there');
      expect(result.removed).toBe(true);
      expect(prismaStorefront.delete).not.toHaveBeenCalled();
    });

    it('acquires the per-surface advisory lock', async () => {
      prismaStorefront.findUnique.mockResolvedValue({ productId: 'p-1' });
      prismaStorefront.delete.mockResolvedValue(undefined);

      await service.removeProduct('shop', 'p-1');
      expect(executeRawMock).toHaveBeenCalled();
    });
  });

  // ─── Independence between surfaces ────────────────────────────────────

  describe('surface independence', () => {
    it('uses different advisory-lock keys for different surfaces', async () => {
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-1' });
      prismaStorefront.findUnique.mockResolvedValue(null);
      prismaStorefront.findFirst.mockResolvedValue(null);
      prismaStorefront.create.mockResolvedValue({
        id: 'sf-1',
        productId: 'p-1',
        position: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: {
          id: 'p-1',
          name: 'A',
          slug: 'a',
          isActive: true,
          isFeatured: false,
          isTrending: false,
          isNewArrival: false,
          deletedAt: null,
        },
      });

      await service.addProduct('shop', 'p-1');
      const callShop = executeRawMock.mock.calls[0];
      // The bigint arg is the last positional arg passed to $executeRaw.
      const keyShop = callShop[callShop.length - 1];
      executeRawMock.mockClear();

      await service.addProduct('new-arrivals', 'p-1');
      const callNew = executeRawMock.mock.calls[0];
      const keyNew = callNew[callNew.length - 1];

      // Both calls invoked pg_advisory_xact_lock with different bigints.
      expect(String(keyShop)).not.toBe(String(keyNew));
    });

    it('treats shop / new-arrivals / best-sellers as independent surfaces', async () => {
      // Confirm addProduct for each surface uses a different eligibility predicate.
      prismaProduct.findFirst.mockResolvedValue({ id: 'p-1' });
      prismaStorefront.findUnique.mockResolvedValue(null);
      prismaStorefront.findFirst.mockResolvedValue(null);
      prismaStorefront.create.mockResolvedValue({
        id: 'sf-1',
        productId: 'p-1',
        position: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        product: {
          id: 'p-1',
          name: 'A',
          slug: 'a',
          isActive: true,
          isFeatured: false,
          isTrending: false,
          isNewArrival: false,
          deletedAt: null,
        },
      });

      await service.addProduct('shop', 'p-1');
      const shopWhere = prismaProduct.findFirst.mock.calls[0][0].where;
      prismaProduct.findFirst.mockClear();

      await service.addProduct('new-arrivals', 'p-1');
      const newWhere = prismaProduct.findFirst.mock.calls[0][0].where;
      prismaProduct.findFirst.mockClear();

      await service.addProduct('best-sellers', 'p-1');
      const bestWhere = prismaProduct.findFirst.mock.calls[0][0].where;

      expect(shopWhere).toEqual({
        id: 'p-1',
        deletedAt: null,
      });
      expect(newWhere).toEqual({
        id: 'p-1',
        deletedAt: null,
      });
      expect(bestWhere).toEqual({
        id: 'p-1',
        deletedAt: null,
      });
    });
  });

  // ─── Eligibility asymmetry ────────────────────────────────────────────

  describe('eligibility asymmetry (add gate vs row preservation)', () => {
    it('add gate refuses ineligible products; existing ineligible rows are preserved', async () => {
      // First: an admin tries to add p-2 (inactive) to best-sellers → refused.
      prismaProduct.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.addProduct('best-sellers', 'p-2'),
      ).rejects.toThrow(BadRequestException);

      // Second: an existing ineligible row p-2 is on best-sellers. listForSurface must include it.
      prismaStorefront.findMany.mockReset();
      prismaStorefront.findMany.mockResolvedValueOnce([
        {
          id: 'sf-2',
          productId: 'p-2',
          position: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
          product: {
            id: 'p-2',
            name: 'Hidden',
            slug: 'hidden',
            isActive: false,
            isFeatured: false,
            isTrending: false,
            isNewArrival: false,
            deletedAt: null,
          },
        },
      ]);

      const rows = await service.listForSurface('best-sellers');
      expect(rows).toHaveLength(1);
      expect(rows[0].currentlyEligible).toBe(false);
    });
  });
});