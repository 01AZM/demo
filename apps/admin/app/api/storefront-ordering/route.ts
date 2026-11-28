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

async function fetchSurfaceEntries(pool: any, surface: string) {
  if (surface === 'pre-order') {
    const res = await pool.query(
      `SELECT
         COALESCE(spo.id, gen_random_uuid()::text) as id,
         'pre-order' as surface,
         COALESCE(spo.position, 999999) as position,
         p.id as "productId",
         COALESCE(spo."createdAt", p."createdAt") as "createdAt",
         COALESCE(spo."updatedAt", p."updatedAt") as "updatedAt",
         p.id as "p_id", p.name as "p_name", p.slug as "p_slug", p."isActive" as "p_isActive",
         p."isFeatured" as "p_isFeatured", p."isTrending" as "p_isTrending",
         p."isNewArrival" as "p_isNewArrival", p."isOneOfOne" as "p_isOneOfOne",
         p."deletedAt" as "p_deletedAt", p.images as "p_images"
       FROM "Product" p
       LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'pre-order' AND spo."productId" = p.id
       WHERE p."isActive" = true
         AND p."deletedAt" IS NULL
         AND EXISTS (
           SELECT 1 FROM "ProductVariant" pv
           WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
         )
       ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC`,
    );

    return res.rows.map((r: any, idx: number) => ({
      id: r.id,
      productId: r.productId,
      position: idx + 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      currentlyEligible: true,
      product: {
        id: r.p_id,
        name: r.p_name,
        slug: r.p_slug,
        thumbnail: Array.isArray(r.p_images) && r.p_images.length > 0 ? r.p_images[0] : null,
        isActive: Boolean(r.p_isActive),
        isFeatured: Boolean(r.p_isFeatured),
        isTrending: Boolean(r.p_isTrending),
        isNewArrival: Boolean(r.p_isNewArrival),
        isOneOfOne: Boolean(r.p_isOneOfOne),
      },
    }));
  }

  if (surface === 'best-sellers') {
    const res = await pool.query(
      `SELECT
         COALESCE(spo.id, gen_random_uuid()::text) as id,
         'best-sellers' as surface,
         COALESCE(spo.position, 999999) as position,
         p.id as "productId",
         COALESCE(spo."createdAt", p."createdAt") as "createdAt",
         COALESCE(spo."updatedAt", p."updatedAt") as "updatedAt",
         p.id as "p_id", p.name as "p_name", p.slug as "p_slug", p."isActive" as "p_isActive",
         p."isFeatured" as "p_isFeatured", p."isTrending" as "p_isTrending",
         p."isNewArrival" as "p_isNewArrival", p."isOneOfOne" as "p_isOneOfOne",
         p."deletedAt" as "p_deletedAt", p.images as "p_images"
       FROM "Product" p
       LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'best-sellers' AND spo."productId" = p.id
       WHERE p."isActive" = true
         AND p."deletedAt" IS NULL
         AND p."isFeatured" = true
       ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC`,
    );

    return res.rows.map((r: any, idx: number) => ({
      id: r.id,
      productId: r.productId,
      position: idx + 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      currentlyEligible: true,
      product: {
        id: r.p_id,
        name: r.p_name,
        slug: r.p_slug,
        thumbnail: Array.isArray(r.p_images) && r.p_images.length > 0 ? r.p_images[0] : null,
        isActive: Boolean(r.p_isActive),
        isFeatured: Boolean(r.p_isFeatured),
        isTrending: Boolean(r.p_isTrending),
        isNewArrival: Boolean(r.p_isNewArrival),
        isOneOfOne: Boolean(r.p_isOneOfOne),
      },
    }));
  }

  if (surface === 'one-of-one') {
    const res = await pool.query(
      `SELECT
         COALESCE(spo.id, gen_random_uuid()::text) as id,
         'one-of-one' as surface,
         COALESCE(spo.position, 999999) as position,
         p.id as "productId",
         COALESCE(spo."createdAt", p."createdAt") as "createdAt",
         COALESCE(spo."updatedAt", p."updatedAt") as "updatedAt",
         p.id as "p_id", p.name as "p_name", p.slug as "p_slug", p."isActive" as "p_isActive",
         p."isFeatured" as "p_isFeatured", p."isTrending" as "p_isTrending",
         p."isNewArrival" as "p_isNewArrival", p."isOneOfOne" as "p_isOneOfOne",
         p."deletedAt" as "p_deletedAt", p.images as "p_images"
       FROM "Product" p
       LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'one-of-one' AND spo."productId" = p.id
       WHERE p."isActive" = true
         AND p."deletedAt" IS NULL
         AND p."isOneOfOne" = true
       ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC`,
    );

    return res.rows.map((r: any, idx: number) => ({
      id: r.id,
      productId: r.productId,
      position: idx + 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      currentlyEligible: true,
      product: {
        id: r.p_id,
        name: r.p_name,
        slug: r.p_slug,
        thumbnail: Array.isArray(r.p_images) && r.p_images.length > 0 ? r.p_images[0] : null,
        isActive: Boolean(r.p_isActive),
        isFeatured: Boolean(r.p_isFeatured),
        isTrending: Boolean(r.p_isTrending),
        isNewArrival: Boolean(r.p_isNewArrival),
        isOneOfOne: Boolean(r.p_isOneOfOne),
      },
    }));
  }

  if (surface === 'shop') {
    const res = await pool.query(
      `SELECT
         COALESCE(spo.id, gen_random_uuid()::text) as id,
         'shop' as surface,
         COALESCE(spo.position, 999999) as position,
         p.id as "productId",
         COALESCE(spo."createdAt", p."createdAt") as "createdAt",
         COALESCE(spo."updatedAt", p."updatedAt") as "updatedAt",
         p.id as "p_id", p.name as "p_name", p.slug as "p_slug", p."isActive" as "p_isActive",
         p."isFeatured" as "p_isFeatured", p."isTrending" as "p_isTrending",
         p."isNewArrival" as "p_isNewArrival", p."isOneOfOne" as "p_isOneOfOne",
         p."deletedAt" as "p_deletedAt", p.images as "p_images"
       FROM "Product" p
       LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'shop' AND spo."productId" = p.id
       WHERE p."isActive" = true
         AND p."deletedAt" IS NULL
         AND p."isOneOfOne" = false
         AND NOT EXISTS (
           SELECT 1 FROM "ProductVariant" pv
           WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
         )
       ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC`,
    );

    return res.rows.map((r: any, idx: number) => ({
      id: r.id,
      productId: r.productId,
      position: idx + 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      currentlyEligible: true,
      product: {
        id: r.p_id,
        name: r.p_name,
        slug: r.p_slug,
        thumbnail: Array.isArray(r.p_images) && r.p_images.length > 0 ? r.p_images[0] : null,
        isActive: Boolean(r.p_isActive),
        isFeatured: Boolean(r.p_isFeatured),
        isTrending: Boolean(r.p_isTrending),
        isNewArrival: Boolean(r.p_isNewArrival),
        isOneOfOne: Boolean(r.p_isOneOfOne),
      },
    }));
  }

  const res = await pool.query(
    `SELECT spo.id, spo.surface, spo.position, spo."productId", spo."createdAt", spo."updatedAt",
            p.id as "p_id", p.name as "p_name", p.slug as "p_slug", p."isActive" as "p_isActive",
            p."isFeatured" as "p_isFeatured", p."isTrending" as "p_isTrending",
            p."isNewArrival" as "p_isNewArrival", p."isOneOfOne" as "p_isOneOfOne",
            p."deletedAt" as "p_deletedAt", p.images as "p_images"
     FROM "StorefrontProductOrder" spo
     JOIN "Product" p ON spo."productId" = p.id
     WHERE spo.surface = $1
     ORDER BY spo.position ASC`,
    [surface],
  );

  const entries = res.rows.map((r: any) => {
    let isEligible = Boolean(r.p_isActive && r.p_deletedAt === null);
    if (surface === 'new-arrivals') {
      isEligible = isEligible && Boolean(r.p_isNewArrival);
    } else if (surface === 'best-sellers') {
      isEligible = isEligible && Boolean(r.p_isFeatured);
    } else if (surface === 'trending') {
      isEligible = isEligible && Boolean(r.p_isTrending);
    } else if (surface === 'one-of-one') {
      isEligible = isEligible && Boolean(r.p_isOneOfOne);
    } else if (surface === 'pre-order') {
      isEligible = isEligible && true;
    }
    return {
      id: r.id,
      productId: r.productId,
      position: r.position,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      currentlyEligible: isEligible,
      product: {
        id: r.p_id,
        name: r.p_name,
        slug: r.p_slug,
        thumbnail: Array.isArray(r.p_images) && r.p_images.length > 0 ? r.p_images[0] : null,
        isActive: Boolean(r.p_isActive),
        isFeatured: Boolean(r.p_isFeatured),
        isTrending: Boolean(r.p_isTrending),
        isNewArrival: Boolean(r.p_isNewArrival),
        isOneOfOne: Boolean(r.p_isOneOfOne),
      },
    };
  });

  entries.sort((a: any, b: any) => {
    if (a.currentlyEligible !== b.currentlyEligible) {
      return a.currentlyEligible ? -1 : 1;
    }
    return a.position - b.position;
  });

  return entries;
}

