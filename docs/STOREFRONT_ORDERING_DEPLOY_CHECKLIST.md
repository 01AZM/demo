# Storefront Ordering — Deployment Checklist

Stage 4 implementation: manual ordering for **Shop**, **New Arrivals**, and **Best Sellers** surfaces, with independent admin controls and Redis cache invalidation. Trending is intentionally untouched. The Featured → Trending → Recent fallback in `apps/web` is unchanged.

## ⚠ Live database / runtime verification remains your responsibility

Database setup, schema application (`prisma migrate`), seeding, and live runtime smoke tests are **explicitly out of scope** for this assistant. All such operations must be performed by you against your dev / staging / production databases.

The verification done here is **static-only**:

| Check | Result |
|---|---|
| `tsc --noEmit` (apps/api) | ✅ Pass |
| `tsc --noEmit` (apps/admin) | ✅ Pass |
| Jest — storefront-ordering specs (45 tests) | ✅ 45/45 pass |
| Code review (controller, service, cache, DTO, UI) | ✅ No defects found |

Not verified by static audit (requires your live DB):
- Advisory lock acquisition behavior under real PG concurrency
- Cache invalidation propagating to storefront reads under real Redis traffic
- Eligibility predicate behavior with realistic `isActive / isNewArrival / isFeatured` flag combinations
- `StorefrontProductOrder` UNIQUE constraint enforcement
- Two-phase safe-offset write behavior with edge positions

---

## Pre-deploy prerequisites

These must already be true in your target environment. None of them are affected by this change.

1. **Prisma schema** contains the `StorefrontProductOrder` table with `(surface, productId)` and `(surface, position)` UNIQUE constraints. The migration that created this table has already been merged.
2. **API environment** has `DATABASE_URL` and `REDIS_URL` populated, plus `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` (≥ 32 chars).
3. **Admin app** has `NEXT_PUBLIC_API_URL` pointing at the API.
4. The `STOREFRONT_ORDERING` permission slug is granted to whichever staff tier should curate (typically ADMIN / MANAGER / SUPER_ADMIN). SUPER_ADMIN bypasses the slug check via `canAccessPage()`.

No env vars, no schema changes, no new secrets are introduced by this work.

---

## Deploy order

### 1. API deploy

Standard API deploy (`pnpm build` → GHCR image → host pull → restart). No DB migration runs as part of this deploy; the schema is already live.

After deploy, confirm `/health` returns 200 and the API logs show no module-init failures (specifically: `StorefrontListCache` must resolve `@InjectRedis()` from the global `RedisModule`).

### 2. Admin deploy

Standard Next.js admin deploy (`pnpm build` → Vercel). The new sidebar item appears under **Catalog → Storefront Ordering**.

---

## Post-deploy smoke test (your responsibility)

Run these against the deployed API and admin app. Each scenario is one admin action + one storefront read.

### A. Shop manual ordering

1. Admin: open `/catalog/storefront-ordering` → **Shop** tab.
2. Add a currently-active product to position 1.
3. Storefront: hit `/shop` → that product should appear first regardless of `createdAt`.
4. Add a second product — it should sit at position 2.

### B. New Arrivals manual ordering

1. Admin: switch to **New Arrivals** tab.
2. Try to add a product that has `isNewArrival = false` → expect **400 / no add** (eligibility gate).
3. Add a product where `isNewArrival = true` → expect **success**.
4. Storefront: `/` → New Arrivals rail should list the manually-positioned product first; Trending rail should be **unchanged**.

### C. Best Sellers manual ordering

1. Admin: switch to **Best Sellers** tab.
2. Try to add a product that has `isFeatured = false` → expect **400 / no add**.
3. Add a product where `isFeatured = true` → expect **success**.
4. Storefront: `/` → Best Sellers rail should list the manually-positioned product first. Trending fallback should still be reachable when the manual list is exhausted; Recent fallback should still work if both Featured and Trending are empty.

### D. Reorder + cache invalidation

1. Admin: on Shop, ↑ a product from position 4 → position 3.
2. Within 60 s, hit `/shop?page=1` → the new order must be visible (cache invalidated).
3. If `redis-cli KEYS 'product:list:*' 'product:featured' 'product:new-arrivals' 'product:trending'` is run within the window, the keys must be absent after the write.

### E. Ineligible product disappears from storefront, remains in admin

1. Admin: add product P (active + isFeatured) to Best Sellers.
2. In a separate admin tab, set P's `isFeatured = false`.
3. Back on Storefront Ordering → Best Sellers tab: P should still be listed, but with the **"Currently ineligible"** chip.
4. Storefront: Best Sellers rail should NOT show P.
5. Admin: re-set `isFeatured = true` → chip disappears, P re-appears in storefront (no row was deleted).

### F. Removing the final manual row restores fallback

1. Admin: Best Sellers tab — if only one product is on the surface, click **Remove** → confirm.
2. Storefront: Best Sellers rail should now fall back to the natural `isFeatured = true` order (or, if empty, Trending → Recent, which is unchanged code in `apps/web`).
3. Add the product back manually → manual order resumes.

### G. Homepage Best Sellers ordering / deduplication

1. Admin: add P (isFeatured) to position 1 of Best Sellers.
2. The natural Best Sellers query also includes P (same product is `isFeatured = true`).
3. Storefront: P must appear **exactly once** in the Best Sellers rail — the manual merge must dedup against the fallback set.
4. Trending rail must be unaffected.

---

## Rollback

Reverting the deploy is safe. The `StorefrontProductOrder` table can hold rows that nothing reads; if a stale row is left behind, the storefront will still surface the product (since manual rows win the merge, no row means natural fallback).

If the API deploy is reverted but the admin deploy is not:
- Admin: clicking **Save** on a reorder will succeed against the (rolled-back) API but the API will ignore the manual-ordering fields. No crash; just ineffective.
- Recommend rolling back both at once if a regression is observed.

No data migration is required to roll back.

---

## Files touched (for the PR review)

### Created
- `apps/api/src/modules/storefront-ordering/storefront-list-cache.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.module.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.controller.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.controller.spec.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.service.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.service.spec.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.dto.ts`
- `apps/api/src/modules/storefront-ordering/storefront-ordering.constants.ts`
- `apps/admin/lib/storefront-ordering.ts`
- `apps/admin/app/(dashboard)/catalog/storefront-ordering/page.tsx`
- `apps/admin/app/(dashboard)/catalog/storefront-ordering/_components/SurfacePickerModal.tsx`
- `apps/admin/app/(dashboard)/catalog/storefront-ordering/_components/RemoveConfirmModal.tsx`

### Modified
- `apps/api/src/app.module.ts` — register `StorefrontOrderingModule`
- `apps/api/src/modules/products/products.module.ts` — import `StorefrontOrderingModule`
- `apps/api/src/modules/products/products.service.ts` — manual-ordering merge into `findAll`, `findFeatured`, `findNewArrivals`; `findTrending` unchanged
- `apps/admin/lib/permissions.ts` — add `storefront-ordering` slug + href mapping
- `apps/admin/components/sidebar.tsx` — add Catalog → Storefront Ordering entry

### Not touched
- `apps/api/src/common/env.ts` — no new env vars
- `packages/database/**` — no schema changes
- Prisma migrations — none added
- `apps/web/**` — storefront code untouched (Featured → Trending → Recent fallback preserved)
- Production env files
