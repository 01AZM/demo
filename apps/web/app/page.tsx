import { Fragment } from 'react';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/seo/metadata';
import { brand } from '@/config/brand';
import { SectionRenderer, type SectionData } from '@/components/home/section-renderer';
import { SplashPrerender } from '@/components/splash/splash-prerender';
import { PromoBanner } from '@/components/promo/promo-banner';
import { resolveProductImage, resolveHoverImage } from '@/lib/placeholder-images';
import { fetchCuratedSection, type CuratedItem } from '@/lib/curation';
import { getFeaturedHomeCollections } from '@/lib/collections';
import { DropsCarousel } from '@/components/home/drops-carousel';
import { NewsletterSection } from '@/components/home/newsletter-section';
import {
  fetchHomepageSections,
  type HomepageSection,
  type HomepageSectionType,
} from '@/lib/homepage-sections';
import { fetchOneOfOneFromDb } from '@/lib/one-of-one';
import { fetchStorefrontSurfaceFromDb } from '@/lib/storefront-db';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

interface ApiProduct {
  id: string;
  name: string;
  slug: string;
  price: string;
  compareAtPrice: string | null;
  images: string[];
  isFeatured: boolean;
  isTrending?: boolean;
  isNewArrival?: boolean;
  isOneOfOne?: boolean;
  showStarBadge?: boolean;
  isHotSeller?: boolean;
  hasPreorder?: boolean;
  hotMeterLevel?: 'TRENDING' | 'POPULAR' | number | null;
  category: { id: string; name: string; slug: string } | null;
  variants: { id: string; size: string; color: string; price: string; stock: number; isPreorder?: boolean }[];
  createdAt?: string;
}

interface CollectionResponse {
  id: string;
  name: string;
  slug: string;
  products: { product: ApiProduct }[];
}

