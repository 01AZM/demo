import Link from 'next/link';
import { NewArrivalsGrid } from '@/components/home/new-arrivals-grid';
import { fetchPageSlots, pickSlot } from '@/lib/page-slots';

interface ProductData {
  name: string;
  slug: string;
  price: number;
  image: string;
  hoverImage?: string;
  colourCount?: number;
}

interface NewArrivalsProps {
  products: ProductData[];
  /** Heading text. Defaults to "New Arrival". */
  title?: string;
  /** Maximum products to show. Defaults to all. */
  limit?: number;
  /** Custom destination for the "View All" CTA. Defaults to /new-arrivals when title contains "New Arrival", otherwise /shop. */
  viewAllHref?: string;
  /** Custom button label. Defaults to "Shop Now" for Shop Now sections, otherwise "View All". */
  buttonLabel?: string;
}

/**
 * Theme-only slot key. Defined as a constant so it can't drift from the
 * matching entry in apps/api/src/modules/media/media.config.ts.
 */
const THEME_SLOT_KEY = 'new_arrivals_section';

export async function NewArrivals({
  products,
  title = 'New Arrival',
  limit,
  viewAllHref,
  buttonLabel,
}: NewArrivalsProps) {
  // Theme is opt-in — fetch only the dedicated slot key, never the section's
  // product data. Missing slot returns undefined and falls back to defaults.
  const slots = await fetchPageSlots('home');
  const themeSlot = pickSlot(slots, THEME_SLOT_KEY);
  const themeTextColor = themeSlot?.theme?.textColor;
  const themeStyle = themeTextColor ? { color: themeTextColor } : undefined;

  const shown = typeof limit === 'number' && limit > 0 ? products.slice(0, limit) : products;
  if (shown.length === 0) return null;

  const isShopNowSection = (title || '').toLowerCase().includes('shop now');
  const isNewArrivalSection = (title || '').toLowerCase().includes('new arrival');
  const targetHref = viewAllHref ?? (isShopNowSection ? '/shop' : isNewArrivalSection ? '/new-arrivals' : '/shop');
  const targetLabel = buttonLabel ?? (isShopNowSection ? 'Shop Now' : 'View All');

  return (
    <section
      data-slot={`home.${THEME_SLOT_KEY}`}
      data-slot-kind="product-section"
      className="w-full px-4 py-24 sm:px-6 md:px-8 md:py-32 2xl:px-12"
    >
      <div className="mb-16 flex items-end justify-between gap-6">
        <div className="text-left">
          <span
            data-slot-field="theme"
            className="mb-3 block text-[0.85rem] font-bold uppercase tracking-[0.3em] text-ink"
          >
            Curated Selection
          </span>
          <h2
            data-slot-field="heading"
            className="text-4xl font-black uppercase leading-[0.95] tracking-tighter text-ink md:text-5xl lg:text-6xl"
          >
            {title}
          </h2>
        </div>
      </div>
      <NewArrivalsGrid products={shown} />

      <div className="mt-20 flex justify-center">
        <Link
          href={targetHref}
          data-slot-field="theme"
          className="inline-flex items-center justify-center bg-ink px-14 py-4 text-xs font-medium uppercase tracking-[0.25em] text-paper transition-opacity duration-300 hover:opacity-85"
        >
          {targetLabel}
        </Link>
      </div>
    </section>
  );
}
