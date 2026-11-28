import { cache, Suspense } from 'react';
import { notFound } from 'next/navigation';
import { ProductDetail } from './product-detail';
import { ReviewsSection } from '@/components/product/reviews-section';
import { YouMayAlsoLike } from '@/components/product/you-may-also-like';
import { JsonLd } from '@/components/seo/json-ld';
import { generateProductMetadata } from '@/lib/seo/product';
import { buildFallbackMetadata } from '@/lib/seo/defaults';
import { productJsonLd } from '@/lib/seo/jsonld/product';
import { breadcrumbJsonLd } from '@/lib/seo/jsonld/breadcrumb';
import { getWebDbPool } from '@/lib/db';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export interface ProductColorMedia {
  id: string;
  productId: string;
  color: string;
  colorHex: string | null;
  coverImage: string | null;
  images: string[];
  sortOrder: number;
  isHot?: boolean;
}

export interface ProductVariant {
  id: string;
  productId: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string | null;
  material: string | null;
  stock: number;
  price: string;
  images: string[];
  isPreorder?: boolean;
  preorderLimit?: number | null;
  preorderCount?: number;
  preorderDispatchWindow?: string | null;
  preorderDepositPct?: number | null;
}

export interface ActiveCampaign {
  campaignId: string;
  campaignSlug: string;
  campaignName: string;
  campaignType: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_SHIPPING';
  discountValue: number;
  finalPrice: number;
  savingsPercent: number;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  price: string;
  compareAtPrice: string | null;
  images: string[];
  tags: string[];
  featuredColor?: string | null;
  lowStockThreshold?: number | null;
  effectiveLowStockThreshold?: number;
  modelInfo?: string | null;
  isHotSeller?: boolean;
  isHot?: boolean;
  isOneOfOne?: boolean;
  hasPreorder?: boolean;
  hotMeterLevel?: 'TRENDING' | 'POPULAR' | number | null;
  category: { id: string; name: string; slug: string };
  colorMedia?: ProductColorMedia[];
  variants: ProductVariant[];
  // Populated server-side when the product is in an active campaign.
  // Null otherwise. The campaign's finalPrice takes priority over
  // compareAtPrice for the strikethrough display.
  activeCampaign?: ActiveCampaign | null;
}

