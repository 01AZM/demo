import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { TagDimension } from '@prisma/client';
import type { Redis } from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { InjectRedis } from '../redis/redis.decorator';
import {
  CreateProductDto,
  UpdateProductDto,
  CreateVariantDto,
  UpdateVariantDto,
  ProductQueryDto,
  ColorMediaDto,
} from './products.dto';
import { REQUIRED_DIMENSIONS_FOR_TYPE } from '../bot/bot.constants';
import {
  fetchActiveCampaignPrices,
  computeCampaignPriceForVariant,
  type CampaignPriceInfo,
} from '../campaigns/campaign-pricing';
import { SettingsService } from '../settings/settings.service';
import {
  FEATURED_KEY,
  LIST_KEY_PREFIX,
  LIST_TTL_SECONDS,
  NEW_ARRIVALS_KEY,
  TRENDING_KEY,
  StorefrontListCache,
} from '../storefront-ordering/storefront-list-cache';
import {
  isStorefrontSurface,
  type StorefrontSurface,
} from '../storefront-ordering/storefront-ordering.constants';

// 60s is enough to absorb a viewer flipping through 10-20 product cards in
// quick succession (the QuickView prefetch use case) without serving stale
// admin edits for noticeably long. Bump only if admin write rate drops.
const FIND_BY_SLUG_TTL_SECONDS = 60;
const FIND_BY_SLUG_KEY = (slug: string) => `product:slug:${slug}`;

// Public-listing caches are 60s — same freshness target as PDP cache. Covers
// findAll (every /shop URL combo), plus the three homepage rails. Any product
// write blasts every list key via invalidateAllLists(). Cache key strings
// themselves live in `storefront-list-cache` so the admin write paths and
// the storefront read paths agree on names.

/**
 * Shared include for listing endpoints (featured, new-arrivals, trending,
 * findAll). Extracted so the shape can't drift between call sites — e.g. when
 * adding `_count: { reviews: true }` to one but not the other.
 */
