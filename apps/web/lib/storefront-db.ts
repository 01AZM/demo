import { getWebDbPool } from '@/lib/db';
import type { Product, ProductListResponse } from '@/lib/api';

export async function fetchStorefrontSurfaceFromDb(
  surface: 'new-arrivals' | 'best-sellers' | 'trending' | 'one-of-one' | 'pre-order' | 'shop' | string,
  page = 1,
  limit = 48,
): Promise<ProductListResponse> {
  try {
    const pool = getWebDbPool();
    let query = '';
    let params: any[] = [surface];

    if (surface === 'shop') {
      query = `
        SELECT
          p.id, p.name, p.slug, p.description, p.price::text as price, p."compareAtPrice"::text as "compareAtPrice",
          p.images, p.tags, p."featuredColor", p."isFeatured", p."isTrending",
          p."isNewArrival", p."showStarBadge", p."isOneOfOne", p."isHot", p."createdAt",
          c.id as "categoryId", c.name as "categoryName", c.slug as "categorySlug",
          COALESCE(spo.position, 999999) as position,
          COALESCE(
            json_agg(
              json_build_object(
                'id', v.id,
                'sku', v.sku,
                'size', v.size,
                'color', v.color,
                'price', v.price::text,
                'stock', v.stock,
                'isPreorder', v."isPreorder"
              )
            ) FILTER (WHERE v.id IS NOT NULL), '[]'
          ) as variants
        FROM "Product" p
        LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'shop' AND spo."productId" = p.id
        LEFT JOIN "Category" c ON p."categoryId" = c.id
        LEFT JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE p."isActive" = true
          AND p."deletedAt" IS NULL
          AND COALESCE(p."isOneOfOne", false) = false
          AND NOT EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
          )
        GROUP BY p.id, c.id, c.name, c.slug, spo.position
        ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC
      `;
      params = [];
    } else if (surface === 'pre-order') {
      query = `
        SELECT
          p.id, p.name, p.slug, p.description, p.price::text as price, p."compareAtPrice"::text as "compareAtPrice",
          p.images, p.tags, p."featuredColor", p."isFeatured", p."isTrending",
          p."isNewArrival", p."showStarBadge", p."isOneOfOne", p."isHot", p."createdAt",
          c.id as "categoryId", c.name as "categoryName", c.slug as "categorySlug",
          COALESCE(spo.position, 999999) as position,
          COALESCE(
            json_agg(
              json_build_object(
                'id', v.id,
                'sku', v.sku,
                'size', v.size,
                'color', v.color,
                'price', v.price::text,
                'stock', v.stock,
                'isPreorder', v."isPreorder"
              )
            ) FILTER (WHERE v.id IS NOT NULL), '[]'
          ) as variants
        FROM "Product" p
        LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'pre-order' AND spo."productId" = p.id
        LEFT JOIN "Category" c ON p."categoryId" = c.id
        LEFT JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE p."isActive" = true
          AND p."deletedAt" IS NULL
          AND EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
          )
        GROUP BY p.id, c.id, c.name, c.slug, spo.position
        ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC
      `;
      params = [];
    } else if (surface === 'best-sellers') {
      query = `
        SELECT
          p.id, p.name, p.slug, p.description, p.price::text as price, p."compareAtPrice"::text as "compareAtPrice",
          p.images, p.tags, p."featuredColor", p."isFeatured", p."isTrending",
          p."isNewArrival", p."showStarBadge", p."isOneOfOne", p."isHot", p."createdAt",
          c.id as "categoryId", c.name as "categoryName", c.slug as "categorySlug",
          COALESCE(spo.position, 999999) as position,
          COALESCE(
            json_agg(
              json_build_object(
                'id', v.id,
                'sku', v.sku,
                'size', v.size,
                'color', v.color,
                'price', v.price::text,
                'stock', v.stock,
                'isPreorder', v."isPreorder"
              )
            ) FILTER (WHERE v.id IS NOT NULL), '[]'
          ) as variants
        FROM "Product" p
        LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'best-sellers' AND spo."productId" = p.id
        LEFT JOIN "Category" c ON p."categoryId" = c.id
        LEFT JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE p."isActive" = true
          AND p."deletedAt" IS NULL
          AND p."isFeatured" = true
          AND NOT EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
          )
        GROUP BY p.id, c.id, c.name, c.slug, spo.position
        ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC
      `;
      params = [];
    } else if (surface === 'one-of-one') {
      query = `
        SELECT
          p.id, p.name, p.slug, p.description, p.price::text as price, p."compareAtPrice"::text as "compareAtPrice",
          p.images, p.tags, p."featuredColor", p."isFeatured", p."isTrending",
          p."isNewArrival", p."showStarBadge", p."isOneOfOne", p."isHot", p."createdAt",
          c.id as "categoryId", c.name as "categoryName", c.slug as "categorySlug",
          COALESCE(spo.position, 999999) as position,
          COALESCE(
            json_agg(
              json_build_object(
                'id', v.id,
                'sku', v.sku,
                'size', v.size,
                'color', v.color,
                'price', v.price::text,
                'stock', v.stock,
                'isPreorder', v."isPreorder"
              )
            ) FILTER (WHERE v.id IS NOT NULL), '[]'
          ) as variants
        FROM "Product" p
        LEFT JOIN "StorefrontProductOrder" spo ON spo.surface = 'one-of-one' AND spo."productId" = p.id
        LEFT JOIN "Category" c ON p."categoryId" = c.id
        LEFT JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE p."isActive" = true
          AND p."deletedAt" IS NULL
          AND p."isOneOfOne" = true
        GROUP BY p.id, c.id, c.name, c.slug, spo.position
        ORDER BY spo.position ASC NULLS LAST, p."createdAt" DESC
      `;
      params = [];
    } else {
      let eligibilityCondition = '';
      if (surface === 'new-arrivals') {
        eligibilityCondition = 'AND p."isNewArrival" = true';
      } else if (surface === 'best-sellers') {
        eligibilityCondition = 'AND p."isFeatured" = true';
      } else if (surface === 'trending') {
        eligibilityCondition = 'AND p."isTrending" = true';
      } else if (surface === 'one-of-one') {
        eligibilityCondition = 'AND p."isOneOfOne" = true';
      }

      query = `
        SELECT
          p.id, p.name, p.slug, p.description, p.price::text as price, p."compareAtPrice"::text as "compareAtPrice",
          p.images, p.tags, p."featuredColor", p."isFeatured", p."isTrending",
          p."isNewArrival", p."showStarBadge", p."isOneOfOne", p."isHot", p."createdAt",
          c.id as "categoryId", c.name as "categoryName", c.slug as "categorySlug",
          spo.position,
          COALESCE(
            json_agg(
              json_build_object(
                'id', v.id,
                'sku', v.sku,
                'size', v.size,
                'color', v.color,
                'price', v.price::text,
                'stock', v.stock,
                'isPreorder', v."isPreorder"
              )
            ) FILTER (WHERE v.id IS NOT NULL), '[]'
          ) as variants
        FROM "StorefrontProductOrder" spo
        JOIN "Product" p ON spo."productId" = p.id
        LEFT JOIN "Category" c ON p."categoryId" = c.id
        LEFT JOIN "ProductVariant" v ON v."productId" = p.id
        WHERE spo.surface = $1
          AND p."isActive" = true
          AND p."deletedAt" IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM "ProductVariant" pv
            WHERE pv."productId" = p.id AND pv."isPreorder" = true AND pv."deletedAt" IS NULL
          )
          ${eligibilityCondition}
        GROUP BY p.id, c.id, c.name, c.slug, spo.position
        ORDER BY spo.position ASC
      `;
    }

    const res = await pool.query(query, params);
    const rows = res.rows;

    const products: Product[] = rows.map((row) => {
      const priceNum = parseFloat(row.price || '0');
      const compareNum = row.compareAtPrice ? parseFloat(row.compareAtPrice) : null;
      const images = Array.isArray(row.images) ? row.images : [];
      const tags = Array.isArray(row.tags) ? row.tags : [];
      const rawVariants = Array.isArray(row.variants) ? row.variants : [];
      const hasPreorder = rawVariants.some((v: any) => Boolean(v.isPreorder));
      const totalStock = rawVariants.reduce((acc: number, v: any) => acc + (v.stock || 0), 0);

      const variants = rawVariants.map((v: any) => ({
        id: v.id,
        productId: row.id,
        sku: v.sku || '',
        size: v.size,
        color: v.color,
        price: v.price ? String(parseFloat(v.price)) : String(priceNum),
        compareAtPrice: null,
        stock: v.stock || 0,
        barcode: null,
        images: [],
        isPreorder: Boolean(v.isPreorder),
      }));

      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description || '',
        price: String(priceNum),
        compareAtPrice: compareNum ? String(compareNum) : null,
        images,
        tags,
        featuredColor: row.featuredColor,
        isFeatured: Boolean(row.isFeatured),
        isTrending: Boolean(row.isTrending),
        isNewArrival: Boolean(row.isNewArrival),
        showStarBadge: Boolean(row.showStarBadge),
        isOneOfOne: Boolean(row.isOneOfOne),
        isHot: Boolean(row.isHot),
        hasPreorder,
        totalStock,
        category: {
          id: row.categoryId || '',
          name: row.categoryName || 'Catalog',
          slug: row.categorySlug || 'catalog',
        },
        variants,
        _count: { reviews: 0 },
        createdAt:
          typeof row.createdAt === 'string'
            ? row.createdAt
            : row.createdAt?.toISOString?.() || '',
      };
    });

    const offset = (page - 1) * limit;
    const paginated = products.slice(offset, offset + limit);

    return {
      products: paginated,
      total: products.length,
      page,
      limit,
      totalPages: Math.ceil(products.length / limit),
    };
  } catch (error) {
    console.error(`fetchStorefrontSurfaceFromDb error for ${surface}:`, error);
    return {
      products: [],
      total: 0,
      page,
      limit,
      totalPages: 0,
    };
  }
}
