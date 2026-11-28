/**
 * Shared cache primitives for storefront surface lists.
 *
 * Stage 4 extracts the three list cache keys (`product:featured`,
 * `product:new-arrivals`, `product:trending`) and the `product:list:*`
 * shop filter cache family into a single tiny provider so:
 *
 *   1. ProductsService can fetch / write the list caches via the same
 *      key strings it has always used (no behavior change for /products,
 *      /products/featured, /products/new-arrivals, /products/trending).
 *   2. StorefrontOrderingService can invalidate the same keys after a
 *      manual-ordering write commits, without injecting ProductsService
 *      (which would create a circular dependency: storefront-ordering
 *      sits below products in the import graph already if you'd tried
 *      it the other way around).
 *
 * Cache invalidation is best-effort and never throws — Redis failures
 * fall through to the warning logger, matching the existing pattern in
 * ProductsService#invalidateAllLists() that this provider replaces.
 */
import { Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { InjectRedis } from '../redis/redis.decorator';

/**
 * 60s freshness target for all three surface rails. Matches the
 * original ProductsService LIST_TTL_SECONDS — unchanged.
 */
export const LIST_TTL_SECONDS = 60;

export const LIST_KEY_PREFIX = 'product:list:';
export const FEATURED_KEY = 'product:featured';
export const NEW_ARRIVALS_KEY = 'product:new-arrivals';
export const TRENDING_KEY = 'product:trending';

@Injectable()
export class StorefrontListCache {
  private readonly logger = new Logger(StorefrontListCache.name);

  constructor(@InjectRedis() private readonly redis: Redis) {}

  /**
   * Invalidate every public-facing storefront list cache:
   *   - product:featured
   *   - product:new-arrivals
   *   - product:trending
   *   - product:list:*   (every /shop filter combo)
   *
   * Cursor-based SCAN so the call works on Upstash (no KEYS). All
   * failures are swallowed and logged — cache invalidation is
   * best-effort, never block the write path.
   */
  async invalidateAllLists(): Promise<void> {
    try {
      await this.redis.del(FEATURED_KEY, NEW_ARRIVALS_KEY, TRENDING_KEY);
      let cursor = '0';
      do {
        const [next, keys] = await this.redis.scan(
          cursor,
          'MATCH',
          `${LIST_KEY_PREFIX}*`,
          'COUNT',
          100,
        );
        cursor = next;
        if (keys.length > 0) await this.redis.del(...keys);
      } while (cursor !== '0');
    } catch (err) {
      this.logger.warn(
        `storefront list cache invalidate failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
  }
}
