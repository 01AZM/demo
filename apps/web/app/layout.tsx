import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { Inter } from 'next/font/google';
import Script from 'next/script';
import { MetaPixel } from '@/components/meta/meta-pixel';
import { ConsentBanner } from '@/components/analytics/consent-banner';
import { LiveVisitorBeacon } from '@/components/analytics/live-visitor-beacon';
import { GoogleAnalyticsRouteTracker } from '@/components/analytics/google-analytics';
import { CONSENT_DEFAULT_SCRIPT } from '@/lib/analytics/consent';
import { PromoBanner } from '@/components/promo/promo-banner';
import { RecentOrderPopup } from '@/components/promo/recent-order-popup';
import { ReferralTracker } from '@/components/affiliate/referral-tracker';
import { Navbar } from '@/components/layout/navbar';
import { Footer } from '@/components/layout/footer';
import { CartDrawer } from '@/components/layout/cart-drawer';
import { SignupSticker } from '@/components/marketing/signup-sticker';
import { Providers } from '@/components/providers';
import { SplashProvider } from '@/components/splash/splash-provider';
import { SplashGate } from '@/components/splash/splash-gate';
import { SlotDraftListener } from '@/components/slot-draft-listener';
import { ChatBubble } from '@/components/chat/chat-bubble';
import { PromoPopup } from '@/components/promo/promo-popup';
import { JsonLd } from '@/components/seo/json-ld';
import { defaultMetadata } from '@/lib/seo/metadata';
import { seoEnv } from '@/lib/seo/env';
import { organizationJsonLd } from '@/lib/seo/jsonld/organization';
import { websiteJsonLd } from '@/lib/seo/jsonld/website';
import { fetchHomepageStyles } from '@/lib/homepage-sections';
import { fetchStoreSettings } from '@/lib/policies-server';
import { buildNavWithCollections } from '@/lib/nav';
import { fetchNavMenuTree } from '@/lib/nav-api';
import { getNavFallback } from '@/lib/nav-fallback';
import { getStorefrontNavItems } from '@/lib/nav-storefront';
import type { NavMenuItem } from '@/lib/constants';
import { fetchPageSlots } from '@/lib/page-slots';
import { SlotsProvider } from '@/components/slots/slots-provider';

// CSS variable mappings — must mirror the apps/admin GlobalStylesPanel scale.
// Default (1) preserves the pre-composer layout exactly.
const SPACING_SCALE = [0.75, 1.0, 1.4] as const;
const FONT_RATIO    = [1.15, 1.25, 1.333] as const;
function clamp01to2(n: number): 0 | 1 | 2 {
  if (n <= 0) return 0;
  if (n >= 2) return 2;
  return 1;
}

// Runs in SSR HTML before body paints. Sets data-splash-skip on <html> when
// the splash should not run (repeat session, bfcache). No user input reaches
// this script — it's a static string, XSS-safe.
const SPLASH_INIT_SCRIPT =
  "(function(){try{var s=false;try{if(sessionStorage.getItem('denimisia:splash-seen')==='1')s=true;}catch(e){}try{var n=performance.getEntriesByType('navigation')[0];if(n&&n.type==='back_forward')s=true;}catch(e){}if(s)document.documentElement.setAttribute('data-splash-skip','');}catch(e){}})();";

