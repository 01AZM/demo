'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { SlidersHorizontal, ChevronDown } from 'lucide-react';
import { ProductCard } from '@/components/ui/product-card';
import { priceWithCampaign } from '@/lib/utils';
import { CollectionFilters } from './collection-filters';
import { MobileFilterDrawer } from './mobile-filter-drawer';
import type { Product, FacetsResponse } from '@/lib/api';
import { resolveProductImage } from '@/lib/placeholder-images';
import { trackGa4ViewItemList } from '@/lib/analytics/ga4';

interface ShopContentProps {
  products: Product[];
  total: number;
  page: number;
  totalPages: number;
  facets: FacetsResponse;
  defaultSort?: string;
  hideSort?: boolean;
}

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'default', label: 'Recommended' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'price_asc', label: 'Price: Low → High' },
  { value: 'price_desc', label: 'Price: High → Low' },
  { value: 'name_asc', label: 'A → Z' },
];

export function ShopContent({ products, total, page, totalPages, facets, defaultSort = 'newest', hideSort }: ShopContentProps) {
  const router = useRouter();
  const pathname = usePathname() || '/shop';
  const searchParams = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  const showSort = !hideSort && (pathname === '/shop' || pathname.startsWith('/shop/'));
  const sortParam = searchParams.get('sort');
  const currentSort = showSort ? (sortParam ?? defaultSort) : 'default';
  const currentLabel = SORT_OPTIONS.find((o) => o.value === currentSort)?.label ?? 'Newest';

  const sortedProducts = useMemo(() => {
    const list = [...products];
    if (!showSort) return list;
    switch (currentSort) {
      case 'price_asc':
        return list.sort((a, b) => priceWithCampaign(a).price - priceWithCampaign(b).price);
      case 'price_desc':
        return list.sort((a, b) => priceWithCampaign(b).price - priceWithCampaign(a).price);
      case 'name_asc':
        return list.sort((a, b) => a.name.localeCompare(b.name));
      case 'oldest':
        return list.sort(
          (a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime(),
        );
      case 'default':
        return list;
      case 'newest':
      default:
        return list.sort(
          (a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime(),
        );
    }
  }, [products, currentSort, showSort]);

  useEffect(() => {
    if (!products.length) return;
    trackGa4ViewItemList(
      pathname,
      products.map((p, idx) => ({
        item_id: p.id,
        item_name: p.name,
        item_category: p.category?.name,
        price: Number(p.activeCampaign?.finalPrice ?? p.minPrice ?? p.price),
        index: idx,
      })),
    );
  }, [products, pathname]);

  const setSort = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === defaultSort) {
      params.delete('sort');
    } else {
      params.set('sort', value);
    }
    params.delete('page');
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setSortOpen(false);
  };

  const goToPage = (p: number) => {
    const params = new URLSearchParams(searchParams.toString());
    if (p <= 1) {
      params.delete('page');
    } else {
      params.set('page', String(p));
    }
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };

  return (
    <>
      <MobileFilterDrawer open={mobileOpen} onClose={() => setMobileOpen(false)} facets={facets} />

      {/* Utility bar */}
      <div className="mb-10 flex items-center justify-between">
        <div className="flex items-center gap-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-ink lg:hidden"
          >
            <SlidersHorizontal size={14} />
            Filters
          </button>
          <span className="hidden text-xs uppercase tracking-widest text-muted lg:inline">
            {total} piece{total !== 1 ? 's' : ''}
          </span>
        </div>

        {/* Sort (Shop only; curated/admin-ordered sections follow admin sequence) */}
        {showSort && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setSortOpen((p) => !p)}
              className="flex items-center gap-1 text-xs uppercase tracking-widest"
            >
              <span className="text-muted">Sort by:</span>
              <span className="font-semibold text-ink">{currentLabel}</span>
              <ChevronDown size={12} className={`text-ink transition-transform ${sortOpen ? 'rotate-180' : ''}`} />
            </button>
            {sortOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setSortOpen(false)} />
                <ul className="absolute right-0 top-8 z-40 min-w-[180px] border border-muted/10 bg-paper py-2 shadow-lg">
                  {SORT_OPTIONS.map((opt) => (
                    <li key={opt.value}>
                      <button
                        type="button"
                        onClick={() => setSort(opt.value)}
                        className={`w-full px-4 py-2 text-left text-[11px] uppercase tracking-widest transition-colors hover:bg-ink/5 ${
                          currentSort === opt.value ? 'font-semibold text-ink' : 'text-muted'
                        }`}
                      >
                        {opt.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main: sidebar + grid */}
      <div className="flex gap-12">
        {/* Desktop sidebar */}
        <aside className="hidden w-[302px] flex-shrink-0 border-r border-muted/10 pr-8 lg:block">
          <CollectionFilters facets={facets} />
        </aside>

        {/* Product grid */}
        <div className="min-w-0 flex-grow">
          {products.length === 0 ? (
            <p className="py-20 text-center text-sm text-muted">
              No products match your filters.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-x-4 gap-y-12 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 xl:gap-x-6">
                {sortedProducts.map((product) => {
                  const colors = new Set(product.variants.map((v) => v.color));
                  const { price: displayPrice, originalPrice } = priceWithCampaign(product);
                  const totalStock =
                    typeof product.totalStock === 'number'
                      ? product.totalStock
                      : product.variants.reduce((sum, v) => sum + (v.stock ?? 0), 0);
                  const hasPreorder =
                    typeof product.hasPreorder === 'boolean'
                      ? product.hasPreorder
                      : product.variants.some((v) => v.isPreorder);
                  return (
                    <ProductCard
                      key={product.slug}
                      productId={product.id}
                      name={product.name}
                      slug={product.slug}
                      price={displayPrice}
                      minPrice={product.hasVariablePricing ? product.minPrice : undefined}
                      maxPrice={product.hasVariablePricing ? product.maxPrice : undefined}
                      originalPrice={originalPrice}
                      image={resolveProductImage(product.images[0], product.slug)}
                      hoverImage={product.images[1]}
                      colourCount={colors.size || undefined}
                      starBadge={Boolean(product.showStarBadge)}
                      isSoldOut={product.variants.length > 0 && totalStock === 0 && !hasPreorder}
                      hasPreorder={hasPreorder && totalStock === 0}
                      isHotSeller={Boolean(product.isHotSeller)}
                      isHot={Boolean(product.isHot)}
                      hotMeterLevel={product.hotMeterLevel}
                      listName={pathname}
                    />
                  );
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-20 flex flex-col items-center gap-6">
                  {page < totalPages && (
                    <button
                      type="button"
                      onClick={() => goToPage(page + 1)}
                      className="border border-muted/30 px-12 py-4 text-xs font-semibold uppercase tracking-[0.3em] text-ink transition-all duration-500 hover:bg-ink hover:text-paper"
                    >
                      Load More Pieces
                    </button>
                  )}
                  <div className="flex gap-3">
                    {Array.from({ length: totalPages }, (_, i) => (
                      <span
                        key={i}
                        className={`h-[1px] w-10 ${i + 1 <= page ? 'bg-ink' : 'bg-muted/30'}`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
