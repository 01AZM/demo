import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateDiscountDto,
  UpdateDiscountDto,
  ValidateDiscountDto,
  DiscountType,
} from './discounts.dto';

export interface DiscountValidationSuccess {
  readonly valid: true;
  readonly code: string;
  readonly type: DiscountType;
  readonly value: number;
  readonly discountAmount: number;
}

export interface DiscountValidationFailure {
  readonly valid: false;
  readonly reason: 'INVALID';
}

export type DiscountValidationResult =
  | DiscountValidationSuccess
  | DiscountValidationFailure;

export type CheckoutDiscountFailureReason =
  | 'INVALID'
  | 'PAUSED'
  | 'EXPIRED'
  | 'NOT_STARTED'
  | 'USAGE_LIMIT_REACHED'
  | 'MIN_ORDER_NOT_MET'
  | 'NOT_ELIGIBLE'
  | 'NOT_STACKABLE';

export interface CheckoutDiscountSuccess extends DiscountValidationSuccess {
  readonly stackable: boolean;
  readonly isAffiliateCoupon: boolean;
  readonly freeShipping?: boolean;
  readonly applicableProductIds?: string[];
}

export interface CheckoutDiscountFailure {
  readonly valid: false;
  readonly reason: CheckoutDiscountFailureReason;
  readonly message: string;
}

export type CheckoutDiscountValidationResult =
  | CheckoutDiscountSuccess
  | CheckoutDiscountFailure;

const OPAQUE_FAILURE: DiscountValidationFailure = {
  valid: false,
  reason: 'INVALID',
};