export async function GET(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const surface = searchParams.get('surface') || 'new-arrivals';

  const pool = getAdminPool();
  try {
    const entries = await fetchSurfaceEntries(pool, surface);
    return NextResponse.json(entries);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database error';
    return NextResponse.json({ message }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  const client = await pool.connect();

  try {
    const body = await req.json();
    const surface = String(body.surface || '');
    const orderedProductIds: string[] = Array.isArray(body.orderedProductIds) ? body.orderedProductIds : [];

    if (!surface || orderedProductIds.length === 0) {
      return NextResponse.json({ message: 'Invalid payload' }, { status: 400 });
    }

    await client.query('BEGIN');

    // Phase 1: safe offset to avoid unique constraint collision
    await client.query(
      `UPDATE "StorefrontProductOrder"
       SET position = position + 1000000
       WHERE surface = $1`,
      [surface],
    );

    // Phase 2: assign consecutive positions 1..N (upserting if not yet in table)
    for (let i = 0; i < orderedProductIds.length; i++) {
      const pid = orderedProductIds[i];
      const pos = i + 1;
      const upd = await client.query(
        `UPDATE "StorefrontProductOrder"
         SET position = $1, "updatedAt" = NOW()
         WHERE surface = $2 AND "productId" = $3`,
        [pos, surface, pid],
      );
      if (upd.rowCount === 0) {
        await client.query(
          `INSERT INTO "StorefrontProductOrder" (id, surface, "productId", position, "createdAt", "updatedAt")
           VALUES (gen_random_uuid()::text, $1, $2, $3, NOW(), NOW())`,
          [surface, pid, pos],
        );
      }
    }

    await client.query('COMMIT');

    const entries = await fetchSurfaceEntries(pool, surface);
    return NextResponse.json(entries);
  } catch (err: unknown) {
    await client.query('ROLLBACK');
    const message = err instanceof Error ? err.message : 'Database error';
    return NextResponse.json({ message }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function POST(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  const client = await pool.connect();

  try {
    const body = await req.json();
    const surface = String(body.surface || '');
    const productId = String(body.productId || '');

    if (!surface || !productId) {
      return NextResponse.json({ message: 'surface and productId required' }, { status: 400 });
    }

    await client.query('BEGIN');

    // Auto flag product
    if (surface === 'best-sellers') {
      await client.query(`UPDATE "Product" SET "isFeatured" = true, "isActive" = true WHERE id = $1`, [productId]);
    } else if (surface === 'new-arrivals') {
      await client.query(`UPDATE "Product" SET "isNewArrival" = true, "isActive" = true WHERE id = $1`, [productId]);
    } else if (surface === 'trending') {
      await client.query(`UPDATE "Product" SET "isTrending" = true, "isActive" = true WHERE id = $1`, [productId]);
    } else if (surface === 'one-of-one') {
      await client.query(`UPDATE "Product" SET "isOneOfOne" = true, "isActive" = true WHERE id = $1`, [productId]);
    } else if (surface === 'pre-order') {
      await client.query(`UPDATE "Product" SET "isActive" = true WHERE id = $1`, [productId]);
    }

    // Check existing
    const existing = await client.query(
      `SELECT id, position FROM "StorefrontProductOrder" WHERE surface = $1 AND "productId" = $2 LIMIT 1`,
      [surface, productId],
    );

    if (existing.rows.length > 0) {
      const pos = existing.rows[0].position;
      if (pos > 1) {
        await client.query(
          `UPDATE "StorefrontProductOrder" SET position = position + 1000000 WHERE surface = $1 AND position < $2`,
          [surface, pos],
        );
        await client.query(
          `UPDATE "StorefrontProductOrder" SET position = position - 999999 WHERE surface = $1 AND position >= 1000000`,
          [surface],
        );
        await client.query(
          `UPDATE "StorefrontProductOrder" SET position = 1, "updatedAt" = NOW() WHERE id = $1`,
          [existing.rows[0].id],
        );
      }
    } else {
      await client.query(
        `UPDATE "StorefrontProductOrder" SET position = position + 1000000 WHERE surface = $1`,
        [surface],
      );
      await client.query(
        `UPDATE "StorefrontProductOrder" SET position = position - 999999 WHERE surface = $1 AND position >= 1000000`,
        [surface],
      );
      const rowId = 'spo_' + Math.random().toString(36).substring(2, 14);
      await client.query(
        `INSERT INTO "StorefrontProductOrder" (id, surface, "productId", position, "createdAt", "updatedAt")
         VALUES ($1, $2, $3, 1, NOW(), NOW())`,
        [rowId, surface, productId],
      );
    }

    await client.query('COMMIT');
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    await client.query('ROLLBACK');
    const message = err instanceof Error ? err.message : 'Database error';
    return NextResponse.json({ message }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const surface = searchParams.get('surface');
  const productId = searchParams.get('productId');

  if (!surface || !productId) {
    return NextResponse.json({ message: 'surface and productId required' }, { status: 400 });
  }

  const pool = getAdminPool();
  try {
    await pool.query(
      `DELETE FROM "StorefrontProductOrder" WHERE surface = $1 AND "productId" = $2`,
      [surface, productId],
    );
    return NextResponse.json({ success: true, removed: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database error';
    return NextResponse.json({ message }, { status: 500 });
  }
}
