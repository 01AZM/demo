/**
 * Admin controller for the storefront-ordering module.
 *
 * Routes (all nested under `/api/v1/admin/storefront-ordering` via the
 * `api/v1` global prefix in `bootstrap.ts`):
 *
 *   GET    /admin/storefront-ordering/:surface/eligible
 *   GET    /admin/storefront-ordering/:surface
 *   POST   /admin/storefront-ordering/:surface/products
 *   PATCH  /admin/storefront-ordering/:surface/reorder
 *   PATCH  /admin/storefront-ordering/:surface/products/:productId/move
 *   DELETE /admin/storefront-ordering/:surface/products/:productId
 *
 * All routes require JWT + RolesGuard. Roles allowed match the project's
 * merchandising-tier pattern: SUPER_ADMIN / ADMIN / MANAGER. SUPPORT_STAFF
 * is intentionally NOT permitted — manual storefront ordering is a
 * merchandising decision, not a support function.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role, Roles } from '../../common/decorators/roles.decorator';
import {
  AddProductToSurfaceDto,
  MoveDirectionDto,
  ReorderSurfaceDto,
} from './storefront-ordering.dto';
import {
  StorefrontOrderingService,
  type EligibleProduct,
  type StorefrontOrderingEntry,
} from './storefront-ordering.service';

@Controller('admin/storefront-ordering')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
export class StorefrontOrderingController {
  constructor(
    private readonly ordering: StorefrontOrderingService,
  ) {}

  /**
   * `GET /admin/storefront-ordering/:surface/eligible`
   *
   * Picker pool: products currently eligible to be added to this surface,
   * with `alreadyOnSurface` flag. Optional `?search=` and `?limit=`.
   *
   * MUST be declared BEFORE the catch-all `GET /:surface` below, otherwise
   * NestJS matches `eligible` as a surface key (it isn't in the whitelist,
   * but better to be explicit). Same applies to the reorder/products
   * literal-prefixed routes below.
   */
  @Get(':surface/eligible')
  listEligible(
    @Param('surface') surface: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ): Promise<EligibleProduct[]> {
    return this.ordering.listEligible(surface, {
      search,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /**
   * `GET /admin/storefront-ordering/:surface`
   *
   * Full ordered list of manual ordering rows on the surface, including
   * currently-ineligible rows (with `currentlyEligible: false`).
   */
  @Get(':surface')
  listForSurface(@Param('surface') surface: string): Promise<StorefrontOrderingEntry[]> {
    return this.ordering.listForSurface(surface);
  }

  /**
   * `POST /admin/storefront-ordering/:surface/products`
   *
   * Idempotent add. Surface-specific eligibility check inside the service
   * (mirrors storefront source-of-truth).
   */
  @Post(':surface/products')
  addProduct(
    @Param('surface') surface: string,
    @Body() dto: AddProductToSurfaceDto,
  ): Promise<StorefrontOrderingEntry> {
    return this.ordering.addProduct(surface, dto.productId);
  }

  /**
   * `PATCH /admin/storefront-ordering/:surface/reorder`
   *
   * Bulk reorder. Body is the COMPLETE desired order of products the
   * admin is actively positioning — partial-order contract, see service.
   * Strict surface-scoped validation, no duplicates.
   */
  @Patch(':surface/reorder')
  reorder(
    @Param('surface') surface: string,
    @Body() dto: ReorderSurfaceDto,
  ): Promise<StorefrontOrderingEntry[]> {
    return this.ordering.reorder(surface, dto.orderedProductIds);
  }

  /**
   * `PATCH /admin/storefront-ordering/:surface/products/:productId/move`
   *
   * Single-row move (↑ / ↓). Body is `{ direction: 'up' | 'down' }`.
   */
  @Patch(':surface/products/:productId/move')
  moveProduct(
    @Param('surface') surface: string,
    @Param('productId') productId: string,
    @Body() dto: MoveDirectionDto,
  ): Promise<StorefrontOrderingEntry[]> {
    return this.ordering.moveProduct(surface, productId, dto.direction);
  }

  /**
   * `DELETE /admin/storefront-ordering/:surface/products/:productId`
   *
   * Explicit removal of a manual ordering row. Idempotent — removing a
   * row that doesn't exist returns `{ removed: true }` without error.
   */
  @Delete(':surface/products/:productId')
  @HttpCode(HttpStatus.OK)
  removeProduct(
    @Param('surface') surface: string,
    @Param('productId') productId: string,
  ): Promise<{ surface: string; removed: true }> {
    return this.ordering.removeProduct(surface, productId);
  }
}