'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { ChevronLeft, ChevronRight, Info, Plus, Truck, X, Share2, Check } from 'lucide-react';
import type { Product } from './page';
import { HotFlame } from '@/components/ui/hot-flame';
import { useCart } from '@/stores/cart';
import { API_URL } from '@/lib/constants';
import { useStorePolicies } from '@/lib/policies';
import { formatPrice, cn, sortSizesAscending, sortApparelSizes } from '@/lib/utils';
import { trackViewContent, trackAddToCart } from '@/lib/meta-pixel';
import { trackGa4ViewItem, trackGa4AddToCart } from '@/lib/analytics/ga4';
import { ImageWithFallback } from '@/components/ui/image-with-fallback';
import { SizeGuideModal } from '@/components/product/size-guide-modal';
import { SizeAndFitModal } from '@/components/products/size-and-fit-modal';
import { ProductDescription } from '@/components/product/product-description';
import type { FitLandmarks } from '@repo/fit-engine';
import { WishlistButton } from '@/components/ui/wishlist-button';
import { pickCategory, detectRise, detectGender } from '@/lib/size-charts';

interface ProductDetailProps {
  product: Product;
}

function getEffectiveUnitPrice(baseUnit: number, campaign?: Product['activeCampaign']): number {
  if (!campaign) return baseUnit;
  if (campaign.discountType === 'PERCENTAGE') {
    return Math.max(0, Math.round(baseUnit - (baseUnit * campaign.discountValue) / 100));
  }
  if (campaign.discountType === 'FIXED_AMOUNT') {
    return Math.max(0, baseUnit - campaign.discountValue);
  }
  return baseUnit;
}