// React cache dedupes per-request so generateMetadata and the page share a
// single API call instead of fetching the product twice.
const getProduct = cache(async (slug: string): Promise<Product | null> => {
  let product: Product | null = null;
  try {
    const res = await fetch(`${API}/products/${slug}`, { next: { revalidate: 60 } });
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.data) {
        product = json.data;
      }
    }
  } catch {}

  // Direct Supabase PostgreSQL synchronization for isHot, isOneOfOne, and colorMedia
  try {
    const pool = getWebDbPool();
    const prodRes = await pool.query(
      `SELECT p.id, p."isHot",
        (
          COALESCE(p."isOneOfOne", false)
          OR EXISTS (
            SELECT 1 FROM "StorefrontProductOrder" spo
            WHERE spo."productId" = p.id AND spo.surface = 'one-of-one'
          )
          OR EXISTS (
            SELECT 1 FROM "CollectionProduct" cp
            JOIN "Collection" c ON c.id = cp."collectionId"
            WHERE cp."productId" = p.id AND c.slug = 'one-of-one'
          )
        ) AS "isOneOfOne"
      FROM "Product" p
      WHERE LOWER(p.slug) = LOWER($1) OR p.id = $1 LIMIT 1`,
      [slug],
    );
    if (prodRes.rows.length > 0) {
      const row = prodRes.rows[0];
      if (product) {
        product.isHot = Boolean(row.isHot);
        product.isOneOfOne = Boolean(row.isOneOfOne);
      }
      const cmRes = await pool.query(
        'SELECT id, color, "isHot", "colorHex", "coverImage", images, position FROM "ProductColorMedia" WHERE "productId" = $1',
        [row.id],
      );
      if (cmRes.rows.length > 0 && product) {
        const cmHotMap = new Map(cmRes.rows.map((r: any) => [String(r.color).toLowerCase().trim(), Boolean(r.isHot)]));
        if (!product.colorMedia || product.colorMedia.length === 0) {
          product.colorMedia = cmRes.rows.map((r: any, idx: number) => ({
            id: r.id || '',
            productId: row.id,
            color: r.color,
            colorHex: r.colorHex ?? null,
            coverImage: r.coverImage ?? null,
            images: Array.isArray(r.images) ? r.images : [],
            sortOrder: typeof r.position === 'number' ? r.position : idx,
            isHot: Boolean(r.isHot),
          }));
        } else {
          product.colorMedia = product.colorMedia.map((cm) => ({
            ...cm,
            isHot: cmHotMap.has(cm.color.toLowerCase().trim())
              ? Boolean(cmHotMap.get(cm.color.toLowerCase().trim()))
              : Boolean((cm as any).isHot),
          }));
          for (const [idx, r] of cmRes.rows.entries()) {
            if (!product.colorMedia.some((m) => m.color.toLowerCase().trim() === String(r.color).toLowerCase().trim())) {
              product.colorMedia.push({
                id: r.id || '',
                productId: row.id,
                color: r.color,
                colorHex: r.colorHex ?? null,
                coverImage: r.coverImage ?? null,
                images: Array.isArray(r.images) ? r.images : [],
                sortOrder: typeof r.position === 'number' ? r.position : idx,
                isHot: Boolean(r.isHot),
              });
            }
          }
        }
      }
    }
  } catch (dbErr) {
    console.warn('[getProduct] Supabase sync warning:', dbErr);
  }

  return product;
});

interface RelatedList {
  products: Product[];
}

async function getRelatedList(query: string): Promise<Product[]> {
  try {
    const res = await fetch(`${API}/products?${query}`, { next: { revalidate: 60 } });
    if (!res.ok) return [];
    const json = await res.json();
    if (!json.success) return [];
    const data = json.data as RelatedList | Product[];
    return Array.isArray(data) ? data : (data.products ?? []);
  } catch {
    return [];
  }
}

function excludeSlug(list: Product[], slug: string, limit: number): Product[] {
  return list.filter((p) => p.slug !== slug).slice(0, limit);
}

export const revalidate = 60;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProduct(slug);
  // Never cache "Not Found" as the real title — fall back to generic metadata
  // so a transient API blip doesn't poison SERP.
  if (!product) return buildFallbackMetadata({ pathname: `/products/${slug}` });
  return generateProductMetadata(product);
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product) notFound();

  const [sameCategory, featured, newest] = await Promise.all([
    getRelatedList(`category=${encodeURIComponent(product.category.slug)}&limit=12`),
    getRelatedList('featured=true&limit=12'),
    getRelatedList('sort=newest&limit=12'),
  ]);

  return (
    <>
      <JsonLd id="ld-product" data={productJsonLd(product)} />
      <JsonLd
        id="ld-breadcrumb"
        data={breadcrumbJsonLd([
          { name: 'Shop', path: '/shop' },
          {
            name: product.category.name,
            path: `/shop?category=${product.category.slug}`,
          },
          { name: product.name, path: `/products/${product.slug}` },
        ])}
      />
      <Suspense fallback={null}>
        <ProductDetail product={product} />
      </Suspense>
      {!product.isOneOfOne && !(product.hasPreorder || product.variants?.some((v) => v.isPreorder)) && (
        <ReviewsSection productId={product.id} />
      )}
      <YouMayAlsoLike
        recommended={excludeSlug(sameCategory, slug, 12)}
        bestSellers={excludeSlug(featured, slug, 12)}
        newArrivals={excludeSlug(newest, slug, 12)}
      />
    </>
  );
}
