import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { auth } from '@/lib/auth';
import { getWebDbPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

// Safe bcrypt loader: tries native bcrypt, then bcryptjs, and falls back to node:crypto pbkdf2.
async function getBcrypt(): Promise<{
  hash: (s: string, r: number) => Promise<string>;
  compare: (s: string, h: string) => Promise<boolean>;
}> {
  try {
    const mod: any = await import('bcrypt');
    return mod.default ?? mod;
  } catch {
    try {
      // Dynamic import without static module resolution error
      const importer = new Function('specifier', 'return import(specifier)');
      const mod: any = await importer('bcryptjs');
      return mod.default ?? mod;
    } catch {
      return {
        async hash(str: string, rounds = 10): Promise<string> {
          const salt = crypto.randomBytes(16).toString('hex');
          const derived = crypto.pbkdf2Sync(str, salt, 1000 * rounds, 32, 'sha256').toString('hex');
          return `$pbkdf2$${salt}$${derived}`;
        },
        async compare(str: string, hash: string): Promise<boolean> {
          if (hash.startsWith('$pbkdf2$')) {
            const parts = hash.split('$');
            const salt = parts[2] || '';
            const originalHash = parts[3] || '';
            const check = crypto.pbkdf2Sync(str, salt, 10000, 32, 'sha256').toString('hex');
            return check === originalHash;
          }
          return false;
        },
      };
    }
  }
}

/**
 * Idempotently ensure a 10% Discount + AffiliateCoupon exist for a partner code.
 * Safe against unique-constraint races/collisions on Discount.code and AffiliateCoupon.discountId.
 */
async function ensurePartnerCoupon(
  pool: ReturnType<typeof getWebDbPool>,
  partnerId: string,
  code: string,
): Promise<{ couponId: string; discountId: string; isPaused: boolean; usedCount: number; isActive: boolean }> {
  let dRes = await pool.query(
    `SELECT id, "usedCount", "isActive" FROM "Discount" WHERE code = $1 LIMIT 1`,
    [code],
  );
  if (dRes.rows.length === 0) {
    await pool.query(
      `INSERT INTO "Discount" (
         id, code, type, value, "isActive", "usedCount", "stackable",
         "applicableProductIds", "applicableCategoryIds", "createdAt", "updatedAt"
       ) VALUES ($1, $2, 'PERCENTAGE'::"DiscountType", 10, true, 0, false, ARRAY[]::text[], ARRAY[]::text[], NOW(), NOW())
       ON CONFLICT (code) DO NOTHING`,
      [generateCuid(), code],
    );
    dRes = await pool.query(
      `SELECT id, "usedCount", "isActive" FROM "Discount" WHERE code = $1 LIMIT 1`,
      [code],
    );
  }
  const discountId: string = dRes.rows[0].id;

  let cRes = await pool.query(
    `SELECT id, "isPaused" FROM "AffiliateCoupon" WHERE "discountId" = $1 LIMIT 1`,
    [discountId],
  );
  if (cRes.rows.length === 0) {
    await pool.query(
      `INSERT INTO "AffiliateCoupon" (id, "partnerId", "discountId", "isPaused", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, false, NOW(), NOW())
       ON CONFLICT ("discountId") DO NOTHING`,
      [generateCuid(), partnerId, discountId],
    );
    cRes = await pool.query(
      `SELECT id, "isPaused" FROM "AffiliateCoupon" WHERE "discountId" = $1 LIMIT 1`,
      [discountId],
    );
  }

  return {
    couponId: cRes.rows[0].id,
    discountId,
    isPaused: Boolean(cRes.rows[0].isPaused),
    usedCount: Number(dRes.rows[0].usedCount ?? 0),
    isActive: Boolean(dRes.rows[0].isActive),
  };
}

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

async function getCaller(req: Request): Promise<{ id: string; email: string; name?: string } | null> {
  try {
    const session = await auth();
    if (session?.user?.email) {
      return {
        id: session.user.id || '',
        email: session.user.email.toLowerCase().trim(),
        name: session.user.name || '',
      };
    }
  } catch {}

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const parts = token.split('.');
      if (parts.length === 3 && parts[1]) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
        if (payload?.sub && payload?.email) {
          return {
            id: String(payload.sub),
            email: String(payload.email).toLowerCase().trim(),
            name: String(payload.name || ''),
          };
        }
      }
    } catch {}
  }

  return null;
}

