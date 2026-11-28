import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { auth, decodeJwt } from '@/lib/auth';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

function generateCuid(): string {
  return 'c' + crypto.randomBytes(12).toString('hex');
}

function normalizeCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

async function getCaller(req: Request): Promise<{ id: string; email: string; role: string } | null> {
  try {
    const session = await auth();
    if (session?.user?.role) {
      return {
        id: session.user.id || 'admin',
        email: session.user.email || '',
        role: session.user.role,
      };
    }
  } catch {}

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = decodeJwt(token);
    if (payload?.sub) {
      return {
        id: payload.sub,
        email: payload.email || '',
        role: payload.role || 'SUPPORT_STAFF',
      };
    }
  }

  return null;
}

export async function GET(req: Request) {
  const pool = getAdminPool();
  try {
    const res = await pool.query(`
      SELECT 
        p.id, p.name, p.email, p.phone, p."socialHandle", p."websiteUrl",
        p."referralCode", p.status, p."commissionRatePct", p."payoutMethod",
        p."eligibleProductIds",
        p."createdAt", p."updatedAt",
        d.id as "discountId", d.code as "discountCode", d."usedCount" as "discountUsedCount",
        d.value as "discountValue", d.type as "discountType", d."isActive" as "discountIsActive",
        ac.id as "couponId", ac."isPaused" as "couponIsPaused",
        COUNT(DISTINCT o.id)::int as "attributedOrderCount",
        COALESCE(SUM(o.subtotal), 0)::numeric as "totalSales",
        COALESCE(SUM(c.amount), 0)::numeric as "totalCommission"
      FROM "AffiliatePartner" p
      LEFT JOIN "AffiliateCoupon" ac ON p.id = ac."partnerId"
      LEFT JOIN "Discount" d ON ac."discountId" = d.id AND d."deletedAt" IS NULL
      LEFT JOIN "Order" o ON (o."affiliatePartnerId" = p.id OR o."affiliateReferralCode" = p."referralCode" OR (o."discountId" = d.id AND d.id IS NOT NULL)) AND o."deletedAt" IS NULL
      LEFT JOIN "AffiliateCommission" c ON o.id = c."orderId" AND c."partnerId" = p.id
      GROUP BY p.id, d.id, ac.id
      ORDER BY p."createdAt" DESC
    `);

    const partners = res.rows.map((row) => {
      const directOrders = Number(row.attributedOrderCount) || 0;
      const discountUses = Number(row.discountUsedCount) || 0;
      const totalUses = Math.max(directOrders, discountUses);

      return {
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone,
        socialHandle: row.socialHandle,
        websiteUrl: row.websiteUrl,
        referralCode: row.referralCode,
        status: row.status,
        commissionRatePct: Number(row.commissionRatePct) || 10,
        payoutMethod: row.payoutMethod,
        eligibleProductIds: Array.isArray(row.eligibleProductIds) ? row.eligibleProductIds : [],
        createdAt: row.createdAt,
        usedCount: totalUses,
        totalSales: Number(row.totalSales) || 0,
        totalCommission: Number(row.totalCommission) || 0,
        coupons: row.couponId ? [
          {
            id: row.couponId,
            isPaused: row.couponIsPaused || !row.discountIsActive,
            discount: {
              id: row.discountId,
              code: row.discountCode || row.referralCode,
              type: row.discountType || 'PERCENTAGE',
              value: Number(row.discountValue) || 10,
              isActive: row.discountIsActive && !row.couponIsPaused,
              usedCount: totalUses,
            },
          },
        ] : [],
        _count: {
          commissions: directOrders,
          payouts: 0,
        },
      };
    });

    return NextResponse.json(partners);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to query affiliate partners';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  try {
    const body = await req.json();
    const {
      name,
      email,
      phone,
      socialHandle,
      referralCode: requestedCode,
      commissionRatePct = 10,
      payoutMethod = 'bKash',
      autoApprove = true,
    } = body;

    if (!name || !email) {
      return NextResponse.json({ message: 'Name and email are required' }, { status: 400 });
    }

    const emailClean = email.trim().toLowerCase();

    // Check if partner already exists
    const existing = await pool.query(
      `SELECT id FROM "AffiliatePartner" WHERE email = $1 LIMIT 1`,
      [emailClean]
    );
    if (existing.rows.length > 0) {
      return NextResponse.json({ message: 'Affiliate partner already exists with this email' }, { status: 400 });
    }

    // Determine code
    const baseCode = normalizeCode(requestedCode || `${name.split(/\s+/)[0]}10`) || 'DENIM10';
    let referralCode = baseCode;

    const codeCheck = await pool.query(
      `SELECT id FROM "AffiliatePartner" WHERE "referralCode" = $1 LIMIT 1`,
      [referralCode]
    );
    if (codeCheck.rows.length > 0) {
      referralCode = `${baseCode.slice(0, 16)}${Math.floor(10 + Math.random() * 90)}`;
    }

    const partnerId = generateCuid();
    const status = autoApprove ? 'APPROVED' : 'PENDING';

    await pool.query(
      `INSERT INTO "AffiliatePartner" (
        id, name, email, phone, "socialHandle", "referralCode",
        "commissionRatePct", status, "payoutMethod", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8::"AffiliateStatus", $9, NOW(), NOW()
      )`,
      [
        partnerId,
        name.trim(),
        emailClean,
        phone?.trim() || null,
        socialHandle?.trim() || null,
        referralCode,
        Number(commissionRatePct) || 10,
        status,
        payoutMethod,
      ]
    );

    // Create 10% Discount
    const discountId = generateCuid();
    await pool.query(
      `INSERT INTO "Discount" (
        id, code, type, value, "isActive", "usedCount", "stackable", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, 'PERCENTAGE'::"DiscountType", 10, true, 0, false, NOW(), NOW()
      )`,
      [discountId, referralCode]
    );

    // Link in AffiliateCoupon
    await pool.query(
      `INSERT INTO "AffiliateCoupon" (
        id, "partnerId", "discountId", "isPaused", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, false, NOW(), NOW()
      )`,
      [generateCuid(), partnerId, discountId]
    );

    return NextResponse.json({
      success: true,
      partner: {
        id: partnerId,
        name,
        email: emailClean,
        referralCode,
        status,
        commissionRatePct: Number(commissionRatePct) || 10,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to create affiliate partner';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  try {
    const body = await req.json();
    const { partnerId, status, referralCode, commissionRatePct, eligibleProductIds } = body;

    if (!partnerId) {
      return NextResponse.json({ message: 'partnerId is required' }, { status: 400 });
    }

    const partnerRes = await pool.query(
      `SELECT * FROM "AffiliatePartner" WHERE id = $1 LIMIT 1`,
      [partnerId]
    );
    if (partnerRes.rows.length === 0) {
      return NextResponse.json({ message: 'Partner not found' }, { status: 404 });
    }

    const currentPartner = partnerRes.rows[0];
    const oldCode = currentPartner.referralCode;

    let updatedCode = oldCode;
    if (referralCode && typeof referralCode === 'string') {
      const normalized = normalizeCode(referralCode);
      if (normalized && normalized !== oldCode) {
        const checkRes = await pool.query(
          `SELECT id FROM "AffiliatePartner" WHERE "referralCode" = $1 AND id != $2 LIMIT 1`,
          [normalized, partnerId]
        );
        if (checkRes.rows.length > 0) {
          return NextResponse.json({ message: 'Referral code already taken' }, { status: 400 });
        }
        updatedCode = normalized;

        // Update Discount code
        await pool.query(
          `UPDATE "Discount" SET code = $1, "updatedAt" = NOW() WHERE code = $2`,
          [updatedCode, oldCode]
        );
      }
    }

    const newStatus = status ? status : currentPartner.status;
    const newRate = commissionRatePct !== undefined ? Number(commissionRatePct) : currentPartner.commissionRatePct;
    const cleanEligibleProducts: string[] = eligibleProductIds !== undefined
      ? (Array.isArray(eligibleProductIds) ? eligibleProductIds.filter(Boolean) : [])
      : (Array.isArray(currentPartner.eligibleProductIds) ? currentPartner.eligibleProductIds : []);

    await pool.query(
      `UPDATE "AffiliatePartner" 
       SET status = $1::"AffiliateStatus", 
           "referralCode" = $2, 
           "commissionRatePct" = $3, 
           "eligibleProductIds" = $4,
           "updatedAt" = NOW()
       WHERE id = $5`,
      [newStatus, updatedCode, newRate, cleanEligibleProducts, partnerId]
    );

    // Sync linked discount's applicableProductIds with partner's eligibleProductIds
    if (eligibleProductIds !== undefined) {
      await pool.query(
        `UPDATE "Discount" 
         SET "applicableProductIds" = $1, "updatedAt" = NOW() 
         WHERE id IN (
           SELECT "discountId" FROM "AffiliateCoupon" WHERE "partnerId" = $2
         ) OR UPPER(code) = $3`,
        [cleanEligibleProducts, partnerId, updatedCode]
      );
    }

    // If status is PAUSED, pause the coupon
    if (newStatus === 'PAUSED') {
      await pool.query(
        `UPDATE "AffiliateCoupon" SET "isPaused" = true, "updatedAt" = NOW() WHERE "partnerId" = $1`,
        [partnerId]
      );
    } else if (newStatus === 'APPROVED') {
      await pool.query(
        `UPDATE "AffiliateCoupon" SET "isPaused" = false, "updatedAt" = NOW() WHERE "partnerId" = $1`,
        [partnerId]
      );
    }

    return NextResponse.json({
      success: true,
      partnerId,
      status: newStatus,
      referralCode: updatedCode,
      commissionRatePct: newRate,
      eligibleProductIds: cleanEligibleProducts,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update partner';
    return NextResponse.json({ message }, { status: 500 });
  }
}
