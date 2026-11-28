/**
 * Section type → component switch.
 *
 * SectionRenderer is intentionally dumb: page.tsx pre-fetches all the data
 * any section might need (products, bundles, etc.) into a single bag, then
 * SectionRenderer picks the slice each section type needs.
 *
 * Multi-instance behaviour:
 * - Slot-based sections (HERO, CATEGORY_CARDS, BRAND_STORY) read slotKey or
 *   slotGroupKey from `section.config` so each instance can target its own
 *   slot. Defaults (hero_main, brand_story_backdrop, home.category_cards)
 *   preserve the legacy visuals.
 * - EDITORIAL_BANNER accepts a `slotGroupKey` so two instances can point
 *   at different slot groups (e.g., home.editorial + home.editorial_secondary).
 * - Product-row sections (NEW_ARRIVALS, TRENDING, BESTSELLERS) currently
 *   show the same data across instances. Per-instance product filtering
 *   is a v2 extension.
 */

import { HeroSection } from '@/components/home/hero-section';
import { CategoryCards } from '@/components/home/category-cards';
import { NewArrivals } from '@/components/home/new-arrivals';
import { PreOrderSection } from '@/components/home/preorder-section';
import { EditorialBanner } from '@/components/home/editorial-banner';
import { BundleDeals } from '@/components/home/bundle-deals';
import { TrendingSection } from '@/components/home/trending-section';
import { BestSellers } from '@/components/home/best-sellers';
import { BrandStory } from '@/components/home/brand-story';
import { fetchPageSlots, pickSlot } from '@/lib/page-slots';
import { fetchStorefrontSurfaceFromDb } from '@/lib/storefront-db';
import {
  type HomepageSection,
  readEditorialBannerConfig,
  readNewArrivalsConfig,
  readPreOrderConfig,
  readBundleDealsConfig,
  readTrendingConfig,
  readBestsellersConfig,
  readHeroConfig,
  readBrandStoryConfig,
  readCategoryCardsConfig,
  readCustomRowConfig,
} from '@/lib/homepage-sections';

interface ProductCard {
  id: string;
  name: string;
  slug: string;
  price: number;
  image: string;
  hoverImage: string | undefined;
  colourCount: number;
  showStarBadge: boolean;
  isHotSeller?: boolean;
  hotMeterLevel?: 'TRENDING' | 'POPULAR' | number | null;
  hasPreorder?: boolean;
}

export interface SectionData {
  newArrivals: ProductCard[];
  trending: ProductCard[];
  bestsellers: ProductCard[];
  preorder?: ProductCard[];
  oneOfOne?: ProductCard[];
  shopNow?: ProductCard[];
}

interface SectionRendererProps {
  readonly section: HomepageSection;
  readonly data: SectionData;
}

