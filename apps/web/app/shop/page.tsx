import { Suspense } from 'react';
import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getProducts, getProductFacets } from '@/lib/api';
import { fetchStorefrontSurfaceFromDb } from '@/lib/storefront-db';
import { ShopContent } from '@/components/shop/shop-content';

import { buildMetadata } from '@/lib/seo/metadata';

export const dynamic = 'force-dynamic';
export const revalidate = 60;

export const metadata: Metadata = buildMetadata({
  title: 'Shop All',
  description: 'Browse the full Denimisia catalogue — every piece, new and classic.',
  pathname: '/shop',
  canonicalAllowed: ['page'],
});

interface Props {
  searchParams: Promise<Record<string, string | undefined>>;
}

const PAGE_SIZE = 200;

export default async function ShopAllPage({ searchParams }: Props) {
  const params = await searchParams;

  if (
    params.availability &&
    params.availability.toLowerCase() === 'preorder' &&
    !params.category &&
    !params.minPrice &&
    !params.maxPrice &&
    !params.size &&
    !params.color &&
    !params.fit
  ) {
    const q = new URLSearchParams();
    if (params.sort && params.sort !== 'newest') q.set('sort', params.sort);
    if (params.page && params.page !== '1') q.set('page', params.page);
    const qs = q.toString();
    redirect(qs ? `/pre-order?${qs}` : '/pre-order');
  }

  const page = Math.max(1, Number(params.page) || 1);

  const hasCustomFilters = Boolean(
    params.category ||
    params.minPrice ||
    params.maxPrice ||
    params.size ||
    params.color ||
    params.fit ||
    params.availability ||
    (params.sort && params.sort !== 'newest')
  );

  const isPreorderFilter = Boolean(
    params.availability && params.availability.toLowerCase().includes('preorder'),
  );

  let data;
  let facets;

  if (!hasCustomFilters) {
    const [dbData, facetsData] = await Promise.all([
      fetchStorefrontSurfaceFromDb('shop', page, PAGE_SIZE).catch(() => null),
      getProductFacets().catch(() => ({
        categories: [],
        sizes: [],
        colors: [],
        price: { min: 0, max: 25000 },
      })),
    ]);
    facets = facetsData;
    if (dbData && dbData.products.length > 0) {
      data = dbData;
    } else {
      data = await getProducts({
        page,
        limit: PAGE_SIZE,
        excludePreorder: true,
      }).catch(() => ({
        products: [],
        total: 0,
        page: 1,
        limit: PAGE_SIZE,
        totalPages: 0,
      }));
    }
  } else {
    const [apiData, facetsData] = await Promise.all([
      getProducts({
        sort: params.sort ?? 'newest',
        page,
        limit: PAGE_SIZE,
        category: params.category,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        size: params.size,
        color: params.color,
        fit: params.fit,
        availability: params.availability,
        excludePreorder: !isPreorderFilter,
      }).catch((err) => {
        console.error('getProducts error in /shop:', err);
        return {
          products: [],
          total: 0,
          page: 1,
          limit: PAGE_SIZE,
          totalPages: 0,
        };
      }),
      getProductFacets().catch(() => ({
        categories: [],
        sizes: [],
        colors: [],
        price: { min: 0, max: 25000 },
      })),
    ]);
    data = apiData;
    facets = facetsData;
  }

  const filteredProducts = (data.products || []).filter(
    (p: any) => {
      if (p.isOneOfOne) return false;
      if (isPreorderFilter) {
        return (
          p.hasPreorder ||
          p.isPreorder ||
          p.variants?.some((v: any) => Boolean(v.isPreorder))
        );
      }
      return (
        !p.hasPreorder &&
        !p.isPreorder &&
        !p.variants?.some((v: any) => Boolean(v.isPreorder))
      );
    },
  );
  const totalCount = filteredProducts.length;

  return (
    <>
      <div className="w-full px-4 pt-28 pb-20 sm:px-6 lg:px-8 2xl:px-12">
        <header className="mb-12 text-center">
          <p className="text-xs uppercase tracking-[0.3em] text-muted">Full Catalogue</p>
          <h1 className="mt-3 text-3xl font-medium uppercase tracking-[0.2em] text-ink md:text-4xl">
            All Products
          </h1>
          {totalCount > 0 && (
            <p className="mt-4 text-xs uppercase tracking-[0.2em] text-muted">
              {totalCount} piece{totalCount !== 1 ? 's' : ''}
            </p>
          )}
        </header>

        <Suspense>
          <ShopContent
            products={filteredProducts}
            total={totalCount}
            page={data.page}
            totalPages={data.totalPages || 1}
            facets={facets}
          />
        </Suspense>
      </div>
    </>
  );
}
