import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { auth } from '@/lib/auth';
import { getWebDbPool } from '@/lib/db';
import { sendServerMetaPurchase } from '@/lib/meta-server';

export const dynamic = 'force-dynamic';

function generateCuid(): string {
  return 'c' + crypto.randomBytes(12).toString('hex');
}

function extractClientIp(req: Request): string | undefined {
  const headerKeys = [
    'cf-connecting-ip',
    'x-real-ip',
    'x-forwarded-for',
    'x-nf-client-connection-ip',
    'true-client-ip',
    'fastly-client-ip',
  ];

  const ips: string[] = [];
  for (const key of headerKeys) {
    const val = req.headers.get(key);
    if (!val) continue;
    const parts = val.split(',').map((s) => s.trim()).filter(Boolean);
    ips.push(...parts);
  }

  // Meta strongly prefers IPv6 over IPv4 for IPv6-enabled visitors
  const ipv6 = ips.find((ip) => ip.includes(':') && !ip.startsWith('::ffff:'));
  if (ipv6) return ipv6;

  const ipv4 = ips.find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
  return ipv4 || ips[0] || undefined;
}

export async function POST(req: Request) {
  const pool = getWebDbPool();
  let client;

  try {
    const session = await auth();
    const body = await req.json();
    const {
      items,
      shippingAddress,
      discountCode,
      referralCode,
      guestEmail,
      guestName,
      guestPhone,
      fbp,
      fbc,
      testEventCode: explicitTestCode,
    } = body;

    const cookieHeader = req.headers.get('cookie') || '';
    let testEventCode = explicitTestCode;
    if (!testEventCode) {
      const match = cookieHeader.match(/(^|;\s*)meta_test_event_code=([^;]+)/);
      if (match && match[2]) testEventCode = decodeURIComponent(match[2]);
    }

    const clientIp = extractClientIp(req);
    const clientUserAgent = req.headers.get('user-agent') || undefined;
    const vidMatch = cookieHeader.match(/(^|;\s*)_dm_vid=([^;]+)/);
    const visitorExternalId = vidMatch && vidMatch[2] ? decodeURIComponent(vidMatch[2]) : undefined;
    const resolvedExternalId = body.externalId || session?.user?.id || visitorExternalId || undefined;
    const fbpCookieMatch = !fbp ? cookieHeader.match(/(^|;\s*)_fbp=([^;]+)/) : null;
    const resolvedFbp = fbp || (fbpCookieMatch && fbpCookieMatch[2] ? decodeURIComponent(fbpCookieMatch[2]) : undefined);
    const fbcCookieMatch = !fbc ? cookieHeader.match(/(^|;\s*)_fbc=([^;]+)/) : null;
    let resolvedFbc = fbc || (fbcCookieMatch && fbcCookieMatch[2] ? decodeURIComponent(fbcCookieMatch[2]) : undefined);
    if (!resolvedFbc) {
      const refUrl = req.headers.get('referer') || '';
      try {
        const u = new URL(refUrl);
        const fbclid = u.searchParams.get('fbclid');
        if (fbclid) {
          resolvedFbc = `fb.1.${Date.now()}.${fbclid}`;
        }
      } catch {}
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ success: false, message: 'Cart items required' }, { status: 400 });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    // 1. Calculate subtotal & resolve items
    let subtotal = 0;
    const resolvedItems = [];

    for (const item of items) {
      const vRes = await client.query(
        `SELECT v.id, v."productId", v.sku, v.size, v.color, v.price as "variantPrice", v.stock,
                v."isPreorder", v."preorderDispatchWindow", v."preorderDepositPct",
                p.price as "productPrice", p.name as "productName", p.images as "productImages"
         FROM "ProductVariant" v
         JOIN "Product" p ON v."productId" = p.id
         WHERE v.id = $1`,
        [item.variantId]
      );

      if (vRes.rows.length === 0) {
        throw new Error(`Variant not found: ${item.variantId}`);
      }

      const v = vRes.rows[0];
      const unitPrice = Number(v.variantPrice ?? v.productPrice ?? 0);
      const qty = Number(item.quantity) || 1;
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;
      const isPreorderItem = Boolean(v.isPreorder);

      const snapshot = {
        name: v.productName || 'Denimisia Item',
        sku: v.sku || null,
        size: v.size || null,
        color: v.color || null,
        image: Array.isArray(v.productImages) && v.productImages.length > 0 ? v.productImages[0] : null,
      };

      resolvedItems.push({
        id: generateCuid(),
        productId: v.productId,
        variantId: v.id,
        quantity: qty,
        unitPrice,
        total: lineTotal,
        isPreorder: isPreorderItem,
        preorderDispatchWindow: isPreorderItem ? (v.preorderDispatchWindow ?? null) : null,
        preorderDepositPct: isPreorderItem ? (v.preorderDepositPct ?? null) : null,
        snapshot,
      });
    }

    // 2. Validate discount & affiliate attribution
    let discountAmount = 0;
    let discountId: string | null = null;
    let affiliatePartnerId: string | null = null;
    let affiliateReferralCode: string | null = null;
    let commissionAmount = 0;

    const promoCode = (discountCode || referralCode || '').trim().toUpperCase();

    if (promoCode) {
      // Check Discount table
      const dRes = await client.query(
        `SELECT d.*, ac."partnerId", p."referralCode" as "partnerReferralCode", p."commissionRatePct", p."eligibleProductIds"
         FROM "Discount" d
         LEFT JOIN "AffiliateCoupon" ac ON d.id = ac."discountId" AND ac."isPaused" = false
         LEFT JOIN "AffiliatePartner" p ON ac."partnerId" = p.id AND p.status = 'APPROVED'
         WHERE UPPER(d.code) = $1 AND d."deletedAt" IS NULL AND d."isActive" = true LIMIT 1`,
        [promoCode]
      );

      if (dRes.rows.length > 0) {
        const d = dRes.rows[0];
        discountId = d.id;
        const val = Number(d.value) || 0;

        const discProducts = Array.isArray(d.applicableProductIds) ? d.applicableProductIds : [];
        const partnerProducts = Array.isArray(d.eligibleProductIds) ? d.eligibleProductIds : [];
        const scopedProductIds: string[] = discProducts.length > 0 ? discProducts : partnerProducts;

        let eligibleSubtotal = subtotal;
        if (scopedProductIds.length > 0) {
          const matchingItems = resolvedItems.filter((item) =>
            scopedProductIds.includes(item.productId) ||
            scopedProductIds.includes(item.variantId)
          );
          eligibleSubtotal = matchingItems.reduce((acc, item) => acc + (Number(item.total) || 0), 0);
        }

        if (d.type === 'PERCENTAGE') {
          discountAmount = Math.round((eligibleSubtotal * val) / 100);
        } else if (d.type === 'FIXED_AMOUNT') {
          discountAmount = Math.min(eligibleSubtotal, val);
        }

        // Increment discount usage
        await client.query(
          `UPDATE "Discount" SET "usedCount" = "usedCount" + 1, "updatedAt" = NOW() WHERE id = $1`,
          [d.id]
        );

        if (d.partnerId) {
          affiliatePartnerId = d.partnerId;
          affiliateReferralCode = d.partnerReferralCode || promoCode;
          const commRate = Number(d.commissionRatePct) || 10;
          commissionAmount = Math.round((eligibleSubtotal * commRate) / 100);
        }
      }

      // Check AffiliatePartner directly if not matched via coupon
      if (!affiliatePartnerId) {
        const pRes = await client.query(
          `SELECT id, "referralCode", "commissionRatePct", "eligibleProductIds" 
           FROM "AffiliatePartner" 
           WHERE UPPER("referralCode") = $1 AND status = 'APPROVED' LIMIT 1`,
          [promoCode]
        );
        if (pRes.rows.length > 0) {
          const partner = pRes.rows[0];
          affiliatePartnerId = partner.id;
          affiliateReferralCode = partner.referralCode;

          const partnerProducts = Array.isArray(partner.eligibleProductIds) ? partner.eligibleProductIds : [];
          let eligibleSubtotal = subtotal;
          if (partnerProducts.length > 0) {
            const matchingItems = resolvedItems.filter((item) =>
              partnerProducts.includes(item.productId) ||
              partnerProducts.includes(item.variantId)
            );
            eligibleSubtotal = matchingItems.reduce((acc, item) => acc + (Number(item.total) || 0), 0);
          }

          if (discountAmount === 0) {
            discountAmount = Math.round((eligibleSubtotal * 10) / 100);
          }
          const commRate = Number(partner.commissionRatePct) || 10;
          commissionAmount = Math.round((eligibleSubtotal * commRate) / 100);
        }
      }
    }

    // 3. Shipping cost (derived from Shipping Zones in StoreSetting; use pool outside tx so errors never abort tx)
    let dhakaFee = 80;
    let outsideFee = 130;
    let freeThreshold = 1500;
    try {
      const settingsRes = await pool.query(
        `SELECT "freeShippingThreshold", "dhakaShippingCost", "outsideDhakaShippingCost", "storeInfo"
         FROM "StoreSetting" LIMIT 1`
      );
      if (settingsRes.rows.length > 0) {
        const s = settingsRes.rows[0];
        if (s.freeShippingThreshold != null) freeThreshold = Number(s.freeShippingThreshold);
        if (s.dhakaShippingCost != null) dhakaFee = Number(s.dhakaShippingCost);
        if (s.outsideDhakaShippingCost != null) outsideFee = Number(s.outsideDhakaShippingCost);
        const zones = Array.isArray(s.storeInfo?.shippingZones) ? s.storeInfo.shippingZones : [];
        for (const z of zones) {
          const zName = String(z?.name ?? '').toLowerCase();
          const m = String(z?.rate ?? '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
          if (!m) continue;
          const n = Number(m[1]);
          if (!Number.isFinite(n) || n < 0) continue;
          if (zName.includes('outside') && zName.includes('dhaka')) outsideFee = n;
          else if (zName.includes('inside') && zName.includes('dhaka')) dhakaFee = n;
        }
      }
    } catch {}

    const city = (shippingAddress?.city || '').toLowerCase();
    const isInsideDhaka = city.includes('dhaka');
    let shippingCost = isInsideDhaka ? dhakaFee : outsideFee;
    if (freeThreshold > 0 && subtotal - discountAmount >= freeThreshold) {
      shippingCost = 0;
    }

    const total = Math.max(0, subtotal - discountAmount + shippingCost);

    // 4. Generate next order number
    const latestRes = await client.query(
      `SELECT "orderNumber" FROM "Order" 
       WHERE "orderNumber" LIKE 'DEN-%' 
       ORDER BY "orderNumber" DESC LIMIT 1`
    );

    let nextSeq = 1;
    if (latestRes.rows.length > 0 && latestRes.rows[0].orderNumber) {
      const match = latestRes.rows[0].orderNumber.match(/\d+/);
      if (match) nextSeq = parseInt(match[0], 10) + 1;
    }
    const orderNumber = `DEN-${String(nextSeq).padStart(6, '0')}`;

    // 5. User attribution
    let userId: string | null = session?.user?.id || null;
    const email = (session?.user?.email || guestEmail || '').trim().toLowerCase();
    const name = (session?.user?.name || guestName || shippingAddress?.name || 'Customer').trim();
    const phone = (guestPhone || shippingAddress?.phone || '').trim();

    if (!userId && email) {
      const uRes = await client.query(`SELECT id FROM "User" WHERE email = $1 LIMIT 1`, [email]);
      if (uRes.rows.length > 0) {
        userId = uRes.rows[0].id;
      } else {
        userId = generateCuid();
        await client.query(
          `INSERT INTO "User" (id, email, "firstName", "lastName", phones, role, "isVerified", "isActive", "createdAt", "updatedAt")
           VALUES ($1, $2, $3, '', ARRAY[$4]::text[], 'CUSTOMER', true, true, NOW(), NOW())`,
          [userId, email, name, phone]
        );
      }
    }

    // 6. Create Order
    const orderId = generateCuid();
    await client.query(
      `INSERT INTO "Order" (
        id, "orderNumber", "userId", status,
        "shippingAddress", subtotal, discount, "shippingCost", total,
        "discountId", "guestEmail", "guestName", "guestPhone",
        "affiliatePartnerId", "affiliateReferralCode", "affiliateAttributionType",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, 'PENDING'::"OrderStatus",
        $4::jsonb, $5, $6, $7, $8,
        $9, $10, $11, $12,
        $13, $14, $15,
        NOW(), NOW()
      )`,
      [
        orderId,
        orderNumber,
        userId,
        JSON.stringify(shippingAddress || {}),
        subtotal,
        discountAmount,
        shippingCost,
        total,
        discountId,
        email,
        name,
        phone,
        affiliatePartnerId,
        affiliateReferralCode,
        affiliatePartnerId ? 'COUPON' : null,
      ]
    );

    // 7. Insert OrderItems & Decrement Stock / Increment Preorder Count
    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO "OrderItem" (
          id, "orderId", "productId", "variantId", quantity, "unitPrice", total, snapshot,
          "isPreorder", "preorderDispatchWindow", "preorderDepositPct", "createdAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, NOW())`,
        [
          item.id,
          orderId,
          item.productId,
          item.variantId,
          item.quantity,
          item.unitPrice,
          item.total,
          JSON.stringify(item.snapshot),
          item.isPreorder,
          item.preorderDispatchWindow,
          item.preorderDepositPct,
        ]
      );

      if (item.isPreorder) {
        await client.query(
          `UPDATE "ProductVariant"
           SET "preorderCount" = "preorderCount" + $1, "updatedAt" = NOW()
           WHERE id = $2`,
          [item.quantity, item.variantId]
        );
      } else {
        await client.query(
          `UPDATE "ProductVariant" 
           SET stock = GREATEST(0, stock - $1), "updatedAt" = NOW()
           WHERE id = $2`,
          [item.quantity, item.variantId]
        );
      }
    }

    // 8. Record AffiliateCommission if applicable
    if (affiliatePartnerId && commissionAmount > 0) {
      await client.query(
        `INSERT INTO "AffiliateCommission" (
          id, "partnerId", "orderId", "attributionSource", "couponCode",
          "eligibleSubtotal", "commissionRatePct", amount, status, "isSelfReferral", "createdAt", "updatedAt"
        ) VALUES (
          $1, $2, $3, 'COUPON', $4,
          $5, 10, $6, 'PENDING'::"AffiliateCommissionStatus", false, NOW(), NOW()
        )`,
        [generateCuid(), affiliatePartnerId, orderId, promoCode, subtotal, commissionAmount]
      );
    }

    // 9. Status history
    await client.query(
      `INSERT INTO "OrderStatusHistory" (
        id, "orderId", "fromStatus", "toStatus", "changedBy", note, "createdAt"
      ) VALUES ($1, $2, 'PENDING'::"OrderStatus", 'PENDING'::"OrderStatus", $3, $4, NOW())`,
      [generateCuid(), orderId, userId, 'Order placed via storefront checkout']
    );

    await client.query('COMMIT');

    // 10. Fire Server-Side Meta Conversions API (CAPI) Purchase event
    const nameParts = (name || '').trim().split(/\s+/);
    const firstName = nameParts[0] || 'Customer';
    const lastName = nameParts.slice(1).join(' ') || nameParts[0] || 'Customer';
    const finalCity = (shippingAddress?.city || '').trim() || 'Dhaka';
    const finalState = (shippingAddress?.state || shippingAddress?.city || '').trim() || 'Dhaka';
    const finalZip = (shippingAddress?.zip || shippingAddress?.postalCode || '').trim() || '1200';
    const finalCountry = (shippingAddress?.country || 'BD').trim();

    sendServerMetaPurchase({
      orderId,
      orderNumber,
      total,
      items: resolvedItems.map((ri) => ({
        productId: ri.snapshot?.name || ri.productId,
        quantity: ri.quantity,
        unitPrice: ri.unitPrice,
      })),
      customer: {
        email,
        phone,
        firstName,
        lastName,
        city: finalCity,
        state: finalState,
        zip: finalZip,
        country: finalCountry,
        externalId: resolvedExternalId,
      },
      clientIp,
      clientUserAgent,
      fbp: resolvedFbp,
      fbc: resolvedFbc,
      testEventCode,
    }).catch((err) => {
      console.warn('[Meta CAPI] Non-blocking dispatch failed:', err);
    });

    return NextResponse.json({
      success: true,
      data: {
        id: orderId,
        orderNumber,
        total,
      },
    });
  } catch (err: unknown) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch {}
    }
    const message = err instanceof Error ? err.message : 'Order creation failed';
    return NextResponse.json({ success: false, message }, { status: 500 });
  } finally {
    if (client) client.release();
  }
}
