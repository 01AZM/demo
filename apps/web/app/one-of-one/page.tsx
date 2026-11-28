import { Suspense } from 'react';
import { Metadata } from 'next';
import { getProducts, getProductFacets, type ProductListResponse } from '@/lib/api';
import { ShopContent } from '@/components/shop/shop-content';
import { buildMetadata } from '@/lib/seo/metadata';
import { fetchOneOfOneFromDb } from '@/lib/one-of-one';

export const revalidate = 60;

export const metadata: Metadata = buildMetadata({
  title: 'One of One',
  description:
    'Exclusive 1-of-1 archive pieces — singular, handcrafted designs with no duplicates.',
  pathname: '/one-of-one',
  canonicalAllowed: ['page'],
});

interface Props {
  searchParams: Promise<Record<string, string | undefined>>;
}

const PAGE_SIZE = 24;
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

async function fetchOneOfOneFallback(page: number): Promise<ProductListResponse> {
  const fromDb = await fetchOneOfOneFromDb(page, PAGE_SIZE);
  if (fromDb.total > 0) return fromDb;

  try {
    const res = await fetch(`${API}/products/one-of-one`, { cache: 'no-store' });
    if (!res.ok) throw new Error('one-of-one endpoint failed');
    const json = await res.json();
    const items = json.success && Array.isArray(json.data) ? json.data : [];
    return {
      products: items,
      total: items.length,
      page,
      limit: PAGE_SIZE,
      totalPages: Math.ceil(items.length / PAGE_SIZE) || 1,
    };
  } catch {
    return {
      products: [],
      total: 0,
      page,
      limit: PAGE_SIZE,
      totalPages: 0,
    };
  }
}

export default async function OneOfOnePage({ searchParams }: Props) {
  const params = await searchParams;
  const page = Math.max(1, Number(params.page) || 1);

  const [dataPrimary, facets] = await Promise.all([
    getProducts({
      oneOfOne: true,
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
    }).catch(() => null),
    getProductFacets().catch(() => ({
      categories: [],
      sizes: [],
      colors: [],
      price: { min: 0, max: 25000 },
    })),
  ]);

  const data =
    dataPrimary && dataPrimary.total > 0
      ? dataPrimary
      : (await fetchOneOfOneFallback(page));

  return (
    <div className="w-full px-4 pb-20 sm:px-6 lg:px-8 2xl:px-12">
      <header className="mb-12 text-center">
        <p className="text-xs uppercase tracking-[0.3em] text-muted">
          Singular Archive Edition
        </p>
        <h1 className="mt-3 text-3xl font-medium uppercase tracking-[0.2em] text-ink md:text-4xl">
          One of One
        </h1>
        <p className="mt-2 text-xs uppercase tracking-[0.2em] text-muted/80">
          Exclusive single-run pieces — no duplicate will ever be produced
        </p>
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
        />
      </Suspense>
    </div>
  );
}