async function fetchCollection(slug: string): Promise<ApiProduct[]> {
  try {
    // Use /resolved so AUTO collections (bestsellers, new-arrivals) auto-populate
    // from rules. EDIT/DROP/PROMO still return their manual product list.
    const res = await fetch(`${API}/collections/${slug}/resolved`, {
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = await res.json();
    const collection: CollectionResponse | null = json?.success
      ? json.data
      : (json as CollectionResponse | null);
    if (!collection) return [];
    return collection.products.map((cp) => cp.product);
  } catch {
    return [];
  }
}

async function fetchProducts(limit = 17): Promise<ApiProduct[]> {
  try {
    const res = await fetch(`${API}/products?limit=${limit}&sort=newest`, { cache: 'no-store' });
    if (!res.ok) return [];
    const json = await res.json();
    return json.success ? json.data.products : [];
  } catch {
    return [];
  }
}

async function fetchPreorderProducts(limit = 12): Promise<ApiProduct[]> {
  try {
    const res = await fetch(`${API}/products?availability=preorder&limit=${limit}`, { cache: 'no-store' });
    if (!res.ok) return [];
    const json = await res.json();
    return json.success ? json.data.products : [];
  } catch {
    return [];
  }
}

async function fetchOldestProducts(limit = 16): Promise<ApiProduct[]> {
  try {
    const res = await fetch(`${API}/products?sort=oldest&limit=${limit}`, {
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = await res.json();
    return json.success && Array.isArray(json.data?.products) ? json.data.products : [];
  } catch {
    return [];
  }
}

async function fetchFlaggedList(
  path: 'trending' | 'new-arrivals' | 'featured' | 'one-of-one',
): Promise<ApiProduct[]> {
  try {
    const res = await fetch(`${API}/products/${path}`, {
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = await res.json();
    if (!json.success) return [];
    return Array.isArray(json.data) ? json.data : [];
  } catch {
    return [];
  }
}

/**
 * Merge admin-flagged + CMS-curated + collection-fallback into a single
 * deduped list capped at `cap`. Flagged comes first so a freshly-toggled
 * product appears at the front of the row; existing curation fills the
 * remaining slots; fallback only kicks in if the first two are empty.
 */
function mergeSources<
  T extends { id: string },
  U extends { id: string } = T,
  V extends { id: string } = T,
>(
  flagged: readonly T[],
  curated: readonly U[],
  fallback: readonly V[],
  cap: number,
): (T | U | V)[] {
  const seen = new Set<string>();
  const out: (T | U | V)[] = [];
  for (const item of [...flagged, ...curated, ...fallback]) {
    if (out.length >= cap) break;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function mapProduct(p: ApiProduct) {
  const colors = new Set(p.variants.map((v) => v.color));
  const hasPreorder = Boolean(p.hasPreorder || p.variants.some((v) => v.isPreorder));
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: Number(p.price),
    image: resolveProductImage(p.images[0], p.slug),
    hoverImage: resolveHoverImage(p.images[1], p.slug),
    colourCount: colors.size,
    showStarBadge: p.showStarBadge ?? false,
    isHotSeller: p.isHotSeller ?? false,
    isHot: Boolean((p as any).isHot),
    hotMeterLevel: p.hotMeterLevel ?? null,
    hasPreorder,
    createdAt: p.createdAt,
    updatedAt: (p as any).updatedAt ?? p.createdAt,
  };
}

function curatedToCard(item: CuratedItem) {
  const p = item.product;
  const colors = new Set(p.variants.map((v) => v.color));
  const image = item.customImageUrl ?? resolveProductImage(p.images[0], p.slug);
  const hasPreorder = Boolean(
    (p as any).hasPreorder || p.variants.some((v) => (v as any).isPreorder),
  );
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: Number(p.activeCampaign?.finalPrice ?? p.minPrice ?? p.price),
    image,
    hoverImage: resolveHoverImage(p.images[1], p.slug),
    colourCount: colors.size,
    showStarBadge: p.showStarBadge ?? false,
    isHotSeller: Boolean(p.isHotSeller),
    isHot: Boolean((p as any).isHot),
    hotMeterLevel: p.hotMeterLevel ?? null,
    hasPreorder,
    isFallback: Boolean(item.isFallback),
    createdAt: (p as any).createdAt as string | undefined,
  };
}

export const revalidate = 30;

export const metadata: Metadata = {
  ...buildMetadata({
    title: `${brand.displayName} — ${brand.tagline}`,
    description: brand.description,
    pathname: '/',
  }),
  title: { absolute: `${brand.displayName} — ${brand.tagline}` },
};

/**
 * Hard-coded fallback for when the CMS section composer hasn't been
 * configured yet (API down, table empty, etc.). Matches the historical
 * homepage order so a fresh deploy looks the same as before the composer
 * was introduced.
 */
const FALLBACK_SECTIONS: HomepageSection[] = (
  [
    'HERO',
    'CATEGORY_CARDS',
    'NEW_ARRIVALS',
    'PRE_ORDER',
    'EDITORIAL_BANNER',
    'TRENDING',
    'BESTSELLERS',
    'BRAND_STORY',
  ] as HomepageSectionType[]
).map((type, i) => ({
  id: `fallback-${type}`,
  type,
  position: i,
  isActive: true,
  config:
    type === 'NEW_ARRIVALS'
      ? { title: 'New Arrival', limit: 8 }
      : type === 'BESTSELLERS'
        ? { title: 'One of One' }
        : {},
}));

type ProductCard = SectionData['newArrivals'][number];

export default async function HomePage() {
  const [
    sectionsFromApi,
    newArrivalsRaw,
    bestsellersRaw,
    allProducts,
    flaggedNewArrivals,
    flaggedTrending,
    flaggedFeatured,
    curatedNewArrivals,
    curatedBestsellers,
    curatedTrending,
    featuredDrops,
    preorderRaw,
    preorderCollection,
    oneOfOneRaw,
    oldestProductsRaw,
    newArrivalsDbRes,
    bestsellersDbRes,
    oneOfOneDbRes,
    trendingDbRes,
    preorderDbRes,
  ] = await Promise.all([
    fetchHomepageSections(),
    fetchCollection('new-arrivals'),
    fetchCollection('bestsellers'),
    fetchProducts(48),
    fetchFlaggedList('new-arrivals'),
    fetchFlaggedList('trending'),
    fetchFlaggedList('featured'),
    fetchCuratedSection('home', 'new_arrivals_section'),
    fetchCuratedSection('home', 'bestsellers_section'),
    fetchCuratedSection('home', 'trending_section'),
    getFeaturedHomeCollections(),
    fetchPreorderProducts(12),
    fetchCollection('pre-order'),
    fetchFlaggedList('one-of-one'),
    fetchOldestProducts(16),
    fetchStorefrontSurfaceFromDb('new-arrivals', 1, 24).catch(() => ({ products: [] })),
    fetchStorefrontSurfaceFromDb('best-sellers', 1, 100).catch(() => ({ products: [] })),
    fetchStorefrontSurfaceFromDb('one-of-one', 1, 16).catch(() => ({ products: [] })),
    fetchStorefrontSurfaceFromDb('trending', 1, 12).catch(() => ({ products: [] })),
    fetchStorefrontSurfaceFromDb('pre-order', 1, 12).catch(() => ({ products: [] })),
  ]);

  const isNotPreorderCard = (p: any): boolean =>
    !p?.isPreorder && !p?.hasPreorder && !p?.variants?.some?.((v: any) => Boolean(v?.isPreorder));

  // Section "New Arrivals": strictly follows manual storefront ordering sequence (excluding Pre-Order products)
  const newArrivalsFromDb = (newArrivalsDbRes.products ?? []).filter(isNotPreorderCard);
  const nonPreorderFlaggedNew = flaggedNewArrivals.filter(isNotPreorderCard);
  const nonPreorderRawNew = newArrivalsRaw.filter(isNotPreorderCard);

  const newArrivals: ProductCard[] =
    newArrivalsFromDb.length > 0
      ? (newArrivalsFromDb.map(mapProduct as any) as ProductCard[])
      : nonPreorderFlaggedNew.length > 0
        ? nonPreorderFlaggedNew.map(mapProduct)
        : (mergeSources(
            nonPreorderFlaggedNew.map(mapProduct),
            curatedNewArrivals.items.map(curatedToCard).filter(isNotPreorderCard),
            nonPreorderRawNew.map(mapProduct),
            16,
          ) as ProductCard[]);

  // Section "Shop Now": all products show as new product first; exclude One of One and Pre-Order
  const shopNow: ProductCard[] = [...allProducts]
    .filter((p) => !p.isOneOfOne && isNotPreorderCard(p))
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    .map(mapProduct);

  // Section "Best Sellers": strictly shows products selected as Best Seller (excluding Pre-Order products)
  const bestsellersFromDb = (bestsellersDbRes.products ?? []).filter(isNotPreorderCard);
  const nonPreorderFlaggedFeatured = flaggedFeatured.filter(isNotPreorderCard);

  const bestsellersCombined = mergeSources(
    bestsellersFromDb.map(mapProduct as any) as ProductCard[],
    nonPreorderFlaggedFeatured.map(mapProduct),
    [],
    100,
  ) as ProductCard[];

  const bestsellers: ProductCard[] =
    bestsellersCombined.length > 0
      ? bestsellersCombined
      : (mergeSources(
          curatedBestsellers.items.map(curatedToCard).filter(isNotPreorderCard),
          bestsellersRaw.filter(isNotPreorderCard).map(mapProduct),
          allProducts.filter(isNotPreorderCard).map(mapProduct),
          10,
        ) as ProductCard[]);

  const oneOfOneFromDb = (oneOfOneDbRes.products ?? []).filter(isNotPreorderCard);

  const oneOfOne: ProductCard[] =
    oneOfOneFromDb.length > 0
      ? (oneOfOneFromDb.map(mapProduct as any) as ProductCard[])
      : oneOfOneRaw.length > 0
        ? oneOfOneRaw.filter(isNotPreorderCard).map(mapProduct)
        : [];

  // Section "Trending": strictly follows manual storefront ordering sequence (excluding Pre-Order products)
  const trendingFromDb = (trendingDbRes.products ?? []).filter(isNotPreorderCard);

  const trending: ProductCard[] = mergeSources(
    [
      ...(trendingFromDb.map(mapProduct as any) as ProductCard[]),
      ...flaggedTrending.filter(isNotPreorderCard).map(mapProduct),
    ],
    curatedTrending.items.map(curatedToCard).filter(isNotPreorderCard),
    allProducts.filter(isNotPreorderCard).map(mapProduct),
    10,
  ) as ProductCard[];

  const preorderFromDb = preorderDbRes.products ?? [];

  // Combine all sources for preorder items:
  // 1. Manual storefront ordering sequence from DB
  // 2. Dedicated endpoint (?availability=preorder)
  // 3. Pre-order collection (slug: 'pre-order')
  // 4. Any products in allProducts having hasPreorder or variants with isPreorder
  const preorderFromAll = allProducts.filter(
    (p) => p.hasPreorder || p.variants?.some((v) => v.isPreorder),
  );
  const preorder = mergeSources(
    preorderFromDb.map(mapProduct as any) as ProductCard[],
    preorderRaw.map(mapProduct),
    [...preorderCollection.map(mapProduct), ...preorderFromAll.map(mapProduct)],
    12,
  );

  // Active sections from API are already filtered by isActive=true.
  // When API is down/empty, fallback sections are used.
  // Any section explicitly marked inactive is filtered out so admin hide/show stays 100% in sync.
  let sections = (sectionsFromApi.length > 0 ? [...sectionsFromApi] : [...FALLBACK_SECTIONS]).filter(
    (s) => s.isActive !== false,
  );

  // If running on fallback sections and no preorder is present, inject if preorder items exist
  if (sectionsFromApi.length === 0 && !sections.some((s) => s.type === 'PRE_ORDER' || (s.type === 'EDITORIAL_BANNER' && (s.config as any)?.isPreorder))) {
    const newArrivalsIdx = sections.findIndex((s) => s.type === 'NEW_ARRIVALS');
    const insertIdx = newArrivalsIdx >= 0 ? newArrivalsIdx + 1 : 2;
    sections.splice(insertIdx, 0, {
      id: 'auto-preorder',
      type: 'PRE_ORDER',
      position: insertIdx,
      isActive: true,
      config: { title: 'Pre-Order', subtitle: 'Curated Selection', limit: 8 },
    });
  }

  // Ensure One of One section is always rendered if One of One products exist
  const hasOneOfOneSection = sections.some(
    (s) =>
      (s.type === 'BESTSELLERS' &&
        (String(s.config?.title || '').toLowerCase().includes('one of one') ||
          s.id === 'cmwgct7rk02lxw7wmvqsouko1')) ||
      (s.type as string) === 'ONE_OF_ONE',
  );

  if (!hasOneOfOneSection && oneOfOne.length > 0) {
    const preorderIdx = sections.findIndex(
      (s) => s.type === 'PRE_ORDER' || (s.type === 'EDITORIAL_BANNER' && (s.config as any)?.isPreorder),
    );
    const insertIdx = preorderIdx >= 0 ? preorderIdx + 1 : sections.length;
    sections.splice(insertIdx, 0, {
      id: 'cmwgct7rk02lxw7wmvqsouko1',
      type: 'BESTSELLERS',
      position: insertIdx,
      isActive: true,
      config: { title: 'One of One' },
    });
  }

  const sectionData: SectionData = { newArrivals, trending, bestsellers, oneOfOne, preorder, shopNow };

  // Split sections in half so the MIDDLE promo placement sits at a natural
  // break point in the homepage flow without depending on which specific
  // section types the admin has configured.
  const half = Math.floor(sections.length / 2);
  const firstHalf  = sections.slice(0, half);
  const secondHalf = sections.slice(half);

  // Identify the first BRAND_STORY section ("Made in Bangladesh / Our Story")
  // so the Email Newsletter section sits immediately before it.
  const firstBrandStoryId = sections.find((s) => s.type === 'BRAND_STORY')?.id;

  // DropsCarousel renders directly under the New Arrivals section so the
  // brand hero + category cards above it stay visible first. Wherever
  // NEW_ARRIVALS lands in the section order (first or second half), the
  // carousel follows it. No-op if no collection has isFeaturedHome=true.
  const renderSection = (section: HomepageSection) => (
    <Fragment key={section.id}>
      {section.id === firstBrandStoryId && <NewsletterSection />}
      <SectionRenderer section={section} data={sectionData} />
      {section.type === 'NEW_ARRIVALS' && featuredDrops.length > 0 && (
        <DropsCarousel collections={featuredDrops} />
      )}
    </Fragment>
  );

  return (
    <>
      <h1 className="sr-only">{brand.displayName} — {brand.tagline}</h1>
      <SplashPrerender />
      {firstHalf.map(renderSection)}
      <PromoBanner position="middle" />
      {secondHalf.map(renderSection)}
      {!firstBrandStoryId && <NewsletterSection />}
      <PromoBanner position="bottom" />
    </>
  );
}