@Injectable()
export class DiscountsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Validate a discount code for a given order amount.
   *
   * SECURITY: All failure modes collapse to a single opaque response so that
   * attackers cannot enumerate valid codes by comparing error messages
   * (inactive vs. expired vs. usage-capped vs. min-order-not-met all look
   * identical). Only successful validations return specific details.
   */
  async validate(dto: ValidateDiscountDto): Promise<DiscountValidationResult> {
    const discount = await this.prisma.discount.findUnique({
      where: { code: dto.code.toUpperCase() },
    });

    if (!discount || !discount.isActive) {
      return OPAQUE_FAILURE;
    }

    const now = new Date();
    if (discount.startDate && discount.startDate > now) {
      return OPAQUE_FAILURE;
    }
    if (discount.endDate && discount.endDate < now) {
      return OPAQUE_FAILURE;
    }
    if (
      discount.maxUses !== null &&
      discount.maxUses !== undefined &&
      discount.usedCount >= discount.maxUses
    ) {
      return OPAQUE_FAILURE;
    }
    const effectiveOrderAmount = Number(dto.orderAmount ?? dto.subtotal ?? 0);
    if (
      discount.minOrderAmount &&
      effectiveOrderAmount < Number(discount.minOrderAmount)
    ) {
      return OPAQUE_FAILURE;
    }

    // Enforce applicability scopes. A discount created with a non-empty
    // applicableProductIds/applicableCategoryIds list is restricted to those
    // products/categories; failing to match collapses to OPAQUE_FAILURE so the
    // checkout UI cannot fingerprint scoped codes.
    const hasProductScope = discount.applicableProductIds.length > 0;
    const hasCategoryScope = discount.applicableCategoryIds.length > 0;
    if (hasProductScope || hasCategoryScope) {
      const cartProductIds = dto.productIds ?? [];
      const cartCategoryIds = dto.categoryIds ?? [];
      const productMatch =
        hasProductScope &&
        cartProductIds.some((id) => discount.applicableProductIds.includes(id));
      const categoryMatch =
        hasCategoryScope &&
        cartCategoryIds.some((id) =>
          discount.applicableCategoryIds.includes(id),
        );
      if (!productMatch && !categoryMatch) {
        return OPAQUE_FAILURE;
      }
    }

    const value = Number(discount.value);
    const discountAmount =
      discount.type === 'PERCENTAGE'
        ? Math.round(((effectiveOrderAmount * value) / 100) * 100) / 100
        : discount.type === 'FIXED_AMOUNT'
          ? value
          : 0; // FREE_SHIPPING handled at shipping level

    return {
      valid: true,
      code: discount.code,
      type: discount.type as DiscountType,
      value,
      discountAmount: Math.min(discountAmount, effectiveOrderAmount),
    };
  }

  /**
   * Checkout validation for both guests and signed-in customers.
   * Supports regular and affiliate coupons, checks stacking vs campaign
   * discounts, and returns clear rejection reasons for the checkout UI.
   */
  async validateForCheckout(
    dto: ValidateDiscountDto,
  ): Promise<CheckoutDiscountValidationResult> {
    const cleanCode = dto.code.trim().toUpperCase();
    if (!cleanCode) {
      return { valid: false, reason: 'INVALID', message: 'Enter a promo code' };
    }

    const discount = await this.prisma.discount.findUnique({
      where: { code: cleanCode },
      include: {
        affiliateCoupon: {
          include: { partner: { select: { status: true, eligibleProductIds: true } } },
        },
      },
    });

    if (!discount) {
      return { valid: false, reason: 'INVALID', message: 'Promo code not found' };
    }
    if (!discount.isActive || discount.affiliateCoupon?.isPaused) {
      return {
        valid: false,
        reason: 'PAUSED',
        message: 'This promo code is currently paused or inactive',
      };
    }
    if (
      discount.affiliateCoupon &&
      discount.affiliateCoupon.partner.status !== 'APPROVED'
    ) {
      return {
        valid: false,
        reason: 'PAUSED',
        message: 'This partner promo code is currently unavailable',
      };
    }

    const now = new Date();
    if (discount.startDate && discount.startDate > now) {
      return {
        valid: false,
        reason: 'NOT_STARTED',
        message: 'This promo code is not active yet',
      };
    }
    if (discount.endDate && discount.endDate < now) {
      return {
        valid: false,
        reason: 'EXPIRED',
        message: 'This promo code has expired',
      };
    }
    if (
      discount.maxUses !== null &&
      discount.maxUses !== undefined &&
      discount.usedCount >= discount.maxUses
    ) {
      return {
        valid: false,
        reason: 'USAGE_LIMIT_REACHED',
        message: 'This promo code has reached its usage limit',
      };
    }
    const effectiveOrderAmount = Number(dto.orderAmount ?? dto.subtotal ?? 0);
    const rawDiscProducts = Array.isArray(discount.applicableProductIds) ? discount.applicableProductIds : [];
    const rawPartnerProducts = Array.isArray(discount.affiliateCoupon?.partner?.eligibleProductIds)
      ? discount.affiliateCoupon.partner.eligibleProductIds
      : [];
    const effectiveScopedProducts = rawDiscProducts.length > 0 ? rawDiscProducts : rawPartnerProducts;

    const hasProductScope = effectiveScopedProducts.length > 0;
    const applicableCategories = Array.isArray(discount.applicableCategoryIds) ? discount.applicableCategoryIds : [];
    const hasCategoryScope = applicableCategories.length > 0;
    let eligibleProductIdsSet = new Set<string>();

    if (hasProductScope) {
      // Find matching products by ID, productCode (modelInfo), or name contains code
      const matchingProducts = await this.prisma.product.findMany({
        where: {
          OR: [
            { id: { in: effectiveScopedProducts } },
            { modelInfo: { in: effectiveScopedProducts } },
            ...effectiveScopedProducts.map((code) => ({
              name: { contains: code },
            })),
          ],
        },
        select: { id: true, modelInfo: true, price: true },
      });

      eligibleProductIdsSet = new Set([
        ...effectiveScopedProducts,
        ...matchingProducts.map((p) => p.id),
      ]);
    }

    let eligibleAmount = effectiveOrderAmount;

    // Validate product and category eligibility BEFORE minOrderAmount so that
    // product-scoped discounts/referral codes reject wrong products with the exact error.
    if (hasProductScope || hasCategoryScope) {
      const cartProductIds = dto.productIds ?? [];
      const cartCategoryIds = dto.categoryIds ?? [];
      const productMatch =
        hasProductScope &&
        cartProductIds.some((id) => eligibleProductIdsSet.has(id));
      const categoryMatch =
        hasCategoryScope &&
        cartCategoryIds.some((id) => applicableCategories.includes(id));

      if (!productMatch && !categoryMatch) {
        const isRef = discount.code.toUpperCase().startsWith('REF-') || Boolean(discount.affiliateCoupon);
        return {
          valid: false,
          reason: 'NOT_ELIGIBLE',
          message: isRef
            ? 'Referral Code is not Applicable for this Product'
            : 'Code does not apply to items in your cart',
        };
      }

      // Calculate the subtotal of ONLY the eligible items
      if (hasProductScope) {
        if (dto.items && dto.items.length > 0) {
          const eligibleItems = dto.items.filter(
            (i) => i.productId && eligibleProductIdsSet.has(i.productId),
          );
          eligibleAmount = eligibleItems.reduce(
            (sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 1),
            0,
          );
        } else if (cartProductIds.length > 0) {
          // If items detail not sent, lookup eligible product prices from DB
          const matchedCartProducts = await this.prisma.product.findMany({
            where: {
              id: { in: cartProductIds.filter((id) => eligibleProductIdsSet.has(id)) },
            },
            select: { price: true },
          });
          const sumMatched = matchedCartProducts.reduce(
            (sum, p) => sum + Number(p.price || 0),
            0,
          );
          if (sumMatched > 0) {
            eligibleAmount = sumMatched;
          }
        }
      }
    }

    if (
      discount.minOrderAmount &&
      effectiveOrderAmount < Number(discount.minOrderAmount)
    ) {
      return {
        valid: false,
        reason: 'MIN_ORDER_NOT_MET',
        message: `Minimum order of BDT ${Number(discount.minOrderAmount).toLocaleString()} required`,
      };
    }

    if (dto.hasCampaignDiscount && !discount.stackable) {
      return {
        valid: false,
        reason: 'NOT_STACKABLE',
        message: 'This code cannot be combined with active campaign discounts',
      };
    }

    const value = Number(discount.value);
    const discountAmount =
      discount.type === 'PERCENTAGE'
        ? Math.round(((eligibleAmount * value) / 100) * 100) / 100
        : discount.type === 'FIXED_AMOUNT'
          ? Math.min(value, eligibleAmount)
          : 0;

    return {
      valid: true,
      code: discount.code,
      type: discount.type as DiscountType,
      value,
      discountAmount: Math.min(discountAmount, effectiveOrderAmount),
      applicableProductIds: Array.from(eligibleProductIdsSet),
      stackable: discount.stackable,
      freeShipping: discount.type === 'FREE_SHIPPING',
      isAffiliateCoupon: Boolean(discount.affiliateCoupon),
    };
  }

  /**
   * Atomically reserve one use of a discount code. Used by the orders service
   * inside its creation transaction to prevent TOCTOU races on `usedCount`:
   * two concurrent orders can no longer both observe `usedCount < maxUses`
   * and both succeed past the cap.
   *
   * NOTE (for orders.service.ts): call this method inside your order-creation
   * transaction. If `consumed` is false, abort the order with
   * BadRequestException — the code is either gone, inactive, or exhausted.
   */
  async tryConsume(discountId: string): Promise<{ consumed: boolean }> {
    const result = await this.prisma.discount.updateMany({
      where: {
        id: discountId,
        isActive: true,
        OR: [
          { maxUses: null },
          { usedCount: { lt: this.prisma.discount.fields.maxUses } },
        ],
      },
      data: { usedCount: { increment: 1 } },
    });
    return { consumed: result.count > 0 };
  }

  // ─── Admin ────────────────────────────────────────────────────────────────────

  async findAll(page = 1, limit = 20) {
    const safePage = Math.max(page, 1);
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const skip = (safePage - 1) * safeLimit;
    const [discounts, total] = await Promise.all([
      this.prisma.discount.findMany({
        orderBy: { id: 'desc' },
        skip,
        take: safeLimit,
      }),
      this.prisma.discount.count(),
    ]);
    return { discounts, total, page: safePage, limit: safeLimit };
  }

  async findOne(id: string) {
    const discount = await this.prisma.discount.findUnique({ where: { id } });
    if (!discount) throw new NotFoundException('Discount not found');
    return discount;
  }

  async create(dto: CreateDiscountDto) {
    this.assertValueBounds(dto.type, dto.value);

    const code = dto.code.toUpperCase();
    const existing = await this.prisma.discount.findUnique({ where: { code } });
    if (existing) throw new ConflictException('Discount code already exists');

    return this.prisma.discount.create({
      data: {
        code,
        type: dto.type,
        value: dto.value,
        minOrderAmount: dto.minOrderAmount,
        maxUses: dto.maxUses,
        startDate: dto.startDate ? new Date(dto.startDate) : undefined,
        endDate: dto.endDate ? new Date(dto.endDate) : undefined,
        applicableProductIds: dto.applicableProductIds ?? [],
        applicableCategoryIds: dto.applicableCategoryIds ?? [],
        ...(dto.stackable !== undefined ? { stackable: dto.stackable } : {}),
      },
    });
  }

  async update(id: string, dto: UpdateDiscountDto) {
    const discount = await this.prisma.discount.findUnique({ where: { id } });
    if (!discount) throw new NotFoundException('Discount not found');

    if (dto.value !== undefined) {
      this.assertValueBounds(discount.type as DiscountType, dto.value);
    }

    return this.prisma.discount.update({
      where: { id },
      data: {
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.value !== undefined ? { value: dto.value } : {}),
        ...(dto.maxUses !== undefined ? { maxUses: dto.maxUses } : {}),
        ...(dto.endDate !== undefined
          ? { endDate: new Date(dto.endDate) }
          : {}),
        ...(dto.minOrderAmount !== undefined
          ? { minOrderAmount: dto.minOrderAmount }
          : {}),
        ...(dto.applicableProductIds !== undefined
          ? { applicableProductIds: dto.applicableProductIds }
          : {}),
        ...(dto.applicableCategoryIds !== undefined
          ? { applicableCategoryIds: dto.applicableCategoryIds }
          : {}),
        ...(dto.stackable !== undefined ? { stackable: dto.stackable } : {}),
      },
    });
  }

  async remove(id: string) {
    const discount = await this.prisma.discount.findUnique({ where: { id } });
    if (!discount) throw new NotFoundException('Discount not found');
    await this.prisma.discount.delete({ where: { id } });
  }

  /**
   * Enforce business-logic bounds on discount `value` at the service level as
   * defence-in-depth behind the DTO validators. Percentage discounts over
   * 100% would make orders free (or negative), and absurd fixed amounts can
   * be used to zero out arbitrary order totals.
   */
  private assertValueBounds(type: DiscountType | string, value: number): void {
    if (type === 'PERCENTAGE' && value > 100) {
      throw new BadRequestException('PERCENTAGE discount cannot exceed 100');
    }
    if (type === 'FIXED_AMOUNT' && value > 10_000_000) {
      throw new BadRequestException(
        'FIXED_AMOUNT discount is unreasonably large',
      );
    }
  }
}
