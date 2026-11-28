import { NextResponse } from 'next/server';
import { getAdminPool } from '@/lib/db';
import { auth, decodeJwt } from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function verifyAuth(req: Request): Promise<boolean> {
  try {
    const session = await auth();
    if (session?.user?.role) return true;
  } catch {}

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = decodeJwt(token);
    if (payload?.role) return true;
  }
  return false;
}

export async function GET(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  try {
    const res = await pool.query(
      `SELECT id, "storeInfo", "freeShippingThreshold", "dhakaShippingCost",
              "outsideDhakaShippingCost", "returnWindowDays", "supportPhone", "supportEmail",
              "lowStockThreshold", "hotSellerConfig", "hotMeterConfig",
              "recentOrderPopupConfig", "affiliateConfig"
       FROM "StoreSetting"
       WHERE id = 'singleton'
       LIMIT 1`,
    );

    if (res.rows.length === 0) {
      return NextResponse.json({ storeInfo: {} });
    }

    const row = res.rows[0];
    return NextResponse.json({
      ...row,
      storeInfo: row.storeInfo || {},
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database query failed';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  try {
    const body = await req.json();
    const current = await pool.query(
      `SELECT "storeInfo" FROM "StoreSetting" WHERE id = 'singleton' LIMIT 1`,
    );

    const existingStoreInfo =
      current.rows[0]?.storeInfo && typeof current.rows[0].storeInfo === 'object'
        ? current.rows[0].storeInfo
        : {};

    const nextStoreInfo = {
      ...existingStoreInfo,
      ...(body.storeInfo || {}),
    };

    await pool.query(
      `INSERT INTO "StoreSetting" (id, "storeInfo", "updatedAt")
       VALUES ('singleton', $1, NOW())
       ON CONFLICT (id) DO UPDATE
       SET "storeInfo" = $1, "updatedAt" = NOW()`,
      [JSON.stringify(nextStoreInfo)],
    );

    return NextResponse.json({ success: true, storeInfo: nextStoreInfo });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database update failed';
    return NextResponse.json({ message }, { status: 500 });
  }
}
