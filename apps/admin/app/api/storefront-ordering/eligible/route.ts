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

  const { searchParams } = new URL(req.url);
  const surface = (searchParams.get('surface') || 'shop').toLowerCase();
  const search = (searchParams.get('search') || '').trim();
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 200);

  const pool = getAdminPool();
  try {
    // Condition by surface
    let surfaceCondition = '';
    if (surface === 'shop') {
      surfaceCondition = `
        AND p."isOneOfOne" = false
        AND NOT EXISTS (
          SELECT 1 FROM "ProductVariant" pv
          WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
        )
      `;
    } else if (surface === 'new-arrivals') {
      surfaceCondition = 'AND p."isNewArrival" = true';
    } else if (surface === 'best-sellers') {
      surfaceCondition = 'AND p."isFeatured" = true';
    } else if (surface === 'trending') {
      surfaceCondition = 'AND p."isTrending" = true';
    } else if (surface === 'one-of-one') {
      surfaceCondition = 'AND p."isOneOfOne" = true';
    } else if (surface === 'pre-order') {
      surfaceCondition = `
        AND EXISTS (
          SELECT 1 FROM "ProductVariant" pv
          WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
        )
      `;
    }

    const params: any[] = [surface];
    let searchCondition = '';
    if (search) {
      params.push(`%${search}%`);
      searchCondition = `AND (p.name ILIKE $${params.length} OR p.slug ILIKE $${params.length})`;
    }
    params.push(limit);
    const limitPlaceholder = `$${params.length}`;

    const query = `
      SELECT
        p.id,
        p.name,
        p.slug,
        p.images,
        p."isActive",
        p."isNewArrival",
        p."isFeatured",
        p."isTrending",
        p."isOneOfOne",
        EXISTS(
          SELECT 1 FROM "StorefrontProductOrder" spo
          WHERE spo.surface = $1 AND spo."productId" = p.id
        ) as "alreadyOnSurface"
      FROM "Product" p
      WHERE p."isActive" = true
        AND p."deletedAt" IS NULL
        ${surfaceCondition}
        ${searchCondition}
      ORDER BY p."createdAt" DESC
      LIMIT ${limitPlaceholder}
    `;

    const res = await pool.query(query, params);

    const eligible = res.rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      thumbnail: Array.isArray(row.images) && row.images.length > 0 ? row.images[0] : null,
      isActive: Boolean(row.isActive),
      isNewArrival: Boolean(row.isNewArrival),
      isFeatured: Boolean(row.isFeatured),
      isTrending: Boolean(row.isTrending),
      isOneOfOne: Boolean(row.isOneOfOne),
      alreadyOnSurface: Boolean(row.alreadyOnSurface),
    }));

    return NextResponse.json(eligible);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database error';
    return NextResponse.json({ message }, { status: 500 });
  }
}