export async function GET(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const pool = getWebDbPool();

  try {
    const callerEmail = caller.email.trim().toLowerCase();

    // Verify user ID in database if available
    let verifiedUserId: string | null = null;
    try {
      const uRes = await pool.query(
        `SELECT id FROM "User" WHERE LOWER(email) = $1 AND "deletedAt" IS NULL LIMIT 1`,
        [callerEmail],
      );
      if (uRes.rows.length > 0) {
        verifiedUserId = uRes.rows[0].id;
      }
    } catch (e) {
      console.warn('[affiliate] user lookup warning:', e);
    }

    // 1. Find existing partner or auto-create for logged in user
    let partnerRes = await pool.query(
      `SELECT * FROM "AffiliatePartner" 
       WHERE LOWER(email) = $1 OR ("userId" IS NOT NULL AND "userId" = $2) 
       LIMIT 1`,
      [callerEmail, verifiedUserId],
    );

    let partner = partnerRes.rows[0];

    if (!partner) {
      // Auto-create partner for user with 10% rate and code
      const nameParts = (caller.name || callerEmail.split('@')[0] || 'PARTNER').trim();
      const baseName = (nameParts.split(/\s+/)[0] || 'DENIM').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'DENIM';

      // Pick a code that is free in BOTH AffiliatePartner and Discount tables
      let finalCode = `${baseName}10`;
      for (let attempt = 0; attempt < 8; attempt++) {
        const [pCheck, dCheck] = await Promise.all([
          pool.query(`SELECT 1 FROM "AffiliatePartner" WHERE "referralCode" = $1 LIMIT 1`, [finalCode]),
          pool.query(`SELECT 1 FROM "Discount" WHERE code = $1 LIMIT 1`, [finalCode]),
        ]);
        if (pCheck.rows.length === 0 && dCheck.rows.length === 0) break;
        finalCode = `${baseName}${Math.floor(10 + Math.random() * 990)}`;
      }

      const partnerId = generateCuid();
      const newPartnerRes = await pool.query(
        `INSERT INTO "AffiliatePartner" (
          id, "userId", name, email, status, "referralCode", "commissionRatePct",
          "eligibleProductIds", "createdAt", "updatedAt"
        ) VALUES (
          $1, $2, $3, $4, 'APPROVED'::"AffiliateStatus", $5, 10, ARRAY[]::text[], NOW(), NOW()
        )
        ON CONFLICT (email) DO UPDATE SET "updatedAt" = NOW()
        RETURNING *`,
        [partnerId, verifiedUserId, caller.name || baseName, callerEmail, finalCode]
      );
      partner = newPartnerRes.rows[0];
    } else if (!partner.userId && verifiedUserId) {
      await pool.query(`UPDATE "AffiliatePartner" SET "userId" = $1 WHERE id = $2`, [verifiedUserId, partner.id]).catch(() => {});
      partner.userId = verifiedUserId;
    }

    // 2. Query coupon and usage (self-heals missing Discount / AffiliateCoupon rows)
    const couponRes = await pool.query(
      `SELECT ac.id as "couponId", ac."isPaused", d.id as "discountId", d.code, d.type, d.value, d."usedCount", d."isActive"
       FROM "AffiliateCoupon" ac
       JOIN "Discount" d ON ac."discountId" = d.id
       WHERE ac."partnerId" = $1 AND d."deletedAt" IS NULL
       LIMIT 1`,
      [partner.id]
    );

    let coupon = couponRes.rows[0];
    if (!coupon && partner.referralCode) {
      try {
        const ensured = await ensurePartnerCoupon(pool, partner.id, partner.referralCode);
        coupon = {
          couponId: ensured.couponId,
          isPaused: ensured.isPaused,
          discountId: ensured.discountId,
          code: partner.referralCode,
          type: 'PERCENTAGE',
          value: 10,
          usedCount: ensured.usedCount,
          isActive: ensured.isActive,
        };
      } catch (couponErr) {
        // Never block the dashboard because coupon self-heal failed
        console.error('[affiliate] ensurePartnerCoupon failed:', couponErr);
      }
    }

    // 3. Query attributed orders & total stats
    let orders: any[] = [];
    try {
      const ordersRes = await pool.query(
        `SELECT 
          o.id, o."orderNumber", o.status, o.subtotal, o.discount, o.total, o."createdAt",
          c.amount as "commissionAmount", c.status as "commissionStatus"
         FROM "Order" o
         LEFT JOIN "AffiliateCommission" c ON o.id = c."orderId" AND c."partnerId" = $1
         WHERE (o."affiliatePartnerId" = $1 OR o."affiliateReferralCode" = $2 OR (o."discountId" = $3 AND $3 IS NOT NULL))
           AND o."deletedAt" IS NULL
         ORDER BY o."createdAt" DESC
         LIMIT 50`,
        [partner.id, partner.referralCode, coupon?.discountId ?? null]
      );
      orders = ordersRes.rows;
    } catch (orderErr) {
      console.error('[affiliate] orders query error:', orderErr);
    }

    const directOrderCount = orders.length;
    const discountUsageCount = Number(coupon?.usedCount ?? 0);
    // Display total usage as max of discount usage or attributed orders count
    const totalUses = Math.max(directOrderCount, discountUsageCount);

    let totalSales = 0;
    let totalCommission = 0;

    for (const ord of orders) {
      const sub = Number(ord.subtotal) || 0;
      totalSales += sub;
      const comm = ord.commissionAmount ? Number(ord.commissionAmount) : (sub * (Number(partner.commissionRatePct) || 10)) / 100;
      totalCommission += comm;
    }

    return NextResponse.json({
      authenticated: true,
      partner: {
        id: partner.id,
        name: partner.name,
        email: partner.email,
        phone: partner.phone,
        socialHandle: partner.socialHandle,
        referralCode: partner.referralCode,
        status: partner.status,
        commissionRatePct: Number(partner.commissionRatePct) || 10,
        payoutMethod: partner.payoutMethod || 'bKash',
        payoutAccount: partner.payoutDetails?.account || '',
        createdAt: partner.createdAt,
      },
      coupon: coupon ? {
        id: coupon.couponId,
        code: coupon.code,
        type: coupon.type,
        value: Number(coupon.value),
        usedCount: totalUses,
        isActive: coupon.isActive && !coupon.isPaused,
      } : null,
      stats: {
        usedCount: totalUses,
        totalSales,
        totalCommission,
        orderCount: orders.length,
      },
      orders: orders.map((o: any) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        createdAt: o.createdAt,
        subtotal: Number(o.subtotal) || 0,
        discount: Number(o.discount) || 0,
        commission: o.commissionAmount ? Number(o.commissionAmount) : ((Number(o.subtotal) || 0) * (Number(partner.commissionRatePct) || 10)) / 100,
        status: o.status,
      })),
    });
  } catch (err: unknown) {
    console.error('[affiliate GET error]', err);
    const message = err instanceof Error ? err.message : 'Failed to query affiliate profile';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const pool = getWebDbPool();
  try {
    const body = await req.json();
    const {
      firstName,
      lastName = '',
      email,
      password,
      socialHandle = '',
      preferredCode,
      payoutMethod = 'bKash',
      payoutAccount = '',
    } = body;

    if (!email || !password) {
      return NextResponse.json({ message: 'Email and password are required' }, { status: 400 });
    }

    const emailClean = email.trim().toLowerCase();
    const name = `${firstName || ''} ${lastName || ''}`.trim() || emailClean.split('@')[0];

    const bcryptMod = await getBcrypt();

    // Check if user already exists
    let userRes = await pool.query(
      `SELECT id, email, "passwordHash", role FROM "User" WHERE LOWER(email) = $1 AND "deletedAt" IS NULL LIMIT 1`,
      [emailClean]
    );

    let userId: string;
    if (userRes.rows.length === 0) {
      // Create user
      userId = generateCuid();
      const passwordHash = await bcryptMod.hash(password, 10);
      await pool.query(
        `INSERT INTO "User" (
          id, email, "firstName", "lastName", "passwordHash", role, "isVerified", "isActive", "createdAt", "updatedAt"
        ) VALUES (
          $1, $2, $3, $4, $5, 'CUSTOMER', true, true, NOW(), NOW()
        )`,
        [userId, emailClean, firstName || name, lastName, passwordHash]
      );
    } else {
      userId = userRes.rows[0].id;
      // If user exists, verify password if provided
      if (userRes.rows[0].passwordHash) {
        const match = await bcryptMod.compare(password, userRes.rows[0].passwordHash);
        if (!match) {
          return NextResponse.json({ message: 'Incorrect password for existing account' }, { status: 401 });
        }
      }
    }

    // Determine referral code
    const rawCode = preferredCode || `${((firstName || name).split(/\s+/)[0] || 'DENIM')}10`;
    let referralCode = normalizeCode(rawCode);
    if (!referralCode) referralCode = `DNM${Math.floor(100 + Math.random() * 900)}`;

    // Pick unique code across both AffiliatePartner and Discount
    for (let attempt = 0; attempt < 8; attempt++) {
      const [pCheck, dCheck] = await Promise.all([
        pool.query(`SELECT 1 FROM "AffiliatePartner" WHERE "referralCode" = $1 LIMIT 1`, [referralCode]),
        pool.query(`SELECT 1 FROM "Discount" WHERE code = $1 LIMIT 1`, [referralCode]),
      ]);
      if (pCheck.rows.length === 0 && dCheck.rows.length === 0) break;
      referralCode = `${referralCode.slice(0, 16)}${Math.floor(10 + Math.random() * 990)}`;
    }

    // Check if partner already exists
    let partnerRes = await pool.query(
      `SELECT id, "referralCode" FROM "AffiliatePartner" WHERE "userId" = $1 OR LOWER(email) = $2 LIMIT 1`,
      [userId, emailClean]
    );

    let partnerId: string;
    if (partnerRes.rows.length > 0) {
      partnerId = partnerRes.rows[0].id;
      referralCode = partnerRes.rows[0].referralCode || referralCode;
      await pool.query(
        `UPDATE "AffiliatePartner" 
         SET status = 'APPROVED'::"AffiliateStatus", "socialHandle" = COALESCE($1, "socialHandle"),
             "payoutMethod" = $2, "payoutDetails" = $3::jsonb, "updatedAt" = NOW()
         WHERE id = $4`,
        [socialHandle || null, payoutMethod, JSON.stringify({ account: payoutAccount }), partnerId]
      );
    } else {
      partnerId = generateCuid();
      await pool.query(
        `INSERT INTO "AffiliatePartner" (
          id, "userId", name, email, "socialHandle", "referralCode", "commissionRatePct",
          status, "payoutMethod", "payoutDetails", "eligibleProductIds", "createdAt", "updatedAt"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, 10,
          'APPROVED'::"AffiliateStatus", $7, $8::jsonb, ARRAY[]::text[], NOW(), NOW()
        )
        ON CONFLICT (email) DO UPDATE SET "updatedAt" = NOW()`,
        [partnerId, userId, name, emailClean, socialHandle || null, referralCode, payoutMethod, JSON.stringify({ account: payoutAccount })]
      );
    }

    // Ensure 10% Discount and AffiliateCoupon exist
    await ensurePartnerCoupon(pool, partnerId, referralCode);

    return NextResponse.json({
      success: true,
      partnerId,
      referralCode,
      email: emailClean,
      message: 'Account registered and affiliate profile activated!',
    });
  } catch (err: unknown) {
    console.error('[affiliate POST error]', err);
    const message = err instanceof Error ? err.message : 'Registration failed';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getWebDbPool();
  try {
    const body = await req.json();
    const { referralCode, payoutMethod, payoutAccount, socialHandle } = body;
    const callerEmail = caller.email.trim().toLowerCase();

    const partnerRes = await pool.query(
      `SELECT * FROM "AffiliatePartner" WHERE LOWER(email) = $1 OR ("userId" IS NOT NULL AND "userId" = $2) LIMIT 1`,
      [callerEmail, caller.id || null]
    );

    if (partnerRes.rows.length === 0) {
      return NextResponse.json({ message: 'Affiliate partner not found' }, { status: 404 });
    }

    const partner = partnerRes.rows[0];
    const oldCode = partner.referralCode;

    let newCode = oldCode;
    if (referralCode && typeof referralCode === 'string') {
      const normalized = normalizeCode(referralCode);
      if (normalized && normalized !== oldCode) {
        // Check availability
        const [pCheck, dCheck] = await Promise.all([
          pool.query(`SELECT 1 FROM "AffiliatePartner" WHERE "referralCode" = $1 AND id != $2 LIMIT 1`, [normalized, partner.id]),
          pool.query(`SELECT 1 FROM "Discount" WHERE code = $1 LIMIT 1`, [normalized]),
        ]);
        if (pCheck.rows.length > 0 || dCheck.rows.length > 0) {
          return NextResponse.json({ message: 'This referral code is already in use' }, { status: 400 });
        }
        newCode = normalized;

        // Update Discount record if old code exists
        await pool.query(
          `UPDATE "Discount" SET code = $1, "updatedAt" = NOW() WHERE code = $2`,
          [newCode, oldCode]
        );
      }
    }

    const payoutDetails = partner.payoutDetails || {};
    if (payoutAccount) {
      payoutDetails.account = payoutAccount;
    }

    await pool.query(
      `UPDATE "AffiliatePartner" 
       SET "referralCode" = $1,
           "payoutMethod" = COALESCE($2, "payoutMethod"),
           "payoutDetails" = $3::jsonb,
           "socialHandle" = COALESCE($4, "socialHandle"),
           "updatedAt" = NOW()
       WHERE id = $5`,
      [newCode, payoutMethod || null, JSON.stringify(payoutDetails), socialHandle || null, partner.id]
    );

    // Make sure coupon is linked to newCode
    await ensurePartnerCoupon(pool, partner.id, newCode).catch(() => {});

    return NextResponse.json({
      success: true,
      referralCode: newCode,
      message: 'Affiliate profile updated successfully',
    });
  } catch (err: unknown) {
    console.error('[affiliate PATCH error]', err);
    const message = err instanceof Error ? err.message : 'Update failed';
    return NextResponse.json({ message }, { status: 500 });
  }
}
