import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsString,
  Matches,
} from 'class-validator';
import {
  MAX_PRODUCTS_PER_SURFACE,
  STOREFRONT_SURFACES,
} from './storefront-ordering.constants';

/**
 * Cuid pattern used elsewhere in the codebase (see curation/curation.dto.ts).
 * Restricting input to valid cuids keeps us from writing arbitrary strings
 * into a column that other code paths treat as a foreign key.
 */
const CUID_PATTERN = /^c[a-z0-9]{24}$/;

/**
 * Common DTO base for surface-path routes.
 *
 * Note: the `:surface` path param is validated at runtime by
 * `StorefrontOrderingService.assertSurface()` rather than by class-validator,
 * because the path-param decorator is consumed by Nest's router before
 * ValidationPipe runs the DTO. We still re-validate inside the service so
 * any direct service caller (controller tests, internal scripts) is also
 * guarded.
 */
export class SurfaceParamDto {
  @IsString()
  @IsIn(STOREFRONT_SURFACES as readonly string[], {
    message: `surface must be one of: ${STOREFRONT_SURFACES.join(', ')}`,
  })
  surface!: (typeof STOREFRONT_SURFACES)[number];
}

/**
 * `POST /admin/storefront-ordering/:surface/products`
 *
 * Adds a product to a surface. Server assigns the next free position
 * (max(position) + 1) — client never supplies a position.
 */
export class AddProductToSurfaceDto {
  @IsString()
  @Matches(CUID_PATTERN, { message: 'productId must be a valid cuid' })
  productId!: string;
}

/**
 * `PATCH /admin/storefront-ordering/:surface/reorder`
 *
 * Bulk reorder. The body is the COMPLETE ordered list of productIds
 * currently on the surface. Server assigns positions 1..N — any client
 * position is ignored. Length must be in [1, MAX_PRODUCTS_PER_SURFACE].
 */
export class ReorderSurfaceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PRODUCTS_PER_SURFACE)
  @Matches(CUID_PATTERN, {
    each: true,
    message: 'each orderedProductId must be a valid cuid',
  })
  orderedProductIds!: string[];
}

/**
 * `PATCH /admin/storefront-ordering/:surface/products/:productId/move`
 *
 * Single-row move. Body specifies direction.
 */
export class MoveDirectionDto {
  @IsIn(['up', 'down'] as const, {
    message: 'direction must be either "up" or "down"',
  })
  direction!: 'up' | 'down';
}