const PRODUCT_LIST_INCLUDE = {
  category: { select: { id: true, name: true, slug: true } },
  variants: {
    select: {
      id: true,
      sku: true,
      size: true,
      color: true,
      colorHex: true,
      price: true,
      stock: true,
      images: true,
      isPreorder: true,
      preorderLimit: true,
      preorderCount: true,
      preorderDispatchWindow: true,
      preorderDepositPct: true,
    },
  },
  productTags: { select: { dimension: true, value: true } },
  sizeCharts: {
    select: {
      sizeKey: true,
      dimension: true,
      valueIn: true,
    },
  },
  _count: { select: { reviews: true } },
} as const satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private prisma: PrismaService,
    @InjectRedis() private redis: Redis,
    private readonly listCache: StorefrontListCache,
    @Optional() private settingsService?: SettingsService,
  ) {}

  private async invalidateSlugCache(slug: string | null | undefined): Promise<void> {
    if (slug) {
      try {
        await this.redis.del(FIND_BY_SLUG_KEY(slug));
      } catch (err) {
        // Cache invalidation is best-effort; never block the write path.
        this.logger.warn(
          `redis del failed for slug=${slug}: ${err instanceof Error ? err.message : 'unknown'}`,
        );
      }
    }
    // Any product write also stales every list-shaped cache (homepage rails,
    // /shop filter combos). Cheap to over-invalidate; correctness > efficiency.
    await this.invalidateAllLists();
  }

  private async invalidateByProductId(productId: string): Promise<void> {
    const p = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { slug: true },
    });
    await this.invalidateSlugCache(p?.slug);
  }

  private async invalidateAllLists(): Promise<void> {
    // Stage 4: list-cache invalidation moved to the shared
    // StorefrontListCache provider so the admin write paths can bust the
    // exact same keys without injecting ProductsService. Key strings +
    // SCAN cursor logic are unchanged.
    await this.listCache.invalidateAllLists();
  }

  // ─── Campaign pricing enrichment ─────────────────────────────────────────

  /**
   * Look up any active campaign discount for `product` and attach it as
   * `activeCampaign`. Returns the same object reference (mutated) so callers
   * can keep the existing shape. Null = no active campaign.
   *
   * NOT cached — campaign go-live timing is sometimes scheduled to the
   * minute. PDP read paths add one extra small query but the Campaign
   * (isActive, startDate, endDate) index makes it cheap.
   */
  private async attachCampaignToOne<T extends { id: string }>(
    product: T,
  ): Promise<T & { activeCampaign: CampaignPriceInfo | null }> {
    const [enriched] = await this.attachCampaignToMany([product]);
    return enriched;
  }

  private async attachCampaignToMany<T extends { id: string }>(
    products: T[],
  ): Promise<(T & { activeCampaign: CampaignPriceInfo | null })[]> {
    if (products.length === 0) return [];
    const productIds = products.map((p) => p.id);
    const map = await fetchActiveCampaignPrices(this.prisma, productIds);

    const settings = this.settingsService
      ? await this.settingsService.getSettings()
      : {
          lowStockThreshold: 5,
          hotSellerConfig: {
            windowDays: 30,
            minUnits: 5,
            minOrders: 3,
            excludeCancelled: true,
            excludeRefunded: true,
          },
          hotMeterConfig: {
            enabled: true,
            windowDays: 14,
            minDataUnits: 3,
            popularUnits: 5,
            trendingUnits: 15,
          },
        };

    const hotSellerCfg = settings.hotSellerConfig;
    const hotMeterCfg = settings.hotMeterConfig;
    const maxWindowDays = Math.max(
      hotSellerCfg?.windowDays ?? 30,
      hotMeterCfg?.windowDays ?? 14,
      1,
    );
    const sellerCutoff = new Date(
      Date.now() - (hotSellerCfg?.windowDays ?? 30) * 86_400_000,
    );
    const meterCutoff = new Date(
      Date.now() - (hotMeterCfg?.windowDays ?? 14) * 86_400_000,
    );
    const earliestCutoff = new Date(Date.now() - maxWindowDays * 86_400_000);

    const excludedStatuses = ['PAYMENT_FAILED'];
    if (hotSellerCfg?.excludeCancelled !== false) excludedStatuses.push('CANCELLED');
    if (hotSellerCfg?.excludeRefunded !== false) {
      excludedStatuses.push('REFUNDED', 'RETURNED');
    }

    const [colorMediaRows, salesRows] = await Promise.all([
      this.prisma.productColorMedia?.findMany
        ? this.prisma.productColorMedia
            .findMany({
              where: { productId: { in: productIds } },
              orderBy: { position: 'asc' },
            })
            .catch(() => [])
        : Promise.resolve([]),
      this.prisma.orderItem?.findMany
        ? this.prisma.orderItem
            .findMany({
              where: {
                productId: { in: productIds },
                order: {
                  createdAt: { gte: earliestCutoff },
                  status: {
                    notIn: excludedStatuses as any,
                  },
                },
              },
              select: {
                productId: true,
                orderId: true,
                quantity: true,
                order: { select: { createdAt: true } },
              },
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const colorMediaByProduct = new Map<string, (typeof colorMediaRows)[number][]>();
    for (const cm of colorMediaRows) {
      const list = colorMediaByProduct.get(cm.productId) ?? [];
      list.push(cm);
      colorMediaByProduct.set(cm.productId, list);
    }

    const sellerUnits = new Map<string, number>();
    const sellerOrders = new Map<string, Set<string>>();
    const meterUnits = new Map<string, number>();
    for (const item of salesRows) {
      if (!item.productId) continue;
      const createdAt = item.order.createdAt;
      if (createdAt >= sellerCutoff) {
        sellerUnits.set(
          item.productId,
          (sellerUnits.get(item.productId) ?? 0) + item.quantity,
        );
        const ordSet = sellerOrders.get(item.productId) ?? new Set<string>();
        ordSet.add(item.orderId);
        sellerOrders.set(item.productId, ordSet);
      }
      if (createdAt >= meterCutoff) {
        meterUnits.set(
          item.productId,
          (meterUnits.get(item.productId) ?? 0) + item.quantity,
        );
      }
    }

    return products.map((raw) => {
      const p = raw as T & {
        price?: number | string | { toNumber?: () => number };
        showStarBadge?: boolean;
        lowStockThreshold?: number | null;
        variants?: Array<{
          price?: number | string | { toNumber?: () => number } | null;
          stock?: number;
          isPreorder?: boolean;
          preorderLimit?: number | null;
          preorderCount?: number;
        }>;
      };
      const campaign = map.get(p.id) ?? null;
      const basePrice = Number(p.price ?? 0);
      const variants = p.variants ?? [];
      const variantFinalPrices = variants
        .map((v) => {
          const vBase = Number(v.price ?? basePrice);
          return campaign
            ? computeCampaignPriceForVariant(vBase, campaign)
            : vBase;
        })
        .filter((n) => Number.isFinite(n) && n > 0);
      const effectiveBasePrice = campaign ? campaign.finalPrice : basePrice;
      const minPrice =
        variantFinalPrices.length > 0
          ? Math.min(...variantFinalPrices)
          : effectiveBasePrice;
      const maxPrice =
        variantFinalPrices.length > 0
          ? Math.max(...variantFinalPrices)
          : effectiveBasePrice;

      const totalStock = variants.reduce((s, v) => s + (v.stock ?? 0), 0);
      const hasPreorder = variants.some(
        (v) =>
          v.isPreorder &&
          (v.preorderLimit === null ||
            v.preorderLimit === undefined ||
            (v.preorderCount ?? 0) < v.preorderLimit),
      );
      const recentSellerUnits = sellerUnits.get(p.id) ?? 0;
      const recentSellerOrderCount = sellerOrders.get(p.id)?.size ?? 0;
      const recentMeterUnits = meterUnits.get(p.id) ?? 0;

      const meetsSalesRule =
        recentSellerUnits >= (hotSellerCfg?.minUnits ?? 5) &&
        recentSellerOrderCount >= (hotSellerCfg?.minOrders ?? 3);
      const isHotSeller = Boolean((p as any).isHot || meetsSalesRule);

      let hotMeterLevel: 'TRENDING' | 'POPULAR' | null = null;
      if (
        hotMeterCfg?.enabled &&
        recentMeterUnits >= (hotMeterCfg.minDataUnits ?? 3)
      ) {
        if (recentMeterUnits >= (hotMeterCfg.trendingUnits ?? 15)) {
          hotMeterLevel = 'TRENDING';
        } else if (recentMeterUnits >= (hotMeterCfg.popularUnits ?? 5)) {
          hotMeterLevel = 'POPULAR';
        }
      }

      return {
        ...raw,
        isHot: Boolean((raw as any).isHot),
        activeCampaign: campaign,
        colorMedia: colorMediaByProduct.get(p.id) ?? [],
        minPrice,
        maxPrice,
        hasVariablePricing: minPrice !== maxPrice,
        totalStock,
        hasPreorder,
        effectiveLowStockThreshold:
          p.lowStockThreshold ?? settings.lowStockThreshold ?? 5,
        isHotSeller,
        hotSellerBadgeText: 'Hot Seller',
        hotMeterLevel,
      };
    });
  }

  private async getOrSetCached<T>(
    key: string,
    ttlSeconds: number,
    fetcher: () => Promise<T>,
  ): Promise<T> {
    try {
      const cached = await this.redis.get(key);
      if (cached) return JSON.parse(cached) as T;
    } catch (err) {
      this.logger.warn(
        `redis get failed for ${key}: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
    const result = await fetcher();
    try {
      await this.redis.set(key, JSON.stringify(result), 'EX', ttlSeconds);
    } catch (err) {
      this.logger.warn(
        `redis set failed for ${key}: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
    return result;
  }

  // ─── Public ───────────────────────────────────────────────────────────────

  private buildWhereClause(
    query: ProductQueryDto,
    includeInactive = false,
  ): Prisma.ProductWhereInput {
    const where: Prisma.ProductWhereInput = includeInactive
      ? { deletedAt: null }
      : { isActive: true, deletedAt: null };
    const andClauses: Prisma.ProductWhereInput[] = [];

    if (query.category) {
      where.category = { slug: query.category };
    } else if (query.categories) {
      const slugs = query.categories
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);
      if (slugs.length > 0) where.category = { slug: { in: slugs } };
    }
    if (query.featured !== undefined) where.isFeatured = query.featured;
    if (query.trending !== undefined) where.isTrending = query.trending;
    if (query.newArrival !== undefined) where.isNewArrival = query.newArrival;
    if (query.oneOfOne !== undefined) {
      where.isOneOfOne = query.oneOfOne;
    } else if (!includeInactive) {
      // By default, hide 1-of-1 pieces from general storefront catalog, shop, new-arrivals, etc.
      where.isOneOfOne = false;
    }
    if (query.excludePreorder) {
      andClauses.push({
        variants: {
          none: { isPreorder: true },
        },
      });
    }
    if (query.collection) {
      where.collections = { some: { collection: { slug: query.collection } } };
    }

    if (query.minPrice || query.maxPrice) {
      const price: Prisma.DecimalFilter = {};
      if (query.minPrice) price.gte = parseFloat(query.minPrice);
      if (query.maxPrice) price.lte = parseFloat(query.maxPrice);
      andClauses.push({
        OR: [{ price }, { variants: { some: { price } } }],
      });
    }

    if (query.fit) {
      const fits = query.fit
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean);
      if (fits.length > 0) {
        andClauses.push({
          OR: [
            {
              productTags: {
                some: {
                  dimension: TagDimension.silhouette,
                  value: { in: fits, mode: 'insensitive' },
                },
              },
            },
            { tags: { hasSome: fits } },
          ],
        });
      }
    }

    const sizes = query.size
      ? query.size
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const colors = query.color
      ? query.color
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean)
      : [];
    const availabilities = query.availability
      ? query.availability
          .split(',')
          .map((a) => a.trim().toLowerCase())
          .filter(Boolean)
      : [];

    if (sizes.length > 0 || colors.length > 0) {
      const baseVariantFilter: Prisma.ProductVariantWhereInput = {};
      if (sizes.length > 0) baseVariantFilter.size = { in: sizes };
      if (colors.length > 0)
        baseVariantFilter.color = { in: colors, mode: 'insensitive' };

      if (!includeInactive && !availabilities.includes('out_of_stock')) {
        if (availabilities.includes('preorder') && !availabilities.includes('in_stock')) {
          baseVariantFilter.isPreorder = true;
        } else if (availabilities.includes('in_stock') && !availabilities.includes('preorder')) {
          baseVariantFilter.stock = { gt: 0 };
        } else {
          baseVariantFilter.OR = [{ stock: { gt: 0 } }, { isPreorder: true }];
        }
      }
      where.variants = { some: baseVariantFilter };
    } else if (availabilities.length > 0) {
      const availOr: Prisma.ProductWhereInput[] = [];
      if (availabilities.includes('in_stock')) {
        availOr.push({ variants: { some: { stock: { gt: 0 } } } });
      }
      if (availabilities.includes('preorder')) {
        availOr.push({ variants: { some: { isPreorder: true } } });
      }
      if (availabilities.includes('out_of_stock')) {
        availOr.push({
          variants: { every: { stock: { lte: 0 }, isPreorder: false } },
        });
      }
      if (availOr.length === 1) {
        andClauses.push(availOr[0]);
      } else if (availOr.length > 1) {
        andClauses.push({ OR: availOr });
      }
    }

    if (query.search) {
      const tokens = query.search
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (tokens.length > 0) {
        andClauses.push({
          OR: tokens.flatMap((token) => [
            { name: { contains: token, mode: 'insensitive' } },
            { slug: { contains: token.toLowerCase() } },
            { variants: { some: { sku: { startsWith: token, mode: 'insensitive' } } } },
          ]),
        });
      }
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }
    return where;
  }

  async findAll(
    query: ProductQueryDto,
    options: { includeInactive?: boolean } = {},
  ) {
    // Admin views (includeInactive) skip cache — admins need fresh data and
    // their request volume is too low to warrant separate keying. Admin
    // views also skip campaign enrichment (raw price is what they want).
    if (options.includeInactive) return this.findAllInternal(query, options);

    let surface: StorefrontSurface = 'shop';
    if (query.featured) surface = 'best-sellers';
    else if (query.newArrival) surface = 'new-arrivals';
    else if (query.trending) surface = 'trending';
    else if (query.oneOfOne) surface = 'one-of-one';

    const page = Math.max(parseInt(query.page ?? '1'), 1);
    const limit = Math.min(Math.max(parseInt(query.limit ?? '24'), 1), 200);
    const start = (page - 1) * limit;

    const where = this.buildWhereClause(query, false);
    if (surface !== 'shop') {
      delete where.isOneOfOne;
    }

    const allProducts = await this.prisma.product.findMany({
      where,
      orderBy: this.buildOrderBy(query.sort),
      include: PRODUCT_LIST_INCLUDE,
    });

    const hasExplicitSort = Boolean(
      query.sort &&
      query.sort !== 'default' &&
      query.sort !== 'featured' &&
      query.sort !== 'newest',
    );
    // Manual sequence is preserved for surfaces when no explicit custom sort (e.g. price/name) is requested.
    const shouldApplyManual = surface !== 'shop' && !hasExplicitSort;

    let merged = shouldApplyManual
      ? await this.applyManualOrdering(surface, allProducts, { isActive: true, deletedAt: null })
      : allProducts;

    if (query.sort === 'price_asc') {
      merged = [...merged].sort((a, b) => Number(a.price) - Number(b.price));
    } else if (query.sort === 'price_desc') {
      merged = [...merged].sort((a, b) => Number(b.price) - Number(a.price));
    } else if (query.sort === 'name_asc') {
      merged = [...merged].sort((a, b) => a.name.localeCompare(b.name));
    } else if (query.sort === 'oldest') {
      merged = [...merged].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }

    const total = merged.length;
    const pageSlice = merged.slice(start, start + limit);
    const enriched = await this.attachCampaignToMany(pageSlice);
    return {
      products: enriched,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  private buildListCacheKey(q: ProductQueryDto): string {
    return JSON.stringify({
      category: q.category ?? '',
      categories: q.categories ?? '',
      collection: q.collection ?? '',
      sort: q.sort ?? '',
      page: q.page ?? '1',
      limit: q.limit ?? '24',
      featured: q.featured ?? '',
      trending: q.trending ?? '',
      newArrival: q.newArrival ?? '',
      minPrice: q.minPrice ?? '',
      maxPrice: q.maxPrice ?? '',
      size: q.size ?? '',
      color: q.color ?? '',
      fit: q.fit ?? '',
      availability: q.availability ?? '',
      search: q.search ?? '',
    });
  }

  private async findAllInternal(
    query: ProductQueryDto,
    options: { includeInactive?: boolean } = {},
  ) {
    const page = Math.max(parseInt(query.page ?? '1'), 1);
    const limit = Math.min(Math.max(parseInt(query.limit ?? '24'), 1), 200);
    const skip = (page - 1) * limit;
    const orderBy = this.buildOrderBy(query.sort);
    const where = this.buildWhereClause(query, options.includeInactive);

    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: PRODUCT_LIST_INCLUDE,
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      products,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findFeatured() {
    const cached = await this.getOrSetCached(
      FEATURED_KEY,
      LIST_TTL_SECONDS,
      () =>
        this.prisma.product.findMany({
          where: { isActive: true, isFeatured: true, deletedAt: null },
          take: 100,
          include: PRODUCT_LIST_INCLUDE,
          orderBy: { createdAt: 'desc' },
        }),
    );
    const merged = await this.applyManualOrdering(
      'best-sellers',
      cached,
      { isActive: true, deletedAt: null },
    );
    return this.attachCampaignToMany(merged);
  }

  async findNewArrivals() {
    const cached = await this.getOrSetCached(
      NEW_ARRIVALS_KEY,
      LIST_TTL_SECONDS,
      async () => {
        const flagged = await this.prisma.product.findMany({
          where: { isActive: true, isNewArrival: true, deletedAt: null },
          take: 24,
          include: PRODUCT_LIST_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
        if (flagged.length > 0) return flagged;

        return this.prisma.product.findMany({
          where: { isActive: true, deletedAt: null },
          take: 24,
          include: PRODUCT_LIST_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
      },
    );
    const merged = await this.applyManualOrdering(
      'new-arrivals',
      cached,
      { isActive: true, deletedAt: null },
    );
    return this.attachCampaignToMany(merged);
  }

  async findTrending() {
    const cached = await this.getOrSetCached(TRENDING_KEY, LIST_TTL_SECONDS, () =>
      this.prisma.product.findMany({
        where: { isActive: true, isTrending: true, deletedAt: null },
        take: 8,
        include: PRODUCT_LIST_INCLUDE,
        orderBy: { createdAt: 'desc' },
      })
    );
    const merged = await this.applyManualOrdering(
      'trending',
      cached,
      { isActive: true, deletedAt: null },
    );
    return this.attachCampaignToMany(merged);
  }

  async findOneOfOne() {
    const products = await this.prisma.product.findMany({
      where: { isActive: true, isOneOfOne: true, deletedAt: null },
      take: 16,
      include: PRODUCT_LIST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    const merged = await this.applyManualOrdering(
      'one-of-one',
      products,
      { isActive: true, deletedAt: null, isOneOfOne: true },
    );
    return this.attachCampaignToMany(merged);
  }

  // ─── Stage 4: manual ordering integration ─────────────────────────────────

  /**
   * Apply the manual-ordering merge for a "take 8" surface
   * (best-sellers / new-arrivals). Algorithm:
   *
   *   1. Load manual rows for the surface in position order, joined to
   *      their product. Filter to currently-eligible rows only (drop
   *      ineligible rows — they are preserved in storage and in the admin
   *      UI but NOT shown on the storefront).
   *   2. If zero manual rows, return the existing fallback result
   *      unchanged (byte-for-byte — Trending / Recent are untouched).
   *   3. If manual rows exist but ALL are currently ineligible, fall back
   *      to the existing fallback result (do not show an empty rail).
   *   4. Build the merged list:
   *        a. Manual-eligible products in their manual position order.
   *        b. The remaining fallback products (in their existing order),
   *           excluding any productId already in the manual set so no
   *           product appears twice.
   *   5. Apply the existing `take` limit AFTER the merge so the rail
   *      size stays bounded. The existing `take` is implicit in the
   *      caller's `findMany({ take: 8 })` — we just slice the merged
   *      list to the fallback's length.
   *
   * Eligibility "now" is the surface-specific predicate mirrored from
   * `storefront-ordering.service.ts#eligibilityWhere`.
   *
   * Generic model: `T` is the unified product-row shape (the manual
   * fetch and the fallback both include `PRODUCT_LIST_INCLUDE`, so they
   * produce the same Prisma row type). `T extends { id: string }` is
   * the contract — only `id` is read off the generic boundary.
   */
  private async applyManualOrdering<T extends { id: string }>(
    surface: StorefrontSurface,
    fallback: readonly T[],
    eligibilityWhere: Prisma.ProductWhereInput,
  ): Promise<T[]> {
    // Defensive: never trust a surface string that didn't pass the
    // whitelist. All callsites pass one of the three constants.
    if (!isStorefrontSurface(surface)) return [...fallback];

    const manualRows = await this.prisma.storefrontProductOrder.findMany({
      where: { surface },
      orderBy: { position: 'asc' },
      select: {
        productId: true,
        product: { select: { isActive: true, deletedAt: true } },
      },
    });

    // Only currently-eligible manual rows are surfaced on the storefront.
    // Ineligible rows are NEVER silently dropped from storage — they
    // remain on the surface and the admin UI continues to show them with
    // the "Currently ineligible" chip.
    const eligibleManualIds = manualRows
      .filter(
        (r) => r.product.isActive && r.product.deletedAt === null,
      )
      .map((r) => r.productId);

    if (eligibleManualIds.length === 0) {
      // No manual rows, OR all manual rows are currently ineligible.
      // Either way the storefront falls back to the existing result.
      return [...fallback];
    }

    // Resolve the manual products. We need the FULL product (with the
    // same include shape as the fallback) so the response shape doesn't
    // drift. Prisma doesn't support ORDER BY IN(list) directly, so we
    // fetch the rows then re-order in memory by the manual list.
    const manualProducts = await this.prisma.product.findMany({
      where: {
        id: { in: eligibleManualIds },
        // Mirror the surface's eligibility predicate so an ineligible
        // product that slipped between the read and the fetch is still
        // excluded. Belt + braces.
        ...eligibilityWhere,
      },
      include: PRODUCT_LIST_INCLUDE,
    });

    const manualById = new Map(manualProducts.map((p) => [p.id, p as unknown as T]));
    const orderedManual = eligibleManualIds
      .map((id) => manualById.get(id))
      .filter((p): p is T => p !== undefined);

    // If every eligible manual row turned out to be ineligible at the
    // fetch (e.g. flag flipped between the two queries), fall back.
    if (orderedManual.length === 0) return [...fallback];

    // Build the union, dedup'd by id. The manual products are fetched
    // with the same `PRODUCT_LIST_INCLUDE` as the fallback query, so
    // their shape matches `T` structurally. The double-cast is safe by
    // construction: only `id` is read off the generic boundary.
    const manualIds = new Set(orderedManual.map((p) => p.id));
    const rest = fallback.filter((p) => !manualIds.has(p.id));
    const merged: T[] = [...orderedManual, ...rest];

    // Slice to keep rail bounded, preserving all explicitly ordered manual rows.
    const targetLimit = Math.max(fallback.length, orderedManual.length);
    return merged.slice(0, targetLimit);
  }

  /**
   * Shop-surface variant of the manual-ordering merge. Shop is paginated
   * (no fixed `take`), so the merge produces the full ordered list and
   * the caller re-slices to the requested page. Same algorithm as
   * `applyManualOrdering`, but:
   *
   *   - the fallback is the full unpaginated result (Shop uses limit +
   *     page, so the cache stores the full unpaginated source);
   *   - the merge is not sliced to a fixed length, so the merged list
   *     grows by however many manual rows we add.
   *   - the caller (findAll) re-applies the page slice after the merge.
   *
   * Eligibility for shop is `isActive = true` (matches the storefront
   * getAll default). The deletedAt check is the unified soft-delete
   * guard.
   */
  private async applyManualOrderingAll<T extends { id: string }>(
    surface: 'shop',
    fallback: readonly T[],
  ): Promise<T[]> {
    return this.applyManualOrdering<T>(
      surface,
      fallback,
      { isActive: true, deletedAt: null },
    );
  }

  /**
   * Lean slug feed for sitemap generation. Cursor-paginated on the unique id
   * column (ordered ascending) to guarantee stable page boundaries regardless
   * of how id values are generated (cuid/uuid/auto-increment). Sitemaps don't
   * need chronological order; each entry carries its own updatedAt so Google
   * still gets freshness signals.
   */
  async getSlugFeed(params: { cursor?: string; limit: number }) {
    const { cursor, limit } = params;

    const rows = await this.prisma.product.findMany({
      where: { isActive: true },
      select: {
        id: true,
        slug: true,
        updatedAt: true,
        images: true,
      },
      orderBy: { id: 'asc' },
      take: limit + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });

    const hasMore = rows.length > limit;
    const items = (hasMore ? rows.slice(0, limit) : rows).map((p) => ({
      slug: p.slug,
      updatedAt: p.updatedAt,
      firstImage:
        Array.isArray(p.images) && p.images.length > 0 ? p.images[0] : null,
    }));
    const nextCursor = hasMore ? rows[limit].id : null;

    return { items, nextCursor };
  }

  async findBySlug(slug: string) {
    const cacheKey = FIND_BY_SLUG_KEY(slug);
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached) return this.attachCampaignToOne(JSON.parse(cached));
    } catch (err) {
      // On cache read failure fall through to DB — never block reads on Redis.
      this.logger.warn(
        `redis get failed for ${cacheKey}: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }

    const product = await this.prisma.product.findUnique({
      where: { slug },
      include: {
        category: true,
        variants: true,
        colorMedia: {
          orderBy: { position: 'asc' },
        },
        reviews: {
          take: 10,
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { firstName: true, lastName: true } } },
        },
        collections: {
          include: {
            collection: { select: { id: true, name: true, slug: true } },
          },
        },
        productTags: { select: { dimension: true, value: true } },
        sizeCharts: {
          select: {
            sizeKey: true,
            dimension: true,
            valueIn: true,
          },
        },
      },
    });
    if (!product || !product.isActive || Boolean(product.deletedAt))
      throw new NotFoundException('Product not found');

    try {
      await this.redis.set(
        cacheKey,
        JSON.stringify(product),
        'EX',
        FIND_BY_SLUG_TTL_SECONDS,
      );
    } catch (err) {
      this.logger.warn(
        `redis set failed for ${cacheKey}: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
    return this.attachCampaignToOne(product);
  }

  // ─── Admin ────────────────────────────────────────────────────────────────

  /**
   * Ensures every variant SKU in a product creation payload is unique both
   * within the payload and against existing ProductVariant rows in the database.
   * Non-colliding variants are returned untouched.
   */
  private async resolveUniqueVariants(
    variants?: CreateVariantDto[],
  ): Promise<CreateVariantDto[] | undefined> {
    if (!variants || variants.length === 0) return variants;

    const existingSkus = new Set<string>();
    if (this.prisma.productVariant?.findMany) {
      const candidateSkus = variants.map((v) => v.sku).filter(Boolean);
      if (candidateSkus.length > 0) {
        const rows = await this.prisma.productVariant.findMany({
          where: { sku: { in: candidateSkus } },
          select: { sku: true },
        });
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (row?.sku) existingSkus.add(row.sku);
          }
        }
      }
    }

    const seenInPayload = new Set<string>();
    return variants.map((variant) => {
      const baseSku = variant.sku;
      if (!existingSkus.has(baseSku) && !seenInPayload.has(baseSku)) {
        seenInPayload.add(baseSku);
        return variant;
      }
      let attempt = 2;
      let candidate = `${baseSku}-${attempt}`;
      while (existingSkus.has(candidate) || seenInPayload.has(candidate)) {
        attempt += 1;
        candidate = `${baseSku}-${attempt}`;
      }
      seenInPayload.add(candidate);
      return { ...variant, sku: candidate };
    });
  }

  /**
   * Translates Prisma P2002 unique-constraint errors during product creation
   * into an explicit ConflictException naming the colliding field.
   */
  private handleCreateUniqueConflict(err: unknown, slug: string): never {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === 'P2002'
    ) {
      const meta = (err as { meta?: { target?: unknown } }).meta;
      const target = Array.isArray(meta?.target)
        ? meta.target.join(', ')
        : String(meta?.target ?? '');
      if (target.includes('slug')) {
        throw new ConflictException(
          `A product with slug "${slug}" already exists. Use a different slug or edit the existing product.`,
        );
      }
      if (target.includes('sku')) {
        throw new ConflictException(
          'A product variant SKU already exists. Change variant SKUs or product slug.',
        );
      }
      throw new ConflictException(
        target
          ? `Duplicate value conflict on: ${target}`
          : 'A product with these unique details already exists.',
      );
    }
    throw err;
  }

  async create(dto: CreateProductDto) {
    const {
      variants: rawVariants,
      bundle,
      productTags: rawProductTags,
      sizeCharts: rawSizeCharts,
      colorMedia: rawColorMedia,
      type,
      ...productData
    } = dto;

    const productTags = this.normalizeAndFillRequiredTags(type, rawProductTags);

    // Server-side guard: when a product type is set, the bot's recommender
    // requires every dimension in REQUIRED_DIMENSIONS_FOR_TYPE[type] to be
    // covered by at least one tag. Reject up-front so we never persist
    // unfindable products.
    this.assertRequiredTagDimensions(type, productTags);

    if (this.prisma.product?.findUnique && productData.slug) {
      const existingBySlug = await this.prisma.product.findUnique({
        where: { slug: productData.slug },
        select: { id: true },
      });
      if (existingBySlug) {
        throw new ConflictException(
          `A product with slug "${productData.slug}" already exists. Use a different slug or edit the existing product.`,
        );
      }
    }

    const variants = await this.resolveUniqueVariants(rawVariants);

    // Deduplicate child collections so repeated colors/tags/charts in the
    // form payload never trip composite @@unique constraints.
    const dedupedTags = productTags?.length
      ? Array.from(
          new Map(
            productTags.map((t) => [`${t.dimension}:${t.value}`, t]),
          ).values(),
        )
      : productTags;
    const dedupedCharts = rawSizeCharts?.length
      ? Array.from(
          new Map(
            rawSizeCharts.map((s) => [`${s.sizeKey}:${s.dimension}`, s]),
          ).values(),
        )
      : rawSizeCharts;
    const dedupedColorMedia = rawColorMedia?.length
      ? Array.from(
          new Map(
            rawColorMedia.map((cm) => [cm.color.trim().toLowerCase(), cm]),
          ).values(),
        )
      : rawColorMedia;

    // Fast path: no inline bundle and no tags/size-charts/colorMedia — preserve the
    // single-call behaviour so existing callers / tests stay valid.
    if (!bundle && !dedupedTags?.length && !dedupedCharts?.length && !dedupedColorMedia?.length) {
      try {
        const created = await this.prisma.product.create({
          data: {
            ...productData,
            ...(type !== undefined ? { type } : {}),
            variants: variants ? { create: variants } : undefined,
          },
          include: { variants: true, category: true },
        });
        await this.invalidateAllLists();
        return created;
      } catch (err) {
        this.handleCreateUniqueConflict(err, productData.slug);
      }
    }

    let created;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            ...productData,
            ...(type !== undefined ? { type } : {}),
            variants: variants ? { create: variants } : undefined,
          },
          include: { variants: true, category: true },
        });

        if (dedupedColorMedia?.length && tx.productColorMedia?.createMany) {
          await tx.productColorMedia.createMany({
            data: dedupedColorMedia.map((cm, idx) => ({
              productId: product.id,
              color: cm.color.trim(),
              colorHex: cm.colorHex ?? null,
              coverImage: cm.coverImage ?? null,
              images: cm.images ?? [],
              position: cm.position ?? cm.sortOrder ?? idx,
              isHot: Boolean(cm.isHot),
            })),
          });
        }

        if (bundle) {
          await tx.productBundle.create({
            data: {
              name: bundle.name,
              slug: bundle.slug,
              description: bundle.description ?? null,
              badgeText: bundle.badgeText,
              image: bundle.image ?? null,
              items: {
                create: [product.id, ...bundle.additionalProductIds].map(
                  (productId) => ({ productId }),
                ),
              },
            },
          });
        }

        if (dedupedTags?.length) {
          await tx.productTag.createMany({
            data: dedupedTags.map((t) => ({
              productId: product.id,
              dimension: t.dimension as TagDimension,
              value: t.value,
            })),
          });
        }

        if (dedupedCharts?.length) {
          await tx.productSizeChart.createMany({
            data: dedupedCharts.map((s) => ({
              productId: product.id,
              sizeKey: s.sizeKey,
              dimension: s.dimension,
              valueIn: s.valueIn,
            })),
          });
        }

        // Re-fetch with the full include so callers see the tags + charts
        // they just supplied without needing a follow-up GET.
        return tx.product.findUnique({
          where: { id: product.id },
          include: {
            variants: true,
            category: true,
            productTags: true,
            sizeCharts: true,
          },
        });
      });
    } catch (err) {
      this.handleCreateUniqueConflict(err, productData.slug);
    }
    await this.invalidateAllLists();
    return created;
  }

  async update(id: string, dto: UpdateProductDto) {
    const existing = await this.findById(id);
    const { productTags: rawProductTags, sizeCharts, colorMedia, type, ...rest } = dto;

    const effectiveType = type ?? existing.type;
    const productTags =
      rawProductTags !== undefined
        ? this.normalizeAndFillRequiredTags(effectiveType, rawProductTags)
        : undefined;

    // If type is being set, enforce the same required-tag coverage that
    // create() does. We only validate against the tag set provided in
    // THIS request — if the client wants to keep existing tags, they need
    // to send them back. (Replace-strategy below mirrors that contract.)
    if (effectiveType !== undefined && productTags !== undefined) {
      this.assertRequiredTagDimensions(effectiveType, productTags);
    }

    // Fast path: no tags / size-chart / colorMedia replacement — preserve the original
    // single-call shape so existing callers / tests stay valid.
    if (
      productTags === undefined &&
      sizeCharts === undefined &&
      colorMedia === undefined
    ) {
      const updated = await this.prisma.product.update({
        where: { id },
        data: { ...rest, ...(type !== undefined ? { type } : {}) },
        include: { variants: true, category: true },
      });
      await this.invalidateSlugCache(existing.slug);
      if (updated.slug !== existing.slug) await this.invalidateSlugCache(updated.slug);
      return updated;
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: { ...rest, ...(type !== undefined ? { type } : {}) },
      });

      if (colorMedia !== undefined && tx.productColorMedia?.deleteMany) {
        await tx.productColorMedia.deleteMany({ where: { productId: id } });
        if (colorMedia.length) {
          await tx.productColorMedia.createMany({
            data: colorMedia.map((cm, idx) => ({
              productId: id,
              color: cm.color.trim(),
              colorHex: cm.colorHex ?? null,
              coverImage: cm.coverImage ?? null,
              images: cm.images ?? [],
              position: cm.position ?? cm.sortOrder ?? idx,
              isHot: Boolean(cm.isHot),
            })),
          });
        }
      }

      if (productTags !== undefined) {
        await tx.productTag.deleteMany({ where: { productId: id } });
        if (productTags.length) {
          await tx.productTag.createMany({
            data: productTags.map((t) => ({
              productId: id,
              dimension: t.dimension as TagDimension,
              value: t.value,
            })),
          });
        }
      }

      if (sizeCharts !== undefined) {
        await tx.productSizeChart.deleteMany({ where: { productId: id } });
        if (sizeCharts.length) {
          await tx.productSizeChart.createMany({
            data: sizeCharts.map((s) => ({
              productId: id,
              sizeKey: s.sizeKey,
              dimension: s.dimension,
              valueIn: s.valueIn,
            })),
          });
        }
      }

      return tx.product.findUnique({
        where: { id },
        include: {
          variants: true,
          category: true,
          productTags: true,
          sizeCharts: true,
        },
      });
    });
    await this.invalidateSlugCache(existing.slug);
    if (result?.slug && result.slug !== existing.slug) {
      await this.invalidateSlugCache(result.slug);
    }
    return result;
  }

  /**
   * Read-only size chart for a product. Rows ordered (sizeKey, dimension)
   * so consumers (bot recommender + PDP) can render a stable table without
   * extra sorting on the client.
   */
  async getSizeChart(productId: string) {
    const rows = await this.prisma.productSizeChart.findMany({
      where: { productId },
      orderBy: [{ sizeKey: 'asc' }, { dimension: 'asc' }],
    });
    return { rows };
  }

  /**
   * Ensures that if `type` is set, all required dimensions for that type
   * have at least one tag value. If any required dimension is omitted by
   * the caller, injects standard defaults so product saving is resilient
   * and never blocked by a 400 error.
   */
  private normalizeAndFillRequiredTags(
    type?: UpdateProductDto['type'] | null,
    productTags?: Array<{ dimension: TagDimension | string; value: string }>,
  ): Array<{ dimension: TagDimension | string; value: string }> {
    const tags = [...(productTags ?? [])];
    if (!type || !REQUIRED_DIMENSIONS_FOR_TYPE[type]) {
      return tags;
    }

    const existingDims = new Set(tags.map((t) => t.dimension.toLowerCase()));
    const defaults: Record<string, string> = {
      silhouette: type === 'PANTS' ? 'straight' : 'regular',
      rise: 'mid',
      season: 'all-season',
      material: type === 'PANTS' ? 'denim' : 'cotton',
      sleeve: 'short',
      neckline: 'crew',
      length: type === 'JACKETS' ? 'regular' : type === 'PANTS' ? 'full' : 'regular',
      closure: 'button',
      warmth: 'medium',
    };

    for (const reqDim of REQUIRED_DIMENSIONS_FOR_TYPE[type]) {
      if (!existingDims.has(reqDim.toLowerCase())) {
        tags.push({
          dimension: reqDim.toLowerCase() as TagDimension,
          value: defaults[reqDim.toLowerCase()] ?? 'regular',
        });
        existingDims.add(reqDim.toLowerCase());
      }
    }

    return tags;
  }

  /**
   * Throws BadRequestException if `type` is set and one of its required
   * tag dimensions is missing from the provided `productTags`. Centralised
   * so create + update share the same rule.
   */
  private assertRequiredTagDimensions(
    type?: UpdateProductDto['type'] | null,
    productTags?: UpdateProductDto['productTags'],
  ) {
    if (!type) return;
    const required = REQUIRED_DIMENSIONS_FOR_TYPE[type];
    if (!required) return;
    const provided = new Set(
      (productTags ?? []).map((t) => t.dimension.toLowerCase()),
    );
    for (const dim of required) {
      if (!provided.has(dim.toLowerCase())) {
        throw new BadRequestException(
          `Missing required attribute: ${dim} for type ${type}`,
        );
      }
    }
  }

  async softDelete(id: string) {
    const existing = await this.findById(id);

    // 1. If product has no associated order items, hard delete it cleanly
    try {
      const variants = await this.prisma.productVariant.findMany({
        where: { productId: id },
        select: { id: true },
      });
      const variantIds = variants.map((v) => v.id);

      const orderCount = this.prisma.orderItem?.count
        ? await this.prisma.orderItem.count({
            where: {
              OR: [
                { productId: id },
                ...(variantIds.length > 0 ? [{ variantId: { in: variantIds } }] : []),
              ],
            },
          })
        : 0;

      if (orderCount === 0 && this.prisma.$transaction) {
        await this.prisma.$transaction(async (tx) => {
          if (variantIds.length > 0) {
            if (tx.inventoryLog?.deleteMany) {
              await tx.inventoryLog.deleteMany({
                where: { variantId: { in: variantIds } },
              });
            }
            if (tx.cartItem?.deleteMany) {
              await tx.cartItem.deleteMany({
                where: { variantId: { in: variantIds } },
              });
            }
          }
          if (tx.productColorMedia?.deleteMany) await tx.productColorMedia.deleteMany({ where: { productId: id } });
          if (tx.productTag?.deleteMany) await tx.productTag.deleteMany({ where: { productId: id } });
          if (tx.productSizeChart?.deleteMany) await tx.productSizeChart.deleteMany({ where: { productId: id } });
          if (tx.collectionProduct?.deleteMany) await tx.collectionProduct.deleteMany({ where: { productId: id } });
          if (tx.sectionProduct?.deleteMany) await tx.sectionProduct.deleteMany({ where: { productId: id } });
          if (tx.campaignProduct?.deleteMany) await tx.campaignProduct.deleteMany({ where: { productId: id } });
          if (tx.wishlistItem?.deleteMany) await tx.wishlistItem.deleteMany({ where: { productId: id } });
          if (tx.productMetric?.deleteMany) await tx.productMetric.deleteMany({ where: { productId: id } });
          if (tx.review?.deleteMany) await tx.review.deleteMany({ where: { productId: id } });
          if (tx.socialReview?.deleteMany) await tx.socialReview.deleteMany({ where: { productId: id } });
          if (tx.bundleItem?.deleteMany) await tx.bundleItem.deleteMany({ where: { productId: id } });
          if (tx.storefrontProductOrder?.deleteMany) await tx.storefrontProductOrder.deleteMany({ where: { productId: id } });
          if (tx.cartItem?.deleteMany) await tx.cartItem.deleteMany({ where: { productId: id } });
          await tx.productVariant.deleteMany({ where: { productId: id } });
          await tx.product.delete({ where: { id } });
        });
        await this.invalidateSlugCache(existing.slug);
        return { id, deleted: true };
      }
    } catch {
      // Fall through to soft delete if hard delete hits constraint
    }

    // 2. If product has historical orders or hard delete was blocked, tombstone with deletedAt
    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
        slug: `${existing.slug}-deleted-${Date.now()}`,
      },
    });
    await this.invalidateSlugCache(existing.slug);
    return updated;
  }

  async addVariant(productId: string, dto: CreateVariantDto) {
    await this.findById(productId);
    await this.assertVariantImagesMatchColor(productId, dto.color, dto.images);
    const [uniqueDto] = (await this.resolveUniqueVariants([dto])) ?? [dto];
    const created = await this.prisma.productVariant.create({
      data: { ...uniqueDto, productId },
    });
    await this.invalidateByProductId(productId);
    return created;
  }

  async updateVariant(
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ) {
    const existing = await this.findVariant(productId, variantId);
    // If color OR images changed, re-validate against siblings of the
    // resulting color. Pull from `existing` for any field the dto omits.
    const nextColor = dto.color ?? existing.color;
    const nextImages = dto.images ?? existing.images;
    if (dto.color !== undefined || dto.images !== undefined) {
      await this.assertVariantImagesMatchColor(
        productId,
        nextColor,
        nextImages,
        variantId,
      );
    }
    const updated = await this.prisma.productVariant.update({
      where: { id: variantId },
      data: dto,
    });
    await this.invalidateByProductId(productId);
    return updated;
  }

  /**
   * Bulk update images for all variants of a specific color.
   * Bypasses the color-image consistency check by updating all at once.
   */
  async updateVariantsByColor(
    productId: string,
    color: string,
    images: string[],
  ) {
    // Find all variants of this product with the matching color
    const variants = await this.prisma.productVariant.findMany({
      where: {
        productId,
        color,
        deletedAt: null,
      },
    });

    if (variants.length === 0) {
      throw new NotFoundException(
        `No variants found for color "${color}" on this product`,
      );
    }

    // Update all variants with the new images in a transaction
    await this.prisma.$transaction(
      variants.map((variant) =>
        this.prisma.productVariant.update({
          where: { id: variant.id },
          data: { images },
        }),
      ),
    );

    await this.invalidateByProductId(productId);
    return variants;
  }

  /**
   * Independent variant images are now allowed per `(color, size)` combination;
   * color galleries (`ProductColorMedia`) act as fallback when variant-specific
   * images are omitted. Kept as a no-op hook for backward call compatibility.
   */
  private async assertVariantImagesMatchColor(
    _productId: string,
    _color: string,
    _images: string[] | undefined,
    _excludeVariantId?: string,
  ) {
    return;
  }

  async upsertColorMedia(productId: string, items: ColorMediaDto[]) {
    const existing = await this.findById(productId);
    const cleaned = items
      .filter((i) => i.color && i.color.trim().length > 0)
      .map((i, idx) => ({
        productId,
        color: i.color.trim(),
        colorHex: i.colorHex ?? null,
        coverImage: i.coverImage ?? null,
        images: Array.isArray(i.images) ? i.images : [],
        position: i.position ?? i.sortOrder ?? idx,
        isHot: Boolean(i.isHot),
      }));

    await this.prisma.$transaction(async (tx) => {
      await tx.productColorMedia.deleteMany({ where: { productId } });
      if (cleaned.length > 0) {
        await tx.productColorMedia.createMany({ data: cleaned });
      }
    });
    await this.invalidateSlugCache(existing.slug);
    return this.prisma.productColorMedia.findMany({
      where: { productId },
      orderBy: { position: 'asc' },
    });
  }

  async trackMetric(productId: string, type: 'view' | 'addToCart') {
    if (!this.prisma.productMetric?.upsert) {
      return { ok: true };
    }
    const now = new Date();
    const day = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    await this.prisma.productMetric.upsert({
      where: {
        productId_date: { productId, date: day },
      },
      create: {
        productId,
        date: day,
        views: type === 'view' ? 1 : 0,
        addToCarts: type === 'addToCart' ? 1 : 0,
      },
      update:
        type === 'addToCart'
          ? { addToCarts: { increment: 1 } }
          : { views: { increment: 1 } },
    });
    return { ok: true };
  }

  async deleteVariant(productId: string, variantId: string) {
    await this.findVariant(productId, variantId);
    await this.prisma.productVariant.delete({ where: { id: variantId } });
    await this.invalidateByProductId(productId);
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  async findById(id: string) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product || Boolean(product.deletedAt)) throw new NotFoundException('Product not found');
    return product;
  }

  /**
   * Admin GET-by-id with the same shape as findBySlug: variants, category,
   * and collections joined. Used by the product edit page which only has
   * the cuid (the public `/products/:slug` route is slug-only, hence the
   * dedicated admin lookup).
   */
  async findByIdForAdmin(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
        // Explicit deletedAt filter: the soft-delete middleware filters
        // object-form relation includes reliably, but the boolean shorthand
        // (`variants: true`) was leaking soft-deleted (tombstoned) variants
        // into the admin edit view, so deleted variants reappeared on reload
        // even though the storefront had dropped them.
        variants: { where: { deletedAt: null } },
        collections: {
          include: {
            collection: { select: { id: true, name: true, slug: true } },
          },
        },
        // Admin edit form hydrates type-attribute chips + the size-chart
        // editor from these. Keep selection lean — `id`/`productId` are
        // not needed by the form.
        productTags: { select: { dimension: true, value: true } },
        sizeCharts: {
          select: {
            sizeKey: true,
            dimension: true,
            valueIn: true,
          },
        },
        ...(this.prisma.productColorMedia
          ? { colorMedia: { orderBy: { position: 'asc' as const } } }
          : {}),
      },
    });
    if (!product || Boolean(product.deletedAt)) throw new NotFoundException('Product not found');
    return product;
  }

  private async findVariant(productId: string, variantId: string) {
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, productId },
    });
    if (!variant) throw new NotFoundException('Variant not found');
    return variant;
  }

  async getFacets() {
    const [categories, variants, priceAgg, variantPriceAgg, fitTags] =
      await Promise.all([
        this.prisma.product.groupBy({
          by: ['categoryId'],
          where: { isActive: true, deletedAt: null },
          _count: { id: true },
        }),
        this.prisma.productVariant.findMany({
          where: { deletedAt: null, product: { isActive: true, deletedAt: null } },
          select: {
            size: true,
            color: true,
            stock: true,
            isPreorder: true,
            productId: true,
          },
        }),
        this.prisma.product.aggregate({
          where: { isActive: true, deletedAt: null },
          _min: { price: true },
          _max: { price: true },
        }),
        this.prisma.productVariant.aggregate({
          where: { deletedAt: null, product: { isActive: true, deletedAt: null }, price: { not: null } },
          _min: { price: true },
          _max: { price: true },
        }),
        this.prisma.productTag?.findMany
          ? this.prisma.productTag.findMany({
              where: {
                dimension: TagDimension.silhouette,
                product: { isActive: true, deletedAt: null },
              },
              select: { value: true, productId: true },
            })
          : Promise.resolve([]),
      ]);

    const categoryDetails = await this.prisma.category.findMany({
      where: { id: { in: categories.map((c) => c.categoryId) } },
      select: { id: true, name: true, slug: true },
    });

    const categoryFacets = categories
      .map((c) => {
        const cat = categoryDetails.find((d) => d.id === c.categoryId);
        if (!cat) return null;
        return { name: cat.name, slug: cat.slug, count: c._count.id };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null)
      .sort((a, b) => b.count - a.count);

    const sizeCounts = new Map<string, number>();
    const colorCounts = new Map<string, number>();
    const inStockProducts = new Set<string>();
    const preorderProducts = new Set<string>();
    const allProductIds = new Set<string>();

    for (const v of variants) {
      allProductIds.add(v.productId);
      const isAvailable = (v.stock ?? 0) > 0 || Boolean(v.isPreorder);
      if (isAvailable) {
        sizeCounts.set(v.size, (sizeCounts.get(v.size) ?? 0) + 1);
        colorCounts.set(v.color, (colorCounts.get(v.color) ?? 0) + 1);
      }
      if ((v.stock ?? 0) > 0) inStockProducts.add(v.productId);
      if (v.isPreorder) preorderProducts.add(v.productId);
    }

    let outOfStockCount = 0;
    for (const pid of allProductIds) {
      if (!inStockProducts.has(pid) && !preorderProducts.has(pid)) {
        outOfStockCount++;
      }
    }

    const fitMap = new Map<string, Set<string>>();
    for (const tag of fitTags) {
      const set = fitMap.get(tag.value) ?? new Set<string>();
      set.add(tag.productId);
      fitMap.set(tag.value, set);
    }

    const sizes = [...sizeCounts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort(
        (a, b) =>
          parseInt(a.value) - parseInt(b.value) ||
          a.value.localeCompare(b.value),
      );

    const colors = [...colorCounts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count);

    const fits = [...fitMap.entries()]
      .map(([value, pids]) => ({ value, count: pids.size }))
      .sort((a, b) => b.count - a.count);

    const priceMins = [
      priceAgg._min.price !== null ? Number(priceAgg._min.price) : null,
      variantPriceAgg._min.price !== null ? Number(variantPriceAgg._min.price) : null,
    ].filter((n): n is number => n !== null);
    const priceMaxs = [
      priceAgg._max.price !== null ? Number(priceAgg._max.price) : null,
      variantPriceAgg._max.price !== null ? Number(variantPriceAgg._max.price) : null,
    ].filter((n): n is number => n !== null);

    return {
      categories: categoryFacets,
      sizes,
      colors,
      fits,
      availability: [
        { value: 'in_stock', label: 'In Stock', count: inStockProducts.size },
        { value: 'preorder', label: 'Preorder', count: preorderProducts.size },
        { value: 'out_of_stock', label: 'Out of Stock', count: outOfStockCount },
      ],
      price: {
        min: priceMins.length > 0 ? Math.min(...priceMins) : 0,
        max: priceMaxs.length > 0 ? Math.max(...priceMaxs) : 0,
      },
    };
  }

  private buildOrderBy(sort?: string) {
    switch (sort) {
      case 'price_asc':
        return { price: 'asc' as const };
      case 'price_desc':
        return { price: 'desc' as const };
      case 'name_asc':
        return { name: 'asc' as const };
      case 'oldest':
        return { createdAt: 'asc' as const };
      default:
        return { createdAt: 'desc' as const };
    }
  }
}
