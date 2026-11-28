import { NextResponse } from 'next/server';
import { getAdminPool } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const pool = getAdminPool();
    const res = await pool.query(
      'SELECT id, slug, name, "isOneOfOne", "isHot" FROM "Product" WHERE id = $1 LIMIT 1',
      [id],
    );
    if (res.rows.length === 0) {
      return NextResponse.json({ message: 'Product not found' }, { status: 404 });
    }

    const cmRes = await pool.query(
      'SELECT color, "isHot", "colorHex" FROM "ProductColorMedia" WHERE "productId" = $1',
      [id],
    );

    return NextResponse.json({
      ...res.rows[0],
      colorMedia: cmRes.rows,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database query failed';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const pool = getAdminPool();

    if (typeof body.isOneOfOne === 'boolean') {
      await pool.query(
        'UPDATE "Product" SET "isOneOfOne" = $1, "updatedAt" = NOW() WHERE id = $2',
        [body.isOneOfOne, id],
      );
    }

    if (typeof body.isHot === 'boolean') {
      await pool.query(
        'UPDATE "Product" SET "isHot" = $1, "updatedAt" = NOW() WHERE id = $2',
        [body.isHot, id],
      );
    }

    if (Array.isArray(body.colorMedia)) {
      for (const cm of body.colorMedia) {
        if (cm && cm.color) {
          const colorName = String(cm.color).trim();
          await pool.query(
            `INSERT INTO "ProductColorMedia" (
              id, "productId", color, "isHot", "colorHex", "coverImage", images, position, "createdAt", "updatedAt"
            ) VALUES (
              'pcm_' || substr(md5(random()::text), 1, 20),
              $1, $2, $3, $4, $5, $6, $7, NOW(), NOW()
            )
            ON CONFLICT ("productId", color) DO UPDATE
            SET "isHot" = EXCLUDED."isHot",
                "colorHex" = COALESCE(EXCLUDED."colorHex", "ProductColorMedia"."colorHex"),
                "coverImage" = COALESCE(EXCLUDED."coverImage", "ProductColorMedia"."coverImage"),
                images = CASE WHEN array_length(EXCLUDED.images, 1) > 0 THEN EXCLUDED.images ELSE "ProductColorMedia".images END,
                position = EXCLUDED.position,
                "updatedAt" = NOW()`,
            [
              id,
              colorName,
              Boolean(cm.isHot),
              cm.colorHex || null,
              cm.coverImage || null,
              Array.isArray(cm.images) ? cm.images : [],
              typeof cm.sortOrder === 'number' ? cm.sortOrder : 0,
            ],
          );
        }
      }
    }

    return NextResponse.json({
      success: true,
      isOneOfOne: body.isOneOfOne,
      isHot: body.isHot,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update product';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const pool = getAdminPool();
  const client = await pool.connect();
  try {
    const { id } = await params;

    const check = await client.query('SELECT id, slug, name FROM "Product" WHERE id = $1 LIMIT 1', [id]);
    if (check.rows.length === 0) {
      return NextResponse.json({ message: 'Product not found' }, { status: 404 });
    }
    const { slug, name } = check.rows[0];

    await client.query('BEGIN');

    // 1. Check if orders exist for this product or any of its variants
    const orderCheck = await client.query(
      `SELECT COUNT(*)::int as count FROM "OrderItem" 
       WHERE "productId" = $1 OR "variantId" IN (SELECT id FROM "ProductVariant" WHERE "productId" = $1)`,
      [id],
    );
    const orderCount = orderCheck.rows[0]?.count ?? 0;

    if (orderCount > 0) {
      // Branch A: Orders exist -> Soft delete product & variants, detach from active sections/campaigns/carts
      await client.query('DELETE FROM "CartItem" WHERE "variantId" IN (SELECT id FROM "ProductVariant" WHERE "productId" = $1)', [id]);
      await client.query('DELETE FROM "SectionProduct" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "CollectionProduct" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "CampaignProduct" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "WishlistItem" WHERE "productId" = $1', [id]);
      await client.query('UPDATE "ProductVariant" SET "deletedAt" = NOW(), "updatedAt" = NOW() WHERE "productId" = $1', [id]);
      await client.query('UPDATE "Product" SET "deletedAt" = NOW(), "isActive" = false, "updatedAt" = NOW() WHERE id = $1', [id]);
    } else {
      // Branch B: No orders exist -> Hard delete completely
      await client.query('DELETE FROM "InventoryLog" WHERE "variantId" IN (SELECT id FROM "ProductVariant" WHERE "productId" = $1)', [id]);
      await client.query('DELETE FROM "CartItem" WHERE "variantId" IN (SELECT id FROM "ProductVariant" WHERE "productId" = $1)', [id]);
      await client.query('DELETE FROM "SectionProduct" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "CollectionProduct" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "CampaignProduct" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "WishlistItem" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "Review" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "SocialReview" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "StorefrontProductOrder" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "BundleItem" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "ProductTag" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "ProductSizeChart" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "ProductMetric" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "ProductColorMedia" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "ProductVariant" WHERE "productId" = $1', [id]);
      await client.query('DELETE FROM "Product" WHERE id = $1', [id]);
    }

    await client.query('COMMIT');
    return NextResponse.json({
      success: true,
      id,
      slug,
      name,
      mode: orderCount > 0 ? 'soft' : 'hard',
    });
  } catch (err: unknown) {
    await client.query('ROLLBACK').catch(() => {});
    const message = err instanceof Error ? err.message : 'Failed to delete product';
    return NextResponse.json({ message }, { status: 500 });
  } finally {
    client.release();
  }
}
