import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { getWebDbPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

function generateCuid(): string {
  return 'c' + crypto.randomBytes(12).toString('hex');
}

export async function POST(req: Request) {
  const pool = getWebDbPool();
  try {
    const body = await req.json();
    const { code, orderAmount = 0, productIds = [], items = [] } = body;

    if (!code || typeof code !== 'string') {
      return NextResponse.json({ valid: false, message: 'Discount code is required' }, { status: 400 });
    }

    const cleanCode = code.trim().toUpperCase();

    // 1. Query Discount with linked AffiliateCoupon & AffiliatePartner
    const res = await pool.query(
      `SELECT d.*,
              ac.id as "couponId",
              ac."isPaused" as "couponIsPaused",
              p.id as "partnerId",
              p.status as "partnerStatus",
              p."eligibleProductIds" as "partnerEligibleProductIds"
       FROM "Discount" d
       LEFT JOIN "AffiliateCoupon" ac ON d.id = ac."discountId"
       LEFT JOIN "AffiliatePartner" p ON ac."partnerId" = p.id
       WHERE UPPER(d.code) = $1 
         AND d."deletedAt" IS NULL 
         AND d."isActive" = true 
       LIMIT 1`,
      [cleanCode]
    );

    let discount: any = res.rows[0];

    // If not found in Discount, check if there is an approved AffiliatePartner with this code
    if (!discount) {
      const pRes = await pool.query(
        `SELECT * FROM "AffiliatePartner" WHERE UPPER("referralCode") = $1 AND status = 'APPROVED' LIMIT 1`,
        [cleanCode]
      );
      if (pRes.rows.length > 0) {
        const partner = pRes.rows[0];
        const newDiscountId = generateCuid();
        await pool.query(
          `INSERT INTO "Discount" (
            id, code, type, value, "isActive", "usedCount", "stackable", "createdAt", "updatedAt"
          ) VALUES (
            $1, $2, 'PERCENTAGE'::"DiscountType", 10, true, 0, false, NOW(), NOW()
          ) ON CONFLICT (code) DO NOTHING`,
          [newDiscountId, partner.referralCode]
        );

        const refetch = await pool.query(
          `SELECT * FROM "Discount" WHERE UPPER(code) = $1 AND "deletedAt" IS NULL LIMIT 1`,
          [cleanCode]
        );
        if (refetch.rows.length > 0) {
          discount = {
            ...refetch.rows[0],
            partnerId: partner.id,
            partnerStatus: partner.status,
            partnerEligibleProductIds: partner.eligibleProductIds,
            couponId: null,
            couponIsPaused: false,
          };
          // Link in AffiliateCoupon
          await pool.query(
            `INSERT INTO "AffiliateCoupon" (id, "partnerId", "discountId", "isPaused", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, false, NOW(), NOW())
             ON CONFLICT DO NOTHING`,
            [generateCuid(), partner.id, refetch.rows[0].id]
          );
        }
      }
    }

    if (!discount) {
      return NextResponse.json({
        valid: false,
        reason: 'INVALID_CODE',
        message: 'Invalid or expired promotional code',
      });
    }

    // Check if partner coupon is paused or partner not approved
    if (discount.couponIsPaused || (discount.partnerId && discount.partnerStatus && discount.partnerStatus !== 'APPROVED')) {
      return NextResponse.json({
        valid: false,
        reason: 'PAUSED',
        message: 'This promo code is currently unavailable or paused',
      });
    }

    // Check usage limits
    if (discount.maxUses && discount.usedCount >= discount.maxUses) {
      return NextResponse.json({
        valid: false,
        reason: 'MAX_USES_REACHED',
        message: 'This promo code has reached its maximum usage limit',
      });
    }

    // Check dates if set
    const now = new Date();
    if (discount.startDate && new Date(discount.startDate) > now) {
      return NextResponse.json({
        valid: false,
        reason: 'NOT_STARTED',
        message: 'This promo code is not active yet',
      });
    }
    if (discount.endDate && new Date(discount.endDate) < now) {
      return NextResponse.json({
        valid: false,
        reason: 'EXPIRED',
        message: 'This promo code has expired',
      });
    }

    // Check min order amount
    const subtotal = Number(orderAmount) || 0;
    if (discount.minOrderAmount && subtotal < Number(discount.minOrderAmount)) {
      return NextResponse.json({
        valid: false,
        reason: 'MIN_ORDER_AMOUNT',
        message: `Minimum order amount of ৳${Number(discount.minOrderAmount)} required for this code`,
      });
    }

    // 2. Product Scope Evaluation:
    // If admin selected specific products, only apply to those products.
    // If anything is NOT selected (empty array or null), promo code MUST work for all products.
    const discProducts = Array.isArray(discount.applicableProductIds) ? discount.applicableProductIds : [];
    const partnerProducts = Array.isArray(discount.partnerEligibleProductIds) ? discount.partnerEligibleProductIds : [];
    const scopedProductIds: string[] = discProducts.length > 0 ? discProducts : partnerProducts;

    const cartProductIds: string[] = Array.isArray(productIds) ? productIds : [];
    const cartItems: any[] = Array.isArray(items) ? items : [];

    let calculatedAmount = 0;
    const value = Number(discount.value) || 0;

    if (scopedProductIds.length > 0) {
      // Check if at least one product in cart matches the scope
      const hasMatch = cartProductIds.some((id) => scopedProductIds.includes(id)) ||
        cartItems.some((item) =>
          scopedProductIds.includes(item.productId) ||
          scopedProductIds.some((scopedId: string) =>
            item.productSlug?.includes(scopedId) || item.productName?.includes(scopedId)
          )
        );

      if (!hasMatch) {
        return NextResponse.json({
          valid: false,
          reason: 'NOT_ELIGIBLE',
          message: discount.partnerId
            ? 'This creator code is only applicable for selected products'
            : 'Promo code does not apply to items in your cart',
        });
      }

      // Compute discount only on the eligible items
      if (cartItems.length > 0) {
        const matchingItems = cartItems.filter((item) =>
          scopedProductIds.includes(item.productId) ||
          scopedProductIds.some((scopedId: string) =>
            item.productSlug?.includes(scopedId) || item.productName?.includes(scopedId)
          )
        );
        const eligibleSubtotal = matchingItems.reduce(
          (sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 1),
          0
        );

        if (discount.type === 'PERCENTAGE') {
          calculatedAmount = Math.round((eligibleSubtotal * value) / 100);
        } else if (discount.type === 'FIXED_AMOUNT') {
          calculatedAmount = Math.min(eligibleSubtotal, value);
        }
      } else {
        if (discount.type === 'PERCENTAGE') {
          calculatedAmount = Math.round((subtotal * value) / 100);
        } else if (discount.type === 'FIXED_AMOUNT') {
          calculatedAmount = Math.min(subtotal, value);
        }
      }
    } else {
      // Applicable for ALL products!
      if (discount.type === 'PERCENTAGE') {
        calculatedAmount = Math.round((subtotal * value) / 100);
      } else if (discount.type === 'FIXED_AMOUNT') {
        calculatedAmount = Math.min(subtotal, value);
      } else if (discount.type === 'FREE_SHIPPING') {
        calculatedAmount = 0;
      }
    }

    const isAffiliate = Boolean(discount.partnerId || discount.couponId);

    return NextResponse.json({
      valid: true,
      data: {
        valid: true,
        id: discount.id,
        code: discount.code,
        type: discount.type,
        value: Number(discount.value),
        amount: calculatedAmount,
        discountAmount: calculatedAmount,
        minOrderAmount: discount.minOrderAmount ? Number(discount.minOrderAmount) : null,
        applicableProductIds: scopedProductIds.length > 0 ? scopedProductIds : undefined,
        isAffiliateCoupon: isAffiliate,
        freeShipping: discount.type === 'FREE_SHIPPING',
      },
      discount: {
        id: discount.id,
        code: discount.code,
        type: discount.type,
        value: Number(discount.value),
        amount: calculatedAmount,
        discountAmount: calculatedAmount,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Validation failed';
    return NextResponse.json({ valid: false, message }, { status: 500 });
  }
}