const FBQ_GUARD_SCRIPT = `
(function() {
  if (typeof window === 'undefined') return;
  var BLOCKED_PIXELS = ['3968375216817052'];
  function isBlocked(val) {
    if (!val) return false;
    var s = String(val).trim();
    return BLOCKED_PIXELS.indexOf(s) !== -1 || s.endsWith('052') || s.endsWith('17052');
  }
  function shouldBlock(args) {
    if (!args || !args.length) return false;
    var action = args[0];
    if ((action === 'init' || action === 'setUserProperties') && isBlocked(args[1])) {
      return true;
    }
    if ((action === 'trackSingle' || action === 'trackSingleCustom') && isBlocked(args[1])) {
      return true;
    }
    for (var i = 0; i < args.length; i++) {
      if (isBlocked(args[i])) return true;
    }
    return false;
  }

  var realCallMethod = null;
  function wrappedFbq() {
    var args = Array.prototype.slice.call(arguments);
    if (shouldBlock(args)) return;
    if (wrappedFbq.callMethod) {
      return wrappedFbq.callMethod.apply(wrappedFbq, args);
    }
    wrappedFbq.queue.push(args);
  }
  wrappedFbq.queue = [];
  wrappedFbq.loaded = false;
  wrappedFbq.version = '2.0';

  Object.defineProperty(wrappedFbq, 'callMethod', {
    configurable: true,
    enumerable: true,
    get: function() { return realCallMethod; },
    set: function(fn) {
      if (typeof fn === 'function') {
        realCallMethod = function() {
          var args = Array.prototype.slice.call(arguments);
          if (shouldBlock(args)) return;
          return fn.apply(this, args);
        };
      } else {
        realCallMethod = fn;
      }
    }
  });

  var realFbqHolder = wrappedFbq;
  Object.defineProperty(window, 'fbq', {
    configurable: true,
    enumerable: true,
    get: function() { return realFbqHolder; },
    set: function(newFn) {
      if (typeof newFn === 'function' && newFn !== realFbqHolder) {
        if (newFn.callMethod) {
          wrappedFbq.callMethod = newFn.callMethod;
        }
        if (newFn.queue && Array.isArray(newFn.queue)) {
          for (var i = 0; i < newFn.queue.length; i++) {
            if (!shouldBlock(newFn.queue[i])) {
              wrappedFbq.queue.push(newFn.queue[i]);
            }
          }
        }
      }
    }
  });
  window._fbq = wrappedFbq;

  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    var origBeacon = navigator.sendBeacon;
    navigator.sendBeacon = function(url, data) {
      if (typeof url === 'string' && (url.indexOf('3968375216817052') !== -1 || url.indexOf('id=3968375216817052') !== -1)) {
        return true;
      }
      return origBeacon.apply(this, arguments);
    };
  }
})();
`.trim();

import './globals.css';

/**
 * Resolve the storefront nav once per request.
 *
 * Authoritative-tree rule (locked for B-2):
 *   - A NON-EMPTY DB navigation tree (fetchNavMenuTree())
 *     is authoritative for the storefront.
 *   - buildNavWithCollections() is fallback-only. It runs
 *     concurrently so it is ready the instant the DB tree
 *     proves empty or unavailable, eliminating the 3 s
 *     sequential wait that a fallback-on-failure path would
 *     otherwise pay.
 *
 * Concretely:
 *   tree.length > 0 ⇒ DB-tree mapping wins. Featured-image
 *     tiles and collection augmentation are intentionally
 *     not included on this path in B-2 (documented).
 *   tree.length === 0 ⇒ the already-resolved collections-
 *     augmented fallback is used. This is the same UI as
 *     today: hardcoded NAV_ITEMS with live collections
 *     merged into the Collection section, plus the static
 *     featuredImages tiles from NAV_ITEMS.
 *
 * Both inputs run with the layout's existing Promise.all, so
 * there is no new top-level await and no extra sequential
 * latency.
 */
