import type { Metadata } from 'next';
import { BestsellersCollection } from '@/components/bestsellers/bestsellers-collection';
import { resolveProductImage, resolveHoverImage } from '@/lib/placeholder-images';
import { buildMetadata } from '@/lib/seo/metadata';
import { fetchStorefrontSurfaceFromDb } from '@/lib/storefront-db';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

interface ApiProduct {
  id: string;
  name: string;
  slug: string;
  price: string;
  images: string[];
  isFeatured: boolean;
  variants: { id: string; size: string; color: string; price: string; stock: number }[];
}

interface ProductsResponse {
  products: ApiProduct[];
  total: number;
}

export const dynamic = 'force-dynamic';
export const revalidate = 60;

export const metadata: Metadata = buildMetadata({
  title: 'Bestsellers',
  description:
    "The pieces our community keeps coming back for. Ranked by reorders, restocks, and time on waitlist — Denimisia's most-loved styles.",
  pathname: '/collections/bestsellers',
});

async function getProducts(): Promise<ApiProduct[]> {
  try {
    // Query Supabase Postgres directly so bestsellers always match Admin Storefront Ordering
    const dbRes = await fetchStorefrontSurfaceFromDb('best-sellers', 1, 100);
    if (dbRes.products.length > 0) {
      return dbRes.products as unknown as ApiProduct[];
    }

    // Fallback to Render API without stale ISR cache
    const res = await fetch(`${API}/products/featured`, { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.data?.length > 0) {
        return json.data;
      }
    }

    // Fallback: get products with isTrending=true
    const trendingRes = await fetch(`${API}/products/trending?limit=20`, { next: { revalidate: 60 } });
    if (trendingRes.ok) {
      const json = await trendingRes.json();
      if (json.success && json.data?.length > 0) {
        return json.data;
      }
    }

    // Final fallback: get recent products
    const recentRes = await fetch(`${API}/products?limit=20`, { next: { revalidate: 60 } });
    if (recentRes.ok) {
      const json = await recentRes.json();
      if (json.success) {
        return json.data.products || [];
      }
    }

    return [];
  } catch {
    return [];
  }
}

export default async function BestsellersCollectionPage() {
  const productsData = await getProducts();

  const products = productsData.map((p) => {
    const colors = new Set(p.variants.map((v) => v.color));
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      price: Number(p.price),
      image: resolveProductImage(p.images[0], p.slug),
      hoverImage: resolveHoverImage(p.images[1], p.slug),
      colourCount: colors.size,
    };
  });

  return (
    <BestsellersCollection
      products={products}
      isPlaceholder={products.length === 0}
    />
  );
}
