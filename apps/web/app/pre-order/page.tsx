import { Suspense } from 'react';
import { Metadata } from 'next';
import { getProducts, getProductFacets, type ProductListResponse, type FacetsResponse } from '@/lib/api';
import { ShopContent } from '@/components/shop/shop-content';
import { buildMetadata } from '@/lib/seo/metadata';
import { fetchStorefrontSurfaceFromDb } from '@/lib/storefront-db';

export const revalidate = 60;

export const metadata: Metadata = buildMetadata({
  title: 'Pre-Order Collection',
  description:
    'Exclusive advance reservations — reserve limited-edition designs before public release.',
  pathname: '/pre-order',
  canonicalAllowed: ['page'],
});

interface Props {
  searchParams: Promise<Record<string, string | undefined>>;
}

const PAGE_SIZE = 24;

export default async function PreOrderPage({ searchParams }: Props) {
  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  const isDefaultView =
    (!params.sort || params.sort === 'default') &&
    !params.category &&
    !params.minPrice &&
    !params.maxPrice &&
    !params.size &&
    !params.color &&
    !params.fit;

  let data: ProductListResponse;
  let facets: FacetsResponse;

  if (isDefaultView) {
    const [dbData, facetsRes] = await Promise.all([
      fetchStorefrontSurfaceFromDb('pre-order', page, PAGE_SIZE),
      getProductFacets().catch(() => ({
        categories: [],
        sizes: [],
        colors: [],
        price: { min: 0, max: 25000 },
      })),
    ]);
    data =
      dbData.total > 0
        ? dbData
        : await getProducts({ availability: 'preorder', page, limit: PAGE_SIZE }).catch(() => ({
            products: [],
            total: 0,
            page: 1,
            limit: PAGE_SIZE,
            totalPages: 0,
          }));
    facets = facetsRes;
  } else {
    const [apiData, facetsRes] = await Promise.all([
      getProducts({
        availability: 'preorder',
        sort: params.sort ?? 'default',
        page,
        limit: PAGE_SIZE,
        category: params.category,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        size: params.size,
        color: params.color,
        fit: params.fit,
      }).catch(() => ({
        products: [],
        total: 0,
        page: 1,
        limit: PAGE_SIZE,
        totalPages: 0,
      })),
      getProductFacets().catch(() => ({
        categories: [],
        sizes: [],
        colors: [],
        price: { min: 0, max: 25000 },
      })),
    ]);
    data = apiData;
    facets = facetsRes;
  }

  return (
    <div className="w-full px-4 pt-28 pb-20 sm:px-6 lg:px-8 2xl:px-12">
      <header className="mb-12 text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-muted">
          Curated Reservations
        </p>
        <h1 className="mt-3 text-3xl font-medium uppercase tracking-[0.2em] text-ink md:text-4xl">
          Pre-Order
        </h1>
        <p className="mt-2 text-xs uppercase tracking-[0.2em] text-muted/80">
          Exclusive advance reservations — reserve limited-edition designs before public release
        </p>
        {data.total > 0 && (
          <p className="mt-4 text-xs uppercase tracking-[0.2em] text-muted">
            {data.total} {data.total === 1 ? 'piece' : 'pieces'}
          </p>
        )}
      </header>

      <Suspense>
        <ShopContent
          products={data.products}
          total={data.total}
          page={data.page}
          totalPages={data.totalPages}
          facets={facets}
        />
      </Suspense>
    </div>
  );
}
