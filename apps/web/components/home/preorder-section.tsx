import Link from 'next/link';
import { NewArrivalsGrid } from '@/components/home/new-arrivals-grid';
import { fetchPageSlots, pickSlot } from '@/lib/page-slots';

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
  hasPreorder?: boolean;
}

interface PreOrderSectionProps {
  products: ProductData[];
  title?: string;
  subtitle?: string;
  limit?: number;
}

const THEME_SLOT_KEY = 'preorder_section';

export async function PreOrderSection({
  products,
  title = 'Pre-Order',
  subtitle = 'Curated Selection',
  limit,
}: PreOrderSectionProps) {
  const slots = await fetchPageSlots('home');
  const themeSlot = pickSlot(slots, THEME_SLOT_KEY);
  const themeTextColor = themeSlot?.theme?.textColor;
  const themeStyle = themeTextColor ? { color: themeTextColor } : undefined;

  const shown = typeof limit === 'number' && limit > 0 ? products.slice(0, limit) : products;
  if (shown.length === 0) return null;

  // Ensure every product passed to PreOrderSection displays the pre-order badge
  const preorderItems = shown.map((p) => ({ ...p, hasPreorder: true }));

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
            className="mb-3 block text-[0.85rem] font-medium uppercase tracking-[0.3em] text-[var(--color-secondary)]"
            style={themeStyle}
          >
            {subtitle}
          </span>
          <h2
            data-slot-field="heading"
            className="text-4xl font-black uppercase leading-[0.95] tracking-tighter text-ink md:text-5xl lg:text-6xl"
            style={themeStyle}
          >
            {title}
          </h2>
        </div>
      </div>

      <NewArrivalsGrid products={preorderItems} />

      <div className="mt-20 flex justify-center">
        <Link
          href="/pre-order"
          data-slot-field="theme"
          className="inline-flex items-center justify-center bg-ink px-14 py-4 text-xs font-medium uppercase tracking-[0.25em] text-paper transition-opacity duration-300 hover:opacity-85"
          style={themeStyle}
        >
          View All Pre-Orders
        </Link>
      </div>
    </section>
  );
}
