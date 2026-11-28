'use client';

import { useState } from 'react';
import { formatPrice } from '@/lib/utils';
import { ImageWithFallback } from '@/components/ui/image-with-fallback';
import { ProductQuickView } from './product-quick-view';
import { WishlistButton } from '@/components/ui/wishlist-button';
import { StarBadge } from '@/components/ui/star-badge';
import { HotFlame, type HotMeterValue } from '@/components/ui/hot-flame';
import { Carousel } from '@/components/mobile/carousel';
import { prefetchProduct } from '@/lib/product-prefetch';

interface ProductData {
  id?: string;
  name: string;
  slug: string;
  price: number;
  image: string;
  hoverImage?: string;
  colourCount?: number;
  showStarBadge?: boolean;
  isHotSeller?: boolean;
  isHot?: boolean;
  hotMeterLevel?: HotMeterValue;
  hasPreorder?: boolean;
}

interface NewArrivalsGridProps {
  products: ProductData[];
}

export function NewArrivalsGrid({ products }: NewArrivalsGridProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const active = openIndex !== null ? products[openIndex] : null;
  const related =
    openIndex !== null
      ? [
          ...products.slice(openIndex + 1),
          ...products.slice(0, openIndex),
        ].slice(0, 4)
      : [];

  const renderCell = (product: ProductData, index: number) => {
    const display =
      hoverIndex === index && product.hoverImage ? product.hoverImage : product.image;
    return (
      <div
        key={product.slug}
        role="button"
        tabIndex={0}
        onClick={() => setOpenIndex(index)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpenIndex(index);
          }
        }}
        onMouseEnter={() => {
          setHoverIndex(index);
          void prefetchProduct(product.slug);
        }}
        onMouseLeave={() => setHoverIndex((current) => (current === index ? null : current))}
        onFocus={() => void prefetchProduct(product.slug)}
        onTouchStart={() => void prefetchProduct(product.slug)}
        className="group block cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        aria-label={`Quick view ${product.name}`}
      >
        <div className="relative aspect-[3/4] overflow-hidden bg-[var(--color-surface-low)]">
          <ImageWithFallback
            originalSrc={display}
            variant="card"
            alt={product.name}
            fill
            priority={index === 0}
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            sizes="(max-width: 768px) 65vw, (max-width: 1024px) 33vw, 25vw"
          />
          <span className="pointer-events-none absolute bottom-4 left-4 right-4 bg-ink py-3 text-center text-[10px] font-medium uppercase tracking-widest text-paper opacity-0 transition-opacity duration-300 group-hover:opacity-100">
            Quick View
          </span>
          {product.id && <WishlistButton productId={product.id} variant="card" />}
          {product.showStarBadge && <StarBadge position="top-left" size="sm" />}
          {product.hasPreorder && (
            <span className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-amber-500/95 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-950 shadow-sm backdrop-blur-xs">
              Pre-Order
            </span>
          )}
        </div>

        <div className="mt-6 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h4 className="truncate text-xs font-bold uppercase tracking-widest text-ink">
                {product.name.replace(/[\u{1F525}\u{1F524}\u{1F526}]/gu, '').trim()}
              </h4>
              {Boolean(product.isHot) && (
                <HotFlame
                  isHot={true}
                  size="sm"
                />
              )}
            </div>
            {product.colourCount && product.colourCount > 0 ? (
              <p className="mt-1 text-[10px] uppercase tracking-widest text-[var(--color-secondary)]">
                {product.colourCount} Colours
              </p>
            ) : null}
          </div>
          <span className="shrink-0 text-xs font-medium text-ink">
            {formatPrice(product.price)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Mobile: swipeable carousel */}
      <div className="md:hidden -mx-4">
        <Carousel variant="snap" gap={12} slideWidth="65vw">
          {products.map((p, i) => renderCell(p, i))}
        </Carousel>
      </div>

      {/* Desktop: 4-col grid (unchanged) */}
      <div className="hidden md:grid md:grid-cols-4 md:gap-x-6 md:gap-y-16 lg:gap-x-8">
        {products.map((p, i) => renderCell(p, i))}
      </div>

      {active ? (
        <ProductQuickView
          product={active}
          related={related}
          onClose={() => setOpenIndex(null)}
        />
      ) : null}
    </>
  );
}
