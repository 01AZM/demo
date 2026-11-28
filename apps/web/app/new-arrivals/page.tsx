import { Suspense } from 'react';
import { Metadata } from 'next';
import { getProducts, getProductFacets, type ProductListResponse, type FacetsResponse } from '@/lib/api';
import { ShopContent } from '@/components/shop/shop-content';
import { buildMetadata } from '@/lib/seo/metadata';
import { fetchStorefrontSurfaceFromDb } from '@/lib/storefront-db';

export const revalidate = 60;

export const metadata: Metadata = buildMetadata({
  title: 'New Arrivals',
  description:
    'Every piece flagged as a new arrival — the freshest additions to the Denimisia archive.',
  pathname: '/new-arrivals',
  canonicalAllowed: ['page'],
});

interface Props {
  searchParams: Promise<Record<string, string | undefined>>;
}

const PAGE_SIZE = 24;

export default async function NewArrivalsPage({ searchParams }: Props) {
  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  const isDefaultView =
    (!params.sort || params.sort === 'default') &&
    !params.category &&
    !params.minPrice &&
    !params.maxPrice &&
    !params.size &&
    !params.color &&
    !params.fit &&
    !params.availability;

  let data: ProductListResponse;
  let facets: FacetsResponse;

  if (isDefaultView) {
    const [dbData, facetsRes] = await Promise.all([
      fetchStorefrontSurfaceFromDb('new-arrivals', page, PAGE_SIZE),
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
        : await getProducts({ newArrival: true, page, limit: PAGE_SIZE }).catch(() => ({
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
        newArrival: true,
        sort: params.sort ?? 'default',
        page,
        limit: PAGE_SIZE,
        category: params.category,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        size: params.size,
        color: params.color,
        fit: params.fit,
        availability: params.availability,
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
    <div className="w-full px-4 pb-20 sm:px-6 lg:px-8 2xl:px-12">
      <header className="mb-12 text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-muted">
          Latest Additions
        </p>
        <h1 className="mt-3 text-3xl font-medium uppercase tracking-[0.2em] text-ink md:text-4xl">
          New Arrivals
        </h1>
        {data.total > 0 && (
          <p className="mt-4 text-xs uppercase tracking-[0.2em] text-muted">
            {data.total} pieces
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
          defaultSort="default"
          hideSort
        />
      </Suspense>
    </div>
  );
}
