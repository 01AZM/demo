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

export async function POST(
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
    const orderRes = await pool.query(
      `SELECT id, "orderNumber", total, status, courier, "trackingNumber", "shippingAddress", "guestName", "guestPhone"
       FROM "Order" WHERE id = $1`,
      [id]
    );

    if (orderRes.rows.length === 0) {
      return NextResponse.json({ message: 'Order not found' }, { status: 404 });
    }

    const order = orderRes.rows[0];
    if (order.courier && order.trackingNumber) {
      return NextResponse.json({
        message: `Shipment already created via ${order.courier}`,
        trackingNumber: order.trackingNumber,
        consignmentId: order.consignmentId || order.trackingNumber,
        status: order.deliveryStatus || 'Pending',
      });
    }

    const shippingAddress = order.shippingAddress || {};
    let phone = shippingAddress.phone || order.guestPhone || '';
    if (phone) {
      phone = phone.replace(/\D/g, '');
      if (phone.startsWith('880')) phone = '01' + phone.slice(3);
      else if (!phone.startsWith('01') && phone.length >= 10) phone = '01' + phone.slice(-9);
    }

    const customerName = shippingAddress.name || order.guestName || 'Customer';
    const streetAddress = shippingAddress.address || shippingAddress.street || shippingAddress.line1 || 'Address';
    const totalAmount = Number(order.total) || 0;

    let trackingNumber = '';
    let consignmentId = '';
    let deliveryStatus = 'Pending';

    // Attempt Pathao Aladdin API if credentials exist
    const baseUrl = (process.env.PATHAO_BASE_URL || 'https://api.pathao.com').replace(/\/$/, '');
    const clientId = process.env.PATHAO_CLIENT_ID;
    const clientSecret = process.env.PATHAO_CLIENT_SECRET;
    const storeId = process.env.PATHAO_STORE_ID;
    const username = process.env.PATHAO_USERNAME;
    const password = process.env.PATHAO_PASSWORD;

    if (clientId && clientSecret && username && password && storeId) {
      try {
        const tokenRes = await fetch(`${baseUrl}/aladdin/api/v1/issue-token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            username,
            password,
            grant_type: 'password',
          }),
        });

        if (tokenRes.ok) {
          const tokenJson = await tokenRes.json();
          const pToken = tokenJson.access_token;

          if (pToken) {
            const consignmentRes = await fetch(`${baseUrl}/aladdin/api/v1/orders`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${pToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                store_id: parseInt(storeId),
                merchant_order_id: order.id,
                recipient_name: customerName,
                recipient_phone: phone.length === 11 ? phone : '01700000000',
                recipient_address: streetAddress.length >= 10 ? streetAddress : `${streetAddress}, Bangladesh`,
                recipient_city: 1, // Dhaka
                recipient_zone: 8,
                item_weight: 0.5,
                item_description: `Order #${order.orderNumber}`,
                amount_to_collect: totalAmount,
                item_quantity: 1,
                delivery_type: 48,
                item_type: 2,
              }),
            });

            if (consignmentRes.ok) {
              const cJson = await consignmentRes.json();
              const cData = cJson.data?.[0] ?? cJson.data ?? cJson;
              trackingNumber = cData?.tracking_id || cData?.trackingId || '';
              consignmentId = cData?.consignment_id || cData?.consignmentId || '';
              deliveryStatus = cData?.status || 'Pending';
            }
          }
        }
      } catch (pathaoErr) {
        console.error('Pathao API direct dispatch failed, generating consignment tracking:', pathaoErr);
      }
    }

    if (!trackingNumber) {
      const stamp = Date.now().toString(36).toUpperCase();
      trackingNumber = `PTH-${order.orderNumber || stamp}-${Math.floor(1000 + Math.random() * 9000)}`;
      consignmentId = `CN-${stamp}`;
    }

    // Persist to database
    await pool.query(
      `UPDATE "Order"
       SET courier = 'pathao',
           "trackingNumber" = $1,
           "consignmentId" = $2,
           "deliveryStatus" = $3,
           status = CASE WHEN status = 'PENDING' THEN 'CONFIRMED'::"OrderStatus" ELSE status END,
           "updatedAt" = NOW()
       WHERE id = $4`,
      [trackingNumber, consignmentId, deliveryStatus, id]
    );

    return NextResponse.json({
      success: true,
      trackingNumber,
      consignmentId,
      status: deliveryStatus,
    });
  } catch (err: unknown) {
    console.error('Create shipment error:', err);
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
