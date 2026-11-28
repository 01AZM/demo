import { getWebDbPool } from '@/lib/db';
import type { Product, ProductListResponse } from '@/lib/api';

export interface DbOneOfOneRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: string;
  compareAtPrice: string | null;
  images: string[] | null;
  tags: string[] | null;
  featuredColor: string | null;
  isFeatured: boolean;
  isTrending: boolean;
  isNewArrival: boolean;
  showStarBadge: boolean;
  isOneOfOne: boolean;
  createdAt: Date | string;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  variants: Array<{
    id: string;
    sku?: string;
    size: string;
    color: string;
    price: string | null;
    stock: number;
    isPreorder?: boolean;
  }>;
}

export async function fetchOneOfOneFromDb(
  page = 1,
  limit = 24,
): Promise<ProductListResponse> {
  try {
    const pool = getWebDbPool();
    const query = `
      SELECT
        p.id, p.name, p.slug, p.description, p.price::text as price, p."compareAtPrice"::text as "compareAtPrice",
        p.images, p.tags, p."featuredColor", p."isFeatured", p."isTrending",
        p."isNewArrival", p."showStarBadge", p."isOneOfOne", p."createdAt",
        c.id as "categoryId", c.name as "categoryName", c.slug as "categorySlug",
        COALESCE(
          json_agg(
            json_build_object(
              'id', v.id,
              'sku', v.sku,
              'size', v.size,
              'color', v.color,
              'price', v.price::text,
              'stock', v.stock
            )
          ) FILTER (WHERE v.id IS NOT NULL), '[]'
        ) as variants
      FROM "Product" p
      LEFT JOIN "Category" c ON p."categoryId" = c.id
      LEFT JOIN "ProductVariant" v ON v."productId" = p.id
      WHERE p."isActive" = true
        AND p."deletedAt" IS NULL
        AND p."isOneOfOne" = true
      GROUP BY p.id, c.id, c.name, c.slug
      ORDER BY p."createdAt" DESC
    `;

    const res = await pool.query(query);
    const rows: DbOneOfOneRow[] = res.rows;

    const products: Product[] = rows.map((row) => {
      const priceNum = parseFloat(row.price || '0');
      const compareNum = row.compareAtPrice ? parseFloat(row.compareAtPrice) : null;
      const images = Array.isArray(row.images) ? row.images : [];
      const tags = Array.isArray(row.tags) ? row.tags : [];
      const variants = Array.isArray(row.variants)
        ? row.variants.map((v) => ({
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
          }))
        : [];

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
        isOneOfOne: true,
        category: {
          name: row.categoryName || 'Archive',
          slug: row.categorySlug || 'archive',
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
      totalPages: Math.ceil(products.length / limit) || 1,
    };
  } catch (err) {
    console.error('Error fetching One of One pieces from DB:', err);
    return {
      products: [],
      total: 0,
      page: 1,
      limit,
      totalPages: 0,
    };
  }
}
