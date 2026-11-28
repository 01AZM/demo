import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { auth, decodeJwt } from '@/lib/auth';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

function generateCuid(): string {
  return 'c' + crypto.randomBytes(12).toString('hex');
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
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit')) || 20));
    const status = searchParams.get('status');
    const isPreorder = searchParams.get('isPreorder') === 'true' || status === 'PRE_ORDER';
    const offset = (page - 1) * limit;

    const conditions = ['o."deletedAt" IS NULL'];
    const values: any[] = [];

    if (status && status !== 'PRE_ORDER') {
      values.push(status);
      conditions.push(`o.status = $${values.length}::"OrderStatus"`);
    }

    const preorderPredicate = `EXISTS (
      SELECT 1 FROM "OrderItem" oi_pre
      LEFT JOIN "ProductVariant" pv_pre ON pv_pre.id = oi_pre."variantId"
      WHERE oi_pre."orderId" = o.id
        AND (COALESCE(oi_pre."isPreorder", false) = true OR COALESCE(pv_pre."isPreorder", false) = true)
    )`;

    if (isPreorder) {
      conditions.push(preorderPredicate);
    }

    const whereClause = conditions.join(' AND ');

    const countRes = await pool.query(
      `SELECT count(*)::int as total FROM "Order" o WHERE ${whereClause}`,
      values
    );
    const total = countRes.rows[0]?.total ?? 0;

    const dataRes = await pool.query(
      `SELECT 
        o.id, o."orderNumber", o."userId", o.status,
        o.subtotal, o.discount, o."shippingCost", o.total,
        o."guestEmail", o."guestName", o."guestPhone",
        o."createdAt", o."updatedAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', oi.id,
              'quantity', oi.quantity,
              'unitPrice', oi."unitPrice",
              'total', oi.total,
              'isPreorder', (COALESCE(oi."isPreorder", false) OR COALESCE(pv."isPreorder", false)),
              'preorderDispatchWindow', COALESCE(oi."preorderDispatchWindow", pv."preorderDispatchWindow"),
              'preorderDepositPct', COALESCE(oi."preorderDepositPct", pv."preorderDepositPct")
            )
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) as items,
        json_build_object(
          'firstName', u."firstName",
          'lastName', u."lastName",
          'email', u.email,
          'phones', u.phones
        ) as user,
        CASE WHEN cb.id IS NOT NULL THEN json_build_object(
          'firstName', cb."firstName",
          'lastName', cb."lastName"
        ) ELSE NULL END as "createdByUser"
      FROM "Order" o
      LEFT JOIN "OrderItem" oi ON o.id = oi."orderId"
      LEFT JOIN "ProductVariant" pv ON oi."variantId" = pv.id
      LEFT JOIN "User" u ON o."userId" = u.id
      LEFT JOIN "User" cb ON o."createdBy" = cb.id
      WHERE ${whereClause}
      GROUP BY o.id, u.id, cb.id
      ORDER BY o."createdAt" DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset]
    );

    return NextResponse.json({
      orders: dataRes.rows,
      total,
      page,
      limit,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to query orders';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const caller = await getCaller(req);
  if (!caller) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const allowedRoles = ['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'SUPPORT_STAFF'];
  if (!allowedRoles.includes(caller.role)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const pool = getAdminPool();
  let client;

  try {
    const body = await req.json();
    const {
      items,
      shippingAddress,
      shippingCost = 0,
      customDiscount = 0,
      discountCode,
      guestName,
      guestEmail,
      guestPhone,
      notes,
    } = body;

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ message: 'At least one item is required' }, { status: 400 });
    }
    if (!guestName || !guestEmail || !guestPhone) {
      return NextResponse.json({ message: 'Customer name, email, and phone are required' }, { status: 400 });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    // 1. Resolve variant and product info to compute subtotal
    let subtotal = 0;
    const resolvedItems = [];

    for (const item of items) {
      const vRes = await client.query(
        `SELECT v.id, v."productId", v.sku, v.size, v.color, v.price as "variantPrice", v.stock, 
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
        productName: v.productName,
        snapshot,
      });
    }

    const discountAmount = Math.min(Number(customDiscount) || 0, subtotal);
    const finalShipping = Number(shippingCost) || 0;
    const total = Math.max(0, subtotal - discountAmount + finalShipping);

    // 2. Generate sequential order number DEN-XXXXXX
    const latestRes = await client.query(
      `SELECT "orderNumber" FROM "Order" 
       WHERE "orderNumber" LIKE 'DEN-%' 
       ORDER BY "orderNumber" DESC LIMIT 1`
    );

    let nextSeq = 1;
    if (latestRes.rows.length > 0 && latestRes.rows[0].orderNumber) {
      const match = latestRes.rows[0].orderNumber.match(/\d+/);
      if (match) {
        nextSeq = parseInt(match[0], 10) + 1;
      }
    }
    const orderNumber = `DEN-${String(nextSeq).padStart(6, '0')}`;

    // 3. Find or create shadow customer user
    const emailLower = guestEmail.trim().toLowerCase();
    let customerUserId: string | null = null;

    const userRes = await client.query(
      `SELECT id FROM "User" WHERE email = $1 AND "deletedAt" IS NULL LIMIT 1`,
      [emailLower]
    );

    if (userRes.rows.length > 0) {
      customerUserId = userRes.rows[0].id;
    } else {
      customerUserId = generateCuid();
      await client.query(
        `INSERT INTO "User" (id, email, "firstName", "lastName", phones, role, "isVerified", "isActive", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, '', ARRAY[$4]::text[], 'CUSTOMER', true, true, NOW(), NOW())`,
        [customerUserId, emailLower, guestName.trim(), guestPhone.trim()]
      );
    }

    // 4. Create Order record
    const orderId = generateCuid();
    const orderRes = await client.query(
      `INSERT INTO "Order" (
        id, "orderNumber", "userId", status,
        "shippingAddress", subtotal, discount, "shippingCost", total,
        notes, "guestEmail", "guestName", "guestPhone",
        "createdBy", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, 'PENDING'::"OrderStatus",
        $4::jsonb, $5, $6, $7, $8,
        $9, $10, $11, $12,
        $13, NOW(), NOW()
      ) RETURNING *`,
      [
        orderId,
        orderNumber,
        customerUserId,
        JSON.stringify(shippingAddress || {}),
        subtotal,
        discountAmount,
        finalShipping,
        total,
        notes || null,
        emailLower,
        guestName.trim(),
        guestPhone.trim(),
        caller.id,
      ]
    );

    // 5. Create OrderItem rows and decrement stock
    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO "OrderItem" (
          id, "orderId", "productId", "variantId", quantity, "unitPrice", total, snapshot, "createdAt"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, NOW())`,
        [item.id, orderId, item.productId, item.variantId, item.quantity, item.unitPrice, item.total, JSON.stringify(item.snapshot)]
      );

      await client.query(
        `UPDATE "ProductVariant" 
         SET stock = GREATEST(0, stock - $1), "updatedAt" = NOW()
         WHERE id = $2`,
        [item.quantity, item.variantId]
      );
    }

    // 6. Record OrderStatusHistory
    await client.query(
      `INSERT INTO "OrderStatusHistory" (
        id, "orderId", "fromStatus", "toStatus", "changedBy", note, "createdAt"
      ) VALUES ($1, $2, 'PENDING'::"OrderStatus", 'PENDING'::"OrderStatus", $3, $4, NOW())`,
      [
        generateCuid(),
        orderId,
        caller.id,
        `Order created manually by staff (${caller.email})`,
      ]
    );

    await client.query('COMMIT');

    return NextResponse.json({
      success: true,
      data: {
        id: orderId,
        orderNumber,
        total,
        status: 'PENDING',
      },
    });
  } catch (err: unknown) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {}
    }
    const message = err instanceof Error ? err.message : 'Failed to create order';
    return NextResponse.json({ message }, { status: 500 });
  } finally {
    if (client) {
      client.release();
    }
  }
}