export function ProductDetail({ product }: ProductDetailProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const addItem = useCart((s) => s.addItem);
  const cartItems = useCart((s) => s.items);
  const openCart = useCart((s) => s.openCart);
  const policies = useStorePolicies();
  const trackedViewProductIdRef = useRef<string | null>(null);

  // Track ViewContent + GA4 view_item + ProductMetric view once per product view
  useEffect(() => {
    if (trackedViewProductIdRef.current === product.id) return;
    trackedViewProductIdRef.current = product.id;

    const firstBase = Number(product.variants[0]?.price ?? product.price);
    const price = getEffectiveUnitPrice(firstBase, product.activeCampaign);
    const eventId = `vc_${product.id}_${Date.now()}`;
    trackViewContent(product.slug, product.name, price, 'BDT', undefined, eventId);
    trackGa4ViewItem(
      {
        item_id: product.id,
        item_name: product.name,
        item_category: product.category?.name,
        price,
        quantity: 1,
      },
      eventId
    );
    fetch(`${API_URL}/products/${product.id}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'view' }),
    }).catch(() => {});
  }, [product]);

  // Get unique colors sorted by backend colorMedia position sequence
  const colors = useMemo(() => {
    const variantColors = [...new Set(product.variants.map((v) => v.color))];
    if (product.colorMedia && product.colorMedia.length > 0) {
      const orderMap = new Map<string, number>();
      product.colorMedia.forEach((cm, i) => {
        const pos = (cm as any).position ?? cm.sortOrder ?? i;
        orderMap.set(cm.color.toLowerCase(), pos);
      });
      return [...variantColors].sort((a, b) => {
        const orderA = orderMap.has(a.toLowerCase()) ? orderMap.get(a.toLowerCase())! : 999;
        const orderB = orderMap.has(b.toLowerCase()) ? orderMap.get(b.toLowerCase())! : 999;
        return orderA - orderB;
      });
    }
    return variantColors;
  }, [product.variants, product.colorMedia]);

  // Determine initial color:
  // 1. ?color= query param from URL
  // 2. colors[0] (which is sequence #1 / position 0 from backend color sequence)
  // 3. featuredColor fallback
  const urlColorParam = searchParams.get('color');
  const initialColor = useMemo(() => {
    if (urlColorParam) {
      const matched = colors.find((c) => c.toLowerCase() === urlColorParam.toLowerCase());
      if (matched) return matched;
    }
    if (colors.length > 0 && colors[0]) {
      return colors[0];
    }
    if (product.featuredColor) {
      const matched = colors.find((c) => c.toLowerCase() === product.featuredColor!.toLowerCase());
      if (matched) return matched;
    }
    return '';
  }, [urlColorParam, product.featuredColor, colors]);

  const [selectedColor, setSelectedColor] = useState(initialColor);
  const [selectedSize, setSelectedSize] = useState('');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [sizeChartOpen, setSizeChartOpen] = useState(false);
  const [largeImageOpen, setLargeImageOpen] = useState(false);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState(false);

  const handleShare = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: product.name,
          text: `Check out ${product.name} on Denimisia`,
          url,
        });
        return;
      } catch {
        // Fall back to clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      setShareToast(true);
      setTimeout(() => setShareToast(false), 2200);
    }
  };

  useEffect(() => {
    if (urlColorParam) {
      const matched = colors.find((c) => c.toLowerCase() === urlColorParam.toLowerCase());
      if (matched && matched !== selectedColor) {
        setSelectedColor(matched);
        setSelectedSize('');
        setActiveImageIndex(0);
      }
    }
  }, [urlColorParam, colors, selectedColor]);

  const handleSelectColor = (color: string) => {
    setSelectedColor(color);
    const colorVariants = product.variants.filter(
      (v) => v.color.toLowerCase() === color.toLowerCase(),
    );
    const matchingSize = colorVariants.find((v) => v.size === selectedSize);
    if (!matchingSize) {
      const firstAvailable = colorVariants.find((v) => v.stock > 0 || v.isPreorder);
      setSelectedSize(firstAvailable?.size ?? colorVariants[0]?.size ?? '');
    }
    setActiveImageIndex(0);
    setCartNotice(null);
    const params = new URLSearchParams(searchParams.toString());
    params.set('color', color);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const sizeGuideCategory = useMemo(() => pickCategory(product), [product]);
  const sizeGuideRise = useMemo(() => detectRise(product), [product]);
  const sizeGuideGender = useMemo(() => detectGender(product), [product]);

  // Find matching variant
  const selectedVariant = useMemo(
    () =>
      product.variants.find(
        (v) => v.color === selectedColor && v.size === selectedSize,
      ),
    [product.variants, selectedColor, selectedSize],
  );

  // Get available sizes for selected color with stock + preorder availability
  const availableSizes = useMemo(() => {
    const rawSizes = product.variants
      .filter((v) => v.color === selectedColor)
      .map((v) => v.size);

    const hasNonNumeric = rawSizes.some((s) => s && !/^\d+(?:\.\d+)?$/.test(s));
    const sorted = hasNonNumeric
      ? sortApparelSizes(rawSizes)
      : sortSizesAscending(rawSizes);

    return sorted.map((size) => {
      const v = product.variants.find((item) => item.color === selectedColor && item.size === size);
      const stock = v?.stock ?? 0;
      const preorderRem = v?.isPreorder
        ? v.preorderLimit != null
          ? Math.max(0, v.preorderLimit - (v.preorderCount ?? 0))
          : Infinity
        : 0;
      return {
        size,
        stock,
        isPreorder: Boolean(v?.isPreorder && stock === 0 && preorderRem > 0),
        isAvailable: stock > 0 || Boolean(v?.isPreorder && preorderRem > 0),
      };
    });
  }, [product.variants, selectedColor]);

  // Image source priority:
  //   1. Exact (color, size) variant images.
  //   2. ProductColorMedia entry for selectedColor (coverImage + images).
  //   3. Any variant of selectedColor that has images.
  //   4. Product-level images.
  const images = useMemo(() => {
    if (selectedVariant?.images.length) return selectedVariant.images;
    const cm = product.colorMedia?.find(
      (m) => m.color.toLowerCase() === selectedColor.toLowerCase(),
    );
    if (cm && (cm.coverImage || cm.images.length > 0)) {
      const combined = [cm.coverImage, ...cm.images].filter((u): u is string => Boolean(u));
      if (combined.length > 0) return Array.from(new Set(combined));
    }
    const colorVariantWithImages = product.variants.find(
      (v) => v.color === selectedColor && v.images.length > 0,
    );
    if (colorVariantWithImages) return colorVariantWithImages.images;
    return product.images;
  }, [product.variants, product.images, product.colorMedia, selectedVariant, selectedColor]);

  const colorSwatches = useMemo(() => {
    return colors.map((color) => {
      const variant = product.variants.find(
        (v) => v.color.toLowerCase().trim() === color.toLowerCase().trim(),
      );
      const cm = product.colorMedia?.find(
        (m) => m.color.toLowerCase().trim() === color.toLowerCase().trim(),
      );
      const swatchHex = variant?.colorHex ?? cm?.colorHex ?? null;
      const swatchImg =
        variant?.images[0] ?? cm?.coverImage ?? cm?.images[0] ?? product.images[0] ?? '';
      return {
        name: color,
        image: swatchImg,
        hex: swatchHex,
      };
    });
  }, [colors, product.variants, product.colorMedia, product.images]);

  const variantAvailability = useMemo(() => {
    if (!selectedVariant) {
      return { isInStock: false, isPreorder: false, remaining: 0 };
    }
    if (selectedVariant.stock > 0) {
      return { isInStock: true, isPreorder: false, remaining: selectedVariant.stock };
    }
    if (selectedVariant.isPreorder) {
      const rem =
        selectedVariant.preorderLimit != null
          ? Math.max(0, selectedVariant.preorderLimit - (selectedVariant.preorderCount ?? 0))
          : 9999;
      return { isInStock: false, isPreorder: rem > 0, remaining: rem };
    }
    return { isInStock: false, isPreorder: false, remaining: 0 };
  }, [selectedVariant]);

  const handleAddToCart = () => {
    if (!selectedVariant) return;
    setCartNotice(null);

    const existingQty = cartItems.find((i) => i.variantId === selectedVariant.id)?.qty ?? 0;
    if (existingQty + 1 > variantAvailability.remaining) {
      setCartNotice(
        variantAvailability.isPreorder
          ? `Preorder limit reached (${variantAvailability.remaining} max available).`
          : `Only ${variantAvailability.remaining} left in stock.`,
      );
      return;
    }

    const baseUnit = Number(selectedVariant.price ?? product.price);
    const itemPrice = getEffectiveUnitPrice(baseUnit, product.activeCampaign);

    addItem({
      variantId: selectedVariant.id,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      image: images[0] ?? '',
      color: selectedVariant.color,
      size: selectedVariant.size,
      price: itemPrice,
      qty: 1,
      isPreorder: variantAvailability.isPreorder,
      preorderDispatchWindow: selectedVariant.preorderDispatchWindow,
      preorderDepositPct: selectedVariant.preorderDepositPct,
      maxAvailable: variantAvailability.remaining,
    });

    const eventId = `atc_${selectedVariant.id}_${Date.now()}`;
    trackAddToCart(product.slug, itemPrice, 'BDT', 1, undefined, eventId);
    trackGa4AddToCart(
      {
        item_id: product.id,
        item_name: product.name,
        item_category: product.category?.name,
        item_variant: `${selectedVariant.color} / ${selectedVariant.size}`,
        price: itemPrice,
        quantity: 1,
      },
      eventId
    );
    fetch(`${API_URL}/products/${product.id}/track`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'addToCart' }),
    }).catch(() => {});

    openCart();
  };

  const activeColorVariant = useMemo(() => {
    return (
      product.variants.find(
        (v) =>
          v.color.toLowerCase() === selectedColor.toLowerCase() &&
          (!selectedSize || v.size === selectedSize),
      ) ??
      product.variants.find(
        (v) => v.color.toLowerCase() === selectedColor.toLowerCase(),
      )
    );
  }, [product.variants, selectedColor, selectedSize]);

  const baseUnit = Number(
    selectedVariant?.price ??
      activeColorVariant?.price ??
      product.price,
  );
  const price = getEffectiveUnitPrice(baseUnit, product.activeCampaign);
  const compareAtPrice = product.activeCampaign
    ? baseUnit
    : product.compareAtPrice
      ? Number(product.compareAtPrice)
      : null;
  const lowThreshold =
    product.effectiveLowStockThreshold ??
    product.lowStockThreshold ??
    policies.defaultLowStockThreshold;

  return (
    <div className="pt-24">
      {/* Breadcrumb */}
      <div className="mx-auto max-w-[1440px] px-6 py-4 lg:px-12">
        <nav className="flex items-center gap-1 text-xs text-muted">
          <Link href="/" className="hover:text-ink">Home</Link>
          <ChevronRight size={12} />
          {product.category && (
            <>
              <Link href={`/collections/${product.category.slug}`} className="hover:text-ink">
                {product.category.name}
              </Link>
              <ChevronRight size={12} />
            </>
          )}
          <span className="text-ink">{product.name}</span>
        </nav>
      </div>

      {/* Product layout */}
      <div className="mx-auto grid max-w-[1440px] gap-8 px-6 pb-20 lg:grid-cols-2 lg:gap-16 lg:px-12">
        {/* Left: Image gallery */}
        <div>
          {/* Main image carousel */}
          <div className="group relative aspect-[3/4] overflow-hidden bg-muted-bg">
            <div
              className="flex h-full w-full transition-transform duration-300 ease-out"
              style={{
                transform: `translateX(-${(activeImageIndex < images.length ? activeImageIndex : 0) * 100}%)`,
              }}
            >
              {images.map((img, idx) => (
                <div key={idx} className="relative h-full w-full flex-shrink-0">
                  <ImageWithFallback
                    originalSrc={img}
                    variant="hero"
                    alt={`${product.name} - image ${idx + 1}`}
                    fill
                    priority={idx === 0}
                    className="object-cover"
                    sizes="(max-width: 1024px) 100vw, 50vw"
                  />
                </div>
              ))}
            </div>

            {(variantAvailability.isPreorder || product.hasPreorder) && (
              <span className="pointer-events-none absolute left-4 top-4 z-20 rounded-full bg-amber-500/95 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-950 shadow-md backdrop-blur-xs">
                Pre-Order
              </span>
            )}

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveImageIndex((prev) => {
                      const curr = prev < images.length ? prev : 0;
                      return curr === 0 ? images.length - 1 : curr - 1;
                    })
                  }
                  aria-label="Previous image"
                  className="absolute left-3.5 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-[0_4px_16px_rgba(0,0,0,0.18)] transition-all hover:scale-110 hover:bg-white active:scale-95"
                >
                  <ChevronLeft size={22} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveImageIndex((prev) => {
                      const curr = prev < images.length ? prev : 0;
                      return curr === images.length - 1 ? 0 : curr + 1;
                    })
                  }
                  aria-label="Next image"
                  className="absolute right-3.5 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-[0_4px_16px_rgba(0,0,0,0.18)] transition-all hover:scale-110 hover:bg-white active:scale-95"
                >
                  <ChevronRight size={22} strokeWidth={2.2} />
                </button>
                <span className="pointer-events-none absolute bottom-3 right-3 z-20 rounded-full bg-ink/75 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-paper backdrop-blur-sm">
                  {(activeImageIndex < images.length ? activeImageIndex : 0) + 1} / {images.length}
                </span>
              </>
            )}
          </div>

          {/* Thumbnails */}
          {images.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {images.map((img, i) => (
                <button
                  key={i}
                  onClick={() => setActiveImageIndex(i)}
                  className={cn(
                    'relative h-20 w-16 flex-shrink-0 overflow-hidden bg-muted-bg border-2 transition-colors',
                    activeImageIndex === i ? 'border-ink' : 'border-transparent'
                  )}
                >
                  <ImageWithFallback
                    originalSrc={img}
                    variant="thumb"
                    alt={`Thumbnail ${i + 1}`}
                    fill
                    className="object-cover"
                    sizes="64px"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Product info */}
        <div className="lg:pt-4">
          <div className="flex items-start justify-between gap-6">
            <div className="flex flex-col gap-1.5 min-w-0">
              <h1 className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xl font-semibold text-ink md:text-2xl">
                <span>{product.name.replace(/[\u{1F525}\u{1F524}\u{1F526}]/gu, '').trim()}</span>
                {Boolean(product.isHot) && (
                  <HotFlame
                    isHot={true}
                    size="md"
                    showLabel={false}
                  />
                )}
                {(variantAvailability.isPreorder || product.hasPreorder) && (
                  <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                    Pre-Order
                  </span>
                )}
              </h1>
              {!product.isOneOfOne && !(variantAvailability.isPreorder || product.hasPreorder) && (
                <a
                  href="#reviews-section"
                  className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink transition"
                >
                  <span className="text-amber-400 text-xs">★★★★★</span>
                  <span className="font-semibold text-ink">4.8</span>
                  <span className="underline underline-offset-2">Customer Reviews</span>
                </a>
              )}
            </div>
            <div className="flex flex-col items-end">
              <span className="whitespace-nowrap text-lg font-semibold text-ink">
                {formatPrice(price)}
              </span>
              {compareAtPrice && compareAtPrice > price && (
                <span className="whitespace-nowrap text-sm text-muted line-through">
                  {formatPrice(compareAtPrice)}
                </span>
              )}
              {product.activeCampaign && (
                <Link
                  href={`/campaigns/${product.activeCampaign.campaignSlug}`}
                  className="mt-1 inline-flex items-center gap-1 bg-ink px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-paper hover:opacity-90"
                  title={product.activeCampaign.campaignName}
                >
                  −{product.activeCampaign.savingsPercent}% · {product.activeCampaign.campaignName}
                </Link>
              )}
            </div>
          </div>

          {/* Pre-order advance and dispatch estimate notice */}
          {(variantAvailability.isPreorder || product.hasPreorder) && (() => {
            const preorderRefVariant =
              (selectedVariant?.isPreorder ? selectedVariant : undefined) ??
              product.variants.find(
                (v) =>
                  v.isPreorder &&
                  (!selectedColor ||
                    v.color.toLowerCase().trim() === selectedColor.toLowerCase().trim()),
              ) ??
              product.variants.find((v) => v.isPreorder) ??
              selectedVariant;
            const rawDeposit = preorderRefVariant?.preorderDepositPct;
            const advanceBdt =
              rawDeposit && rawDeposit > 0
                ? Math.round(rawDeposit)
                : Math.round(price * 0.2);
            const dispatchWindow =
              preorderRefVariant?.preorderDispatchWindow?.trim() || '1 week';

            return (
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-amber-950">
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                  <span>
                    Advance now: BDT {advanceBdt.toLocaleString()}. Balance on delivery.
                  </span>
                </div>
                <p className="mt-1.5 leading-relaxed text-amber-900/80">
                  <span className="font-semibold text-amber-950">Estimated delivery:</span>{' '}
                  {dispatchWindow}. Imported to order. This updates as your order moves along.
                </p>
              </div>
            );
          })()}


          {/* Color selector — gallery picture tiles instead of plain dots */}
          {colors.length > 0 && (
            <div className="mt-8">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-baseline gap-1.5 text-xs font-semibold uppercase tracking-[0.15em] text-ink">
                  <span>Color:</span>
                  <span className="font-medium normal-case tracking-normal text-muted">
                    {selectedColor}
                  </span>
                  {Boolean(
                    product.colorMedia?.find(
                      (m) => m.color.toLowerCase().trim() === selectedColor.toLowerCase().trim()
                    )?.isHot
                  ) && (
                    <span className="rounded-[2px] bg-[#ef4444] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-white shadow-sm leading-none ml-1">
                      HOT
                    </span>
                  )}
                  {colors.length > 1 && (
                    <sup className="text-[10px] font-normal text-muted">({colors.length})</sup>
                  )}
                </p>
                {images[activeImageIndex < images.length ? activeImageIndex : 0] && (
                  <button
                    type="button"
                    onClick={() => setLargeImageOpen(true)}
                    className="text-[11px] font-medium tracking-wide text-primary hover:underline hover:text-ink transition-colors"
                  >
                    Large Image
                  </button>
                )}
              </div>

              <div className="grid grid-cols-5 gap-2.5 sm:grid-cols-6 md:grid-cols-7">
                {colors.map((color) => {
                  const variant = product.variants.find(
                    (v) => v.color.toLowerCase().trim() === color.toLowerCase().trim(),
                  );
                  const cm = product.colorMedia?.find(
                    (m) => m.color.toLowerCase().trim() === color.toLowerCase().trim(),
                  );
                  const swatchHex = variant?.colorHex ?? cm?.colorHex ?? null;
                  const swatchImg =
                    variant?.images[0] ?? cm?.coverImage ?? cm?.images[0] ?? product.images[0];
                  const isActive = selectedColor.toLowerCase().trim() === color.toLowerCase().trim();
                  const isHotVariant = Boolean((cm as any)?.isHot);

                  const colorBase = Number(variant?.price ?? product.price);
                  const colorPrice = getEffectiveUnitPrice(colorBase, product.activeCampaign);

                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => handleSelectColor(color)}
                      aria-label={`${color} · ${formatPrice(colorPrice)}`}
                      aria-pressed={isActive}
                      title={`${color} · ${formatPrice(colorPrice)}`}
                      className={cn(
                        'group relative aspect-[3/4] w-full overflow-hidden rounded-[2px] bg-muted-bg transition-all',
                        isActive
                          ? 'border-2 border-ink shadow-md ring-2 ring-ink ring-offset-2 ring-offset-paper'
                          : 'border border-border/80 opacity-85 hover:opacity-100 hover:border-ink/60'
                      )}
                    >
                      {swatchImg ? (
                        <Image
                          src={swatchImg}
                          alt={color}
                          fill
                          className="object-cover transition-transform duration-200 group-hover:scale-105"
                          sizes="90px"
                        />
                      ) : swatchHex ? (
                        <span className="block h-full w-full" style={{ backgroundColor: swatchHex }} />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] font-bold uppercase text-muted">
                          {color}
                        </span>
                      )}

                      {/* Hot badge like reference picture */}
                      {isHotVariant && (
                        <span className="absolute right-0.5 top-0.5 z-10 rounded-[2px] bg-[#ef4444] px-1 py-0.5 text-[8px] font-black uppercase tracking-wider text-white shadow-sm leading-none">
                          HOT
                        </span>
                      )}

                      <span className="absolute inset-x-0 bottom-0 bg-ink/75 py-0.5 text-center text-[9px] font-medium text-paper opacity-0 transition-opacity group-hover:opacity-100 truncate px-0.5">
                        {color}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Size selector — single outlined row with underline + diagonal strike */}
          <div className="mt-8">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-[0.15em] text-ink">
                Select Size
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSizeChartOpen(true)}
                  className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted underline underline-offset-[3px] decoration-ink/20 transition-colors hover:text-ink hover:decoration-ink"
                >
                  Size &amp; Fit
                </button>
                <button
                  type="button"
                  onClick={() => setSizeGuideOpen(true)}
                  className="rounded-full bg-muted-bg px-3 py-1 text-[11px] font-medium text-ink underline underline-offset-[3px] decoration-ink/30 transition-colors hover:decoration-ink"
                >
                  Find Your Size
                </button>
              </div>
            </div>
            <div className="flex w-full border border-border">
              {availableSizes.map(({ size, isAvailable, isPreorder }, i) => {
                const isActive = selectedSize === size;
                const isOOS = !isAvailable;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => {
                      if (!isOOS) {
                        setSelectedSize(size);
                        setCartNotice(null);
                      }
                    }}
                    disabled={isOOS}
                    className={cn(
                      'relative flex-1 py-3.5 text-center text-sm font-medium uppercase tracking-[0.1em] transition-colors',
                      i !== 0 && 'border-l border-border',
                      isOOS ? 'cursor-not-allowed text-muted/40' : 'text-ink hover:bg-ink/[0.03]'
                    )}
                  >
                    <span
                      className={cn(
                        'relative inline-block',
                        isActive && 'after:absolute after:-bottom-1.5 after:left-0 after:right-0 after:h-px after:bg-ink'
                      )}
                    >
                      {size}
                    </span>
                    {isPreorder && (
                      <span className="mt-0.5 block text-[8px] font-semibold tracking-wider text-muted">
                        PREORDER
                      </span>
                    )}
                    {isOOS && (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="block h-px w-[55%] rotate-[-22deg] bg-muted/50" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Model fit — shown only when product-specific model notes exist */}
          {product.modelInfo?.trim() && (
            <p className="mt-4 text-xs leading-relaxed text-muted">
              {product.modelInfo}
            </p>
          )}

          {/* Add to Cart + Wishlist */}
          <div className="mt-8 flex gap-3">
            <button
              onClick={handleAddToCart}
              disabled={!selectedVariant || (!variantAvailability.isInStock && !variantAvailability.isPreorder)}
              className={cn(
                'flex-1 py-4 text-sm font-semibold uppercase tracking-[0.15em] transition-all duration-300',
                !selectedVariant || (!variantAvailability.isInStock && !variantAvailability.isPreorder)
                  ? 'cursor-not-allowed bg-muted-bg text-muted'
                  : variantAvailability.isPreorder
                    ? 'bg-amber-500 text-amber-950 font-bold hover:bg-amber-400 shadow-md'
                    : 'bg-ink text-paper hover:bg-ink/90'
              )}
            >
              {!selectedSize
                ? 'Select a Size'
                : !variantAvailability.isInStock && !variantAvailability.isPreorder
                  ? 'Out of Stock'
                  : variantAvailability.isPreorder
                    ? 'Reserve Now'
                    : 'Add to Cart'}
            </button>
            <WishlistButton
              productId={product.id}
              variant="detail"
              size={20}
              className="px-4"
            />
          </div>

          {/* WhatsApp Enquire & Share buttons */}
          <div className="mt-3 flex gap-2.5">
            <a
              href={`https://wa.me/${(policies.supportPhone || '+880 1338-523345').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                `Hi Denimisia, I would like to enquire about ${product.name} (${typeof window !== 'undefined' ? window.location.href : ''})`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-emerald-600/30 bg-emerald-500/10 py-3 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-500/20"
            >
              <svg className="h-4 w-4 fill-current text-emerald-700 shrink-0" viewBox="0 0 24 24">
                <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.312.045-.698.077-1.119-.06-.299-.098-.679-.241-1.171-.453-2.072-.894-3.42-3.003-3.523-3.14-.104-.139-.838-1.116-.838-2.129 0-1.013.529-1.512.718-1.721.189-.208.414-.26.552-.26.138 0 .277 0 .399.006.128.006.299-.049.467.355.174.417.591 1.442.643 1.547.052.104.087.226.017.365-.069.139-.104.226-.208.348-.104.122-.218.272-.312.365-.104.104-.213.218-.091.427.122.209.542.894 1.161 1.446.797.712 1.468.932 1.677 1.037.208.104.331.087.452-.052.122-.139.521-.608.66-.816.139-.208.277-.174.467-.104.19.07 1.206.568 1.414.673.208.104.347.156.399.243.052.087.052.504-.092.909z" />
              </svg>
              Enquire on WhatsApp
            </a>
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-paper px-6 py-3 text-xs font-medium uppercase tracking-wider text-ink transition-colors hover:border-ink/50"
            >
              {shareToast ? (
                <>
                  <Check size={14} className="text-emerald-600" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Share2 size={14} />
                  <span>Share</span>
                </>
              )}
            </button>
          </div>

          {/* Shipping & trust indicators */}
          <div className="mt-4 space-y-1.5 border-t border-border/60 pt-3 text-xs text-muted">
            <p className="flex items-center gap-2">
              <Truck size={14} className="text-ink shrink-0" />
              <span>Inside Dhaka BDT {policies.dhakaShippingBdt || 70} · Outside Dhaka BDT {policies.outsideDhakaShippingBdt || 130}</span>
            </p>
            <p className="text-[11px] text-muted flex items-center gap-2">
              <span>✓ Cash on delivery / Advance booking</span>
              <span>✓ Order tracking</span>
            </p>
          </div>

          {/* Stock indicator */}
          {selectedVariant &&
            selectedVariant.stock > 0 &&
            selectedVariant.stock <= lowThreshold && (
              <p className="mt-2 text-xs text-warning">
                {selectedVariant.stock} {selectedVariant.stock === 1 ? 'piece' : 'pieces'} left
              </p>
            )}

          {cartNotice && (
            <p className="mt-2 text-xs text-error">{cartNotice}</p>
          )}

          {/* Collapsible details */}
          <div className="mt-10 border-t border-border">
            <details className="group border-b border-border">
              <summary className="flex cursor-pointer list-none items-center justify-between py-5">
                <span className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.15em] text-ink">
                  <Info size={16} strokeWidth={1.5} className="text-muted" />
                  Product Details
                </span>
                <Plus size={16} className="text-muted transition-transform duration-200 group-open:rotate-45" />
              </summary>
              <div className="space-y-4 pb-5 pl-7 pr-2 text-sm leading-relaxed text-muted">
                <ProductDescription html={product.description} />
                {product.tags.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {product.tags.map((tag) => (
                      <span
                        key={tag}
                        className="bg-muted-bg px-3 py-1 text-[11px] uppercase tracking-[0.1em] text-muted"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </details>

            <details className="group border-b border-border">
              <summary className="flex cursor-pointer list-none items-center justify-between py-5">
                <span className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.15em] text-ink">
                  <Truck size={16} strokeWidth={1.5} className="text-muted" />
                  Shipping Details
                </span>
                <Plus size={16} className="text-muted transition-transform duration-200 group-open:rotate-45" />
              </summary>
              <div className="space-y-2 pb-5 pl-7 pr-2 text-sm leading-relaxed text-muted">
                <p>Free shipping on orders over BDT {policies.freeShippingThresholdBdt.toLocaleString('en-BD')}.</p>
                <p>
                  Delivery charge: BDT {policies.dhakaShippingBdt} inside Dhaka, BDT{' '}
                  {policies.outsideDhakaShippingBdt} outside Dhaka.
                </p>
                <p>Standard delivery: 3–5 business days across Bangladesh.</p>
                <p>{policies.returnWindowDays}-day returns. Items must be unused with original tags attached.</p>
              </div>
            </details>
          </div>
        </div>
      </div>

      <SizeGuideModal
        open={sizeGuideOpen}
        onClose={() => setSizeGuideOpen(false)}
        category={sizeGuideCategory}
        rise={sizeGuideRise}
        gender={sizeGuideGender}
      />

      <SizeAndFitModal
        productId={product.id}
        productName={product.name}
        productType={
          (product as unknown as {
            type?: 'PANTS' | 'SHIRTS' | 'JACKETS' | null;
          }).type ?? null
        }
        fitLandmarks={
          (product as unknown as { fitLandmarks?: FitLandmarks | null })
            .fitLandmarks ?? null
        }
        open={sizeChartOpen}
        onClose={() => setSizeChartOpen(false)}
        productImage={images[0] ?? product.images[0]}
        selectedColor={selectedColor}
        colorSwatches={colorSwatches}
      />

      {/* Large image lightbox modal */}
      {largeImageOpen && images[activeImageIndex < images.length ? activeImageIndex : 0] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Large Image View"
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
          onClick={() => setLargeImageOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLargeImageOpen(false)}
            aria-label="Close large image"
            className="absolute right-5 top-5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/40 transition-colors"
          >
            <X size={22} />
          </button>
          <div
            className="relative h-[88vh] w-full max-w-4xl overflow-hidden rounded-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <ImageWithFallback
              originalSrc={images[activeImageIndex < images.length ? activeImageIndex : 0]!}
              variant="hero"
              alt={`${product.name} large view`}
              fill
              priority
              className="object-contain"
              sizes="95vw"
            />
            {(variantAvailability.isPreorder || product.hasPreorder) && (
              <span className="pointer-events-none absolute left-4 top-4 z-20 rounded-full bg-amber-500/95 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-950 shadow-md backdrop-blur-xs">
                Pre-Order
              </span>
            )}

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveImageIndex((prev) => {
                      const curr = prev < images.length ? prev : 0;
                      return curr === 0 ? images.length - 1 : curr - 1;
                    })
                  }
                  aria-label="Previous image"
                  className="absolute left-3.5 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-xl hover:scale-110 active:scale-95 transition-all"
                >
                  <ChevronLeft size={24} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveImageIndex((prev) => {
                      const curr = prev < images.length ? prev : 0;
                      return curr === images.length - 1 ? 0 : curr + 1;
                    })
                  }
                  aria-label="Next image"
                  className="absolute right-3.5 top-1/2 z-20 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-xl hover:scale-110 active:scale-95 transition-all"
                >
                  <ChevronRight size={24} strokeWidth={2.2} />
                </button>
                <span className="pointer-events-none absolute bottom-4 right-4 z-20 rounded-full bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
                  {(activeImageIndex < images.length ? activeImageIndex : 0) + 1} / {images.length}
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