async function resolveStorefrontNav(): Promise<NavMenuItem[]> {
  const [tree, fallbackNav] = await Promise.all([
    fetchNavMenuTree(),
    buildNavWithCollections(),
  ]);
  return tree.length > 0
    ? getStorefrontNavItems(tree, getNavFallback())
    : fallbackNav;
}

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(seoEnv.siteUrl),
  ...defaultMetadata,
  verification: {
    google: seoEnv.googleSiteVerification,
    other: seoEnv.metaDomainVerification
      ? { 'facebook-domain-verification': seoEnv.metaDomainVerification }
      : undefined,
  },
  other: {
    'msapplication-TileColor': '#030302',
    'msapplication-config': '/browserconfig.xml',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#030302',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [styles, navItems, searchSlots, navSlots, shopSlots, storeSettings] = await Promise.all([
    fetchHomepageStyles(),
    resolveStorefrontNav(),
    // Preload slots for the three client components that show slot-backed
    // images on every page (search overlay, mega-menu, Shop by Fit carousel).
    // fetchPageSlots tolerates API downtime — returns [] on error, so the
    // site still renders with fallback images if the API is unreachable.
    fetchPageSlots('search'),
    fetchPageSlots('nav'),
    fetchPageSlots('shop'),
    fetchStoreSettings(),
  ]);
  const isNavVisible = storeSettings.navbarMenuVisible ?? false;
  const spacing = SPACING_SCALE[clamp01to2(styles.negativeSpace)];
  const fontRatio = FONT_RATIO[clamp01to2(styles.typographyFlow)];

  return (
    <html lang="en" className={inter.variable} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://gtm.denimisia.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://gtm.denimisia.com" />
        <link rel="preconnect" href="https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev" crossOrigin="anonymous" />
      </head>
      <body
        className="min-h-screen bg-paper font-sans text-ink antialiased"
        style={{
          ['--section-spacing-scale' as string]: String(spacing),
          ['--font-scale-ratio' as string]: String(fontRatio),
        }}
      >
        <Script id="denimisia-consent-default" strategy="beforeInteractive">
          {CONSENT_DEFAULT_SCRIPT}
        </Script>
        <Script id="denimisia-fbq-guard" strategy="beforeInteractive">
          {FBQ_GUARD_SCRIPT}
        </Script>
        <Script id="denimisia-splash-init" strategy="beforeInteractive">
          {SPLASH_INIT_SCRIPT}
        </Script>
        <Script id="denimisia-pv-init" strategy="beforeInteractive">
          {`window.__DENIMISIA_INITIAL_PV_ID = window.__DENIMISIA_INITIAL_PV_ID || ('pv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));`}
        </Script>
        {/* Google Analytics 4 via Stape sGTM (Consent Mode v2 compliant) */}
        {storeSettings.gaMeasurementId ? (
          <>
            <Script
              id="google-analytics-tag"
              strategy="afterInteractive"
              src={`https://gtm.denimisia.com/gtag/js?id=${encodeURIComponent(storeSettings.gaMeasurementId)}`}
            />
            <Script id="google-analytics-config" strategy="afterInteractive">
              {`window.dataLayer = window.dataLayer || [];
function gtag(){window.dataLayer.push(arguments);}
window.gtag = window.gtag || gtag;
gtag('set', {
  server_container_url: 'https://gtm.denimisia.com',
  transport_url: 'https://gtm.denimisia.com',
  first_party_collection: true
});
gtag('js', new Date());
gtag('config', ${JSON.stringify(storeSettings.gaMeasurementId)}, {
  server_container_url: 'https://gtm.denimisia.com',
  transport_url: 'https://gtm.denimisia.com',
  first_party_collection: true,
  send_page_view: true
});`}
            </Script>
          </>
        ) : null}
        <JsonLd id="ld-organization" data={organizationJsonLd()} />
        <JsonLd id="ld-website" data={websiteJsonLd()} />
        <Providers>
          <Suspense fallback={null}>
            <MetaPixel pixelId={storeSettings.fbPixelId} />
            {storeSettings.gaMeasurementId ? (
              <GoogleAnalyticsRouteTracker measurementId={storeSettings.gaMeasurementId} />
            ) : null}
            <ReferralTracker />
            <LiveVisitorBeacon />
          </Suspense>
          <SlotsProvider initial={[searchSlots, navSlots, shopSlots]}>
            <SplashProvider>
              <SplashGate />
              <PromoBanner position="top" />
              <Navbar
                navItems={isNavVisible ? navItems : []}
                initialMenuVisible={isNavVisible}
                initialThreshold={storeSettings.freeShippingThresholdBdt}
              />
              <main>{children}</main>
              <Footer />
              <CartDrawer />
              {storeSettings.signupPopupEnabled ? <SignupSticker /> : null}
              <SlotDraftListener />
              <ChatBubble />
              <PromoPopup />
              <RecentOrderPopup />
              <ConsentBanner />
            </SplashProvider>
          </SlotsProvider>
        </Providers>
      </body>
    </html>
  );
}
