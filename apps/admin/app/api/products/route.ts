import { NextResponse } from 'next/server';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const pool = getAdminPool();
  try {
    const { searchParams } = new URL(req.url);
    const limit = Math.min(Number(searchParams.get('limit')) || 100, 200);

    const res = await pool.query(`
      SELECT 
        p.id, p.name, p.slug, p.price, p."compareAtPrice", p."isActive",
        p."isFeatured", p."isTrending", p."isNewArrival", p."isOneOfOne", p."isHot",
        p.images,
        CASE WHEN p."isActive" THEN 'ACTIVE' ELSE 'DRAFT' END as status,
        (NOT p."isActive") as "isArchived",
        COALESCE(
          json_agg(
            json_build_object(
              'id', v.id,
              'sku', v.sku,
              'size', v.size,
              'color', v.color,
              'stock', v.stock,
              'price', v.price
            )
          ) FILTER (WHERE v.id IS NOT NULL AND v."deletedAt" IS NULL),
          '[]'
        ) as variants
      FROM "Product" p
      LEFT JOIN "ProductVariant" v ON p.id = v."productId"
      WHERE p."deletedAt" IS NULL
      GROUP BY p.id
      ORDER BY p."createdAt" DESC
      LIMIT $1
    `, [limit]);

    return NextResponse.json({
      products: res.rows,
      total: res.rows.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to query products';
    return NextResponse.json({ message }, { status: 500 });
  }
}
