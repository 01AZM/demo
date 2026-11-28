'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  fetchPromoBanners,
  type PromoBannerRecord,
} from '@/lib/api';

const DELAY_MS = 10 * 1000;              // 10 seconds
const SUPPRESSED_ROUTES = ['/checkout', '/login', '/register'];
const MOBILE_BREAKPOINT_PX = 768;        // matches Tailwind md:

export function PromoPopup() {
  const pathname = usePathname() || '/';
  const [banner, setBanner] = useState<PromoBannerRecord | null>(null);
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Track viewport so we can pick mobile vs desktop dimensions per banner.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const check = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT_PX);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (SUPPRESSED_ROUTES.some((prefix) => pathname.startsWith(prefix))) {
      setOpen(false);
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    void (async () => {
      const banners = await fetchPromoBanners();
      if (cancelled) return;
      const mobileNow = window.innerWidth < MOBILE_BREAKPOINT_PX;
      const popups = banners
        .filter((b) => {
          if (b.position !== 'popup' || !b.isActive) return false;
          if (b.deviceTarget === 'MOBILE' && !mobileNow) return false;
          if (b.deviceTarget === 'DESKTOP' && mobileNow) return false;
          if (Array.isArray(b.targetPages) && b.targetPages.length > 0) {
            const matched = b.targetPages.some((p) =>
              p === '/' ? pathname === '/' : pathname.startsWith(p),
            );
            if (!matched) return false;
          }
          try {
            const seenKey = `denimisia:promo-popup:${b.id}`;
            const rawSeen = window.localStorage.getItem(seenKey);
            if (rawSeen) {
              const freqMs = (b.frequencyHours ?? 24) * 60 * 60 * 1000;
              if (Date.now() - Number(rawSeen) < freqMs) return false;
            }
          } catch {
            // Ignore localStorage failures
          }
          return true;
        })
        .sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1));

      const pick = popups[0];
      if (!pick) return;
      setBanner(pick);
      timer = setTimeout(() => {
        if (!cancelled) {
          setOpen(true);
        }
      }, DELAY_MS);
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pathname]);

  const dismiss = () => {
    setOpen(false);
    if (banner) {
      try {
        window.localStorage.setItem(`denimisia:promo-popup:${banner.id}`, String(Date.now()));
      } catch {
        // ignore
      }
    }
  };

  const handleCopyCoupon = () => {
    if (!banner?.couponCode || typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText(banner.couponCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  if (!open || !banner) return null;

  const widthPct  = isMobile
    ? (banner.popupWidthPctMobile ?? 95)
    : (banner.popupWidthPct ?? 95);
  const heightPct = isMobile
    ? (banner.popupHeightPctMobile ?? 0)
    : (banner.popupHeightPct ?? 0);
  const overlay   = banner.textOverlay;
  const imageFitClass = banner.imageFit === 'contain' ? 'object-contain' : 'object-cover';

  const modalStyle: React.CSSProperties = {
    width:  `${widthPct}vw`,
    maxHeight: heightPct > 0 ? `${heightPct}vh` : '92vh',
    ...(heightPct > 0 && { height: `${heightPct}vh` }),
  };

  const content = (
    <div
      className="relative overflow-hidden bg-paper text-ink shadow-2xl"
      style={modalStyle}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close promotion"
        className="absolute right-4 top-4 z-20 flex h-10 w-10 items-center justify-center bg-paper/90 text-ink transition-colors hover:bg-paper"
      >
        <span className="text-2xl leading-none" aria-hidden>×</span>
      </button>

      {overlay ? (
        // Overlay layout: image fills the modal, text floats over a
        // gradient backdrop pinned to the bottom. When the outer modal has
        // an explicit height, this fills it; in auto mode the aspect ratio
        // gives the modal a natural size.
        <div className={`relative w-full bg-muted-bg ${heightPct > 0 ? 'h-full' : 'aspect-[16/9]'}`}>
          {banner.image && (
            <Image
              src={banner.image}
              alt={banner.title}
              fill
              className={imageFitClass}
              sizes="(max-width: 768px) 95vw, 100vw"
              priority
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/30 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 px-8 py-10 text-paper sm:px-14 sm:py-14 md:px-20 md:py-20">
            <h2 className="max-w-3xl text-3xl font-black uppercase leading-[1.05] tracking-tight sm:text-4xl md:text-6xl">
              {banner.title}
            </h2>
            {banner.subtitle && (
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-paper/85 sm:text-lg md:mt-5">
                {banner.subtitle}
              </p>
            )}
            {banner.couponCode && (
              <div className="mt-4 flex items-center gap-3">
                <span className="border border-paper/40 bg-paper/10 px-3 py-1.5 font-mono text-xs font-bold tracking-widest text-paper">
                  {banner.couponCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCoupon}
                  className="text-xs font-semibold uppercase tracking-widest text-paper underline underline-offset-4"
                >
                  {copiedCode ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            )}
            {banner.link && (
              <div className="mt-6 md:mt-8">
                <Link
                  href={banner.link}
                  onClick={dismiss}
                  className="inline-flex items-center justify-center bg-paper px-12 py-4 text-xs font-medium uppercase tracking-[0.25em] text-ink transition-opacity hover:opacity-85"
                >
                  {banner.ctaLabel || 'Discover'}
                </Link>
              </div>
            )}
          </div>
        </div>
      ) : (
        // Side-by-side layout: image 60% on desktop, text 40% on white panel.
        // Stacks vertically on mobile with the image height capped per the
        // mobile size preset so the CTA stays in the viewport.
        <div className="grid h-full grid-cols-1 overflow-y-auto md:grid-cols-[3fr_2fr]">
          <div className={`relative flex w-full items-center justify-center bg-muted-bg ${heightPct > 0 ? 'h-full md:h-full' : 'aspect-[4/3] max-h-[55vh] md:aspect-[3/4] md:max-h-none'}`}>
            {banner.image && (
              <Image
                src={banner.image}
                alt={banner.title}
                fill
                className={imageFitClass}
                sizes="(max-width: 768px) 95vw, 60vw"
                priority
              />
            )}
          </div>

          <div className="flex flex-col justify-center px-8 py-8 sm:px-12 sm:py-12 md:px-14 md:py-16">
            <h2 className="text-3xl font-black uppercase leading-[1.05] tracking-tight sm:text-4xl md:text-5xl">
              {banner.title}
            </h2>
            {banner.subtitle && (
              <p className="mt-4 text-base leading-relaxed text-muted md:mt-5 md:text-lg">
                {banner.subtitle}
              </p>
            )}
            {banner.couponCode && (
              <div className="mt-4 flex items-center gap-3">
                <span className="border border-ink/25 bg-muted-bg px-3 py-1.5 font-mono text-xs font-bold tracking-widest text-ink">
                  {banner.couponCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCoupon}
                  className="text-xs font-semibold uppercase tracking-widest text-ink underline underline-offset-4"
                >
                  {copiedCode ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            )}
            {banner.link && (
              <div className="mt-6 md:mt-8">
                <Link
                  href={banner.link}
                  onClick={dismiss}
                  className="inline-flex items-center justify-center bg-ink px-12 py-4 text-xs font-medium uppercase tracking-[0.25em] text-paper transition-opacity hover:opacity-85"
                >
                  {banner.ctaLabel || 'Discover'}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={banner.title}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 px-4 py-8 backdrop-blur-sm"
      onClick={dismiss}
    >
      <div onClick={(e) => e.stopPropagation()}>{content}</div>
    </div>
  );
}