export async function SectionRenderer({ section, data }: SectionRendererProps) {
  switch (section.type) {
    case 'HERO': {
      const cfg = readHeroConfig(section.config);
      return <HeroSection slotKey={cfg.slotKey} />;
    }

    case 'CATEGORY_CARDS': {
      const cfg = readCategoryCardsConfig(section.config);
      return <CategoryCards slotGroupKey={cfg.slotGroupKey} />;
    }

    case 'NEW_ARRIVALS': {
      const cfg = readNewArrivalsConfig(section.config);
      const isShopNow = (cfg.title || '').toLowerCase().includes('shop now');
      let products = isShopNow && data.shopNow && data.shopNow.length > 0 ? data.shopNow : data.newArrivals;
      if (section.id !== 'seed-new-arrivals') {
        try {
          const manual = await fetchStorefrontSurfaceFromDb(section.id, 1, cfg.limit || 8);
          if (manual.products.length > 0) {
            products = manual.products.map((p: any) => {
              const colors = new Set((p.variants ?? []).map((v: any) => v.color));
              return {
                id: p.id,
                name: p.name,
                slug: p.slug,
                price: Number(p.price),
                image: p.images?.[0] ?? '/placeholder.png',
                hoverImage: p.images?.[1],
                colourCount: colors.size,
                showStarBadge: Boolean(p.showStarBadge),
                isHotSeller: Boolean(p.isHotSeller),
                isHot: Boolean((p as any).isHot),
                hotMeterLevel: p.hotMeterLevel,
                hasPreorder: Boolean(p.hasPreorder || p.variants?.some((v: any) => v.isPreorder)),
              };
            });
          }
        } catch {}
      }
      return (
        <NewArrivals
          products={products}
          title={cfg.title}
          limit={cfg.limit}
          viewAllHref={isShopNow ? '/shop' : '/new-arrivals'}
          buttonLabel={isShopNow ? 'Shop Now' : 'View All'}
        />
      );
    }

    case 'PRE_ORDER': {
      const cfg = readPreOrderConfig(section.config);
      return (
        <PreOrderSection
          products={data.preorder ?? []}
          title={cfg.title}
          subtitle={cfg.subtitle}
          limit={cfg.limit}
        />
      );
    }

    case 'EDITORIAL_BANNER': {
      if ((section.config as Record<string, unknown>)?.isPreorder) {
        const cfg = readPreOrderConfig(section.config);
        return (
          <PreOrderSection
            products={data.preorder ?? []}
            title={cfg.title}
            subtitle={cfg.subtitle}
            limit={cfg.limit}
          />
        );
      }
      const { slotGroupKey, slotKeyPrefix } = readEditorialBannerConfig(
        section.config,
      );
      return (
        <EditorialBanner
          slotGroupKey={slotGroupKey}
          slotKeyPrefix={slotKeyPrefix}
        />
      );
    }

    case 'BUNDLE_DEALS': {
      const cfg = readBundleDealsConfig(section.config);
      return <BundleDeals title={cfg.title} limit={cfg.limit} />;
    }

    case 'TRENDING': {
      const cfg = readTrendingConfig(section.config);
      // TrendingSection is a client component (uses scroll buttons). Fetch
      // the theme slot here and forward the text color as a prop so the
      // client tree stays free of server-side page-slot imports.
      const slots = await fetchPageSlots('home');
      const themeTextColor = pickSlot(slots, 'trending_section')?.theme?.textColor;
      return (
        <TrendingSection
          products={data.trending}
          title={cfg.title}
          limit={cfg.limit}
          themeTextColor={themeTextColor}
        />
      );
    }

    case 'BESTSELLERS': {
      const cfg = readBestsellersConfig(section.config);
      // BestSellers / One of One is a client component (uses framer-motion + autoplay).
      // Fetch the theme slot server-side and forward as a prop.
      const slots = await fetchPageSlots('home');
      const themeTextColor = pickSlot(slots, 'bestsellers_section')?.theme?.textColor;
      const isOneOfOneTitle =
        (cfg.title || '').toLowerCase().includes('one of one') ||
        (cfg.title || '').toLowerCase().includes('archive') ||
        section.id === 'cmwgct7rk02lxw7wmvqsouko1';
      // When One of One is configured, ONLY selected One of One items will show (never falls back to bestsellers)
      let productsToShow = isOneOfOneTitle
        ? (data.oneOfOne ?? []).filter((p: any) => p.isOneOfOne !== false)
        : data.bestsellers;

      if (section.id !== 'cmsbr06th04igwb3s6cpgxctr' && !isOneOfOneTitle) {
        try {
          const manual = await fetchStorefrontSurfaceFromDb(section.id, 1, (cfg as any)?.limit || 10);
          if (manual.products.length > 0) {
            productsToShow = manual.products.map((p: any) => {
              const colors = new Set((p.variants ?? []).map((v: any) => v.color));
              return {
                id: p.id,
                name: p.name,
                slug: p.slug,
                price: Number(p.price),
                image: p.images?.[0] ?? '/placeholder.png',
                hoverImage: p.images?.[1],
                colourCount: colors.size,
                showStarBadge: Boolean(p.showStarBadge),
                isHotSeller: Boolean(p.isHotSeller),
                isHot: Boolean((p as any).isHot),
                hotMeterLevel: p.hotMeterLevel,
                hasPreorder: Boolean(p.hasPreorder || p.variants?.some((v: any) => v.isPreorder)),
              };
            });
          }
        } catch {}
      }

      return (
        <BestSellers
          products={productsToShow}
          title={isOneOfOneTitle ? 'One of One' : (cfg.title || 'Best Seller')}
          themeTextColor={themeTextColor}
          ctaHref={isOneOfOneTitle ? '/one-of-one' : '/collections/bestsellers'}
          ctaLabel={isOneOfOneTitle ? 'View One of One' : 'Shop All Best Sellers'}
        />
      );
    }

    case 'BRAND_STORY': {
      const cfg = readBrandStoryConfig(section.config);
      return <BrandStory slotKey={cfg.slotKey} />;
    }

    case 'CUSTOM_ROW': {
      const cfg = readCustomRowConfig(section.config);
      let items: ProductCard[] = [];

      // Check if this custom section has manual storefront ordering
      try {
        const manual = await fetchStorefrontSurfaceFromDb(section.id, 1, cfg.limit || 8);
        if (manual.products.length > 0) {
          items = manual.products.map((p: any) => {
            const colors = new Set((p.variants ?? []).map((v: any) => v.color));
            return {
              id: p.id,
              name: p.name,
              slug: p.slug,
              price: Number(p.price),
              image: p.images?.[0] ?? '/placeholder.png',
              hoverImage: p.images?.[1],
              colourCount: colors.size,
              showStarBadge: Boolean(p.showStarBadge),
              isHotSeller: Boolean(p.isHotSeller),
              isHot: Boolean((p as any).isHot),
              hotMeterLevel: p.hotMeterLevel,
              hasPreorder: Boolean(p.hasPreorder || p.variants?.some((v: any) => v.isPreorder)),
            };
          });
        }
      } catch {}

      if (items.length === 0) {
        try {
          const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';
          const q = new URLSearchParams();
          if (cfg.sort) q.set('sort', cfg.sort);
          if (cfg.limit) q.set('limit', String(cfg.limit));
          if (cfg.collectionSlug) q.set('collection', cfg.collectionSlug);
          if (cfg.category) q.set('category', cfg.category);
          const res = await fetch(`${API}/products?${q.toString()}`, { cache: 'no-store' });
          if (res.ok) {
            const json = await res.json();
            if (json.success && Array.isArray(json.data?.products)) {
              items = json.data.products.map((p: any) => {
                const colors = new Set((p.variants ?? []).map((v: any) => v.color));
                return {
                  id: p.id,
                  name: p.name,
                  slug: p.slug,
                  price: Number(p.price),
                  image: p.images?.[0] ?? '/placeholder.png',
                  hoverImage: p.images?.[1],
                  colourCount: colors.size,
                  showStarBadge: Boolean(p.showStarBadge),
                  isHotSeller: Boolean(p.isHotSeller),
                  isHot: Boolean((p as any).isHot),
                  hotMeterLevel: p.hotMeterLevel,
                  hasPreorder: Boolean(p.hasPreorder || p.variants?.some((v: any) => v.isPreorder)),
                };
              });
            }
          }
        } catch {}
      }
      if (items.length === 0) {
        items = [...data.newArrivals];
      }
      return (
        <NewArrivals
          products={items}
          title={cfg.title}
          limit={cfg.limit}
        />
      );
    }
  }
}
