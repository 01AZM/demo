import { NextResponse } from 'next/server';
import { auth, decodeJwt } from '@/lib/auth';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

const ALLOWED_STAFF_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'MANAGER',
  'SUPPORT_STAFF',
]);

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

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const caller = await getCaller(req);
  if (!caller || !ALLOWED_STAFF_ROLES.has(caller.role)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const pool = getAdminPool();
  try {
    const res = await pool.query(
      `SELECT 
        o.id,
        o."orderNumber",
        o."userId",
        o.status,
        o.subtotal,
        o.discount,
        o."shippingCost",
        o.total,
        o."guestEmail",
        o."guestName",
        o."guestPhone",
        o.notes,
        o."trackingNumber",
        o.courier,
        o."consignmentId",
        o."deliveryStatus",
        o."shippingAddress",
        o."billingAddress",
        o."createdAt",
        o."updatedAt",
        COALESCE(
          json_agg(
            json_build_object(
              'id', oi.id,
              'quantity', oi.quantity,
              'unitPrice', oi."unitPrice",
              'price', oi."unitPrice",
              'total', oi.total,
              'snapshot', oi.snapshot,
              'product', json_build_object(
                'id', p.id,
                'name', p.name,
                'slug', p.slug,
                'images', p.images
              ),
              'productName', COALESCE(p.name, (oi.snapshot->>'name')),
              'variant', json_build_object(
                'size', pv.size,
                'color', pv.color
              ),
              'variantLabel', COALESCE(
                NULLIF(TRIM(CONCAT(pv.size, ' / ', pv.color)), ' / '),
                NULLIF(TRIM(CONCAT(oi.snapshot->>'size', ' / ', oi.snapshot->>'color')), ' / ')
              )
            )
          ) FILTER (WHERE oi.id IS NOT NULL),
          '[]'
        ) as items,
        CASE 
          WHEN u.id IS NOT NULL THEN json_build_object(
            'id', u.id,
            'firstName', u."firstName",
            'lastName', u."lastName",
            'email', u.email,
            'phones', u.phones
          )
          ELSE NULL
        END as user,
        CASE
          WHEN d.id IS NOT NULL THEN json_build_object(
            'code', d.code,
            'type', d.type,
            'value', d.value
          )
          ELSE NULL
        END as "discountRel"
      FROM "Order" o
      LEFT JOIN "OrderItem" oi ON o.id = oi."orderId"
      LEFT JOIN "Product" p ON oi."productId" = p.id
      LEFT JOIN "ProductVariant" pv ON oi."variantId" = pv.id
      LEFT JOIN "User" u ON o."userId" = u.id
      LEFT JOIN "Discount" d ON o."discountId" = d.id
      WHERE (o.id = $1 OR o."orderNumber" = $1) AND o."deletedAt" IS NULL
      GROUP BY o.id, u.id, d.id
      LIMIT 1`,
      [id]
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const order = res.rows[0];
    return NextResponse.json(order);
  } catch (err: unknown) {
    console.error('Error fetching order detail:', err);
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Database error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const caller = await getCaller(req);
  if (!caller || !ALLOWED_STAFF_ROLES.has(caller.role)) {
    return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
  }

  const pool = getAdminPool();
  try {
    const body = await req.json();

    // 1. Status Update
    if (body.status) {
      const updateRes = await pool.query(
        `UPDATE "Order" 
         SET status = $1::"OrderStatus", "updatedAt" = NOW()
         WHERE (id = $2 OR "orderNumber" = $2) AND "deletedAt" IS NULL
         RETURNING id, status`,
        [body.status, id]
      );

      if (updateRes.rows.length === 0) {
        return NextResponse.json({ message: 'Order not found' }, { status: 404 });
      }

      // Record in OrderStatusHistory
      try {
        const orderCuid = updateRes.rows[0].id;
        const histId = 'c' + (await import('node:crypto')).randomBytes(12).toString('hex');
        await pool.query(
          `INSERT INTO "OrderStatusHistory" (id, "orderId", status, note, "changedBy", "createdAt")
           VALUES ($1, $2, $3::"OrderStatus", $4, $5, NOW())`,
          [histId, orderCuid, body.status, body.note || `Status changed to ${body.status}`, caller.id]
        );
      } catch (histErr) {
        console.error('Failed to record order status history:', histErr);
      }

      return NextResponse.json({ success: true, status: body.status });
    }

    // 2. Customer contact update
    if (body.guestName !== undefined || body.guestEmail !== undefined || body.guestPhone !== undefined) {
      const updateRes = await pool.query(
        `UPDATE "Order" 
         SET "guestName" = COALESCE($1, "guestName"),
             "guestEmail" = COALESCE($2, "guestEmail"),
             "guestPhone" = COALESCE($3, "guestPhone"),
             "updatedAt" = NOW()
         WHERE (id = $4 OR "orderNumber" = $4) AND "deletedAt" IS NULL
         RETURNING id`,
        [body.guestName ?? null, body.guestEmail ?? null, body.guestPhone ?? null, id]
      );

      if (updateRes.rows.length === 0) {
        return NextResponse.json({ message: 'Order not found' }, { status: 404 });
      }

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ message: 'No recognized update fields' }, { status: 400 });
  } catch (err: unknown) {
    console.error('Error updating order:', err);
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Database error' },
      { status: 500 }
    );
  }
}
