'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Eye, X } from 'lucide-react';
import { API_URL } from '@/lib/constants';
import { ProductQuickView } from '@/components/home/product-quick-view';

interface CatalogProduct {
  readonly id?: string;
  readonly name: string;
  readonly slug: string;
  readonly thumbnail: string | null;
  readonly price?: number | string;
}

interface OrderEvent {
  readonly id: string;
  readonly location?: string;
  readonly productName?: string;
  readonly productSlug?: string | null;
  readonly thumbnail?: string | null;
  readonly isVerified?: boolean;
  readonly createdAt?: string;
}

interface RecentOrderApiResponse {
  readonly enabled?: boolean;
  readonly demoMode?: boolean;
  readonly config?: {
    readonly enabled?: boolean;
    readonly visibleDurationSeconds?: number;
    readonly waitDelaySeconds?: number;
    readonly intervalMs?: number;
    readonly delayMs?: number;
  } | null;
  readonly events?: readonly OrderEvent[];
  readonly products?: readonly CatalogProduct[];
  readonly locations?: readonly string[];
}

interface DisplayNotification {
  readonly id: string;
  readonly location: string;
  readonly productName: string;
  readonly productSlug: string | null;
  readonly thumbnail: string;
  readonly timeAgo: string;
  readonly price?: number;
}

// All major Thanas across Bangladesh paired with District ([Thana], [District])
const BANGLADESH_THANAS = [
  // Dhaka Division
  'Uttara, Dhaka',
  'Dhanmondi, Dhaka',
  'Gulshan, Dhaka',
  'Banani, Dhaka',
  'Mirpur, Dhaka',
  'Mohammadpur, Dhaka',
  'Bashundhara R/A, Dhaka',
  'Badda, Dhaka',
  'Khilgaon, Dhaka',
  'Motijheel, Dhaka',
  'Wari, Dhaka',
  'Baridhara, Dhaka',
  'Lalbagh, Dhaka',
  'Tejgaon, Dhaka',
  'Ramna, Dhaka',
  'Savar, Dhaka',
  'Keraniganj, Dhaka',
  'Dhamrai, Dhaka',
  'Tongi, Gazipur',
  'Gazipur Sadar, Gazipur',
  'Kaliakair, Gazipur',
  'Sreepur, Gazipur',
  'Narayanganj Sadar, Narayanganj',
  'Sonargaon, Narayanganj',
  'Rupganj, Narayanganj',
  'Araihazar, Narayanganj',
  'Narsingdi Sadar, Narsingdi',
  'Shibpur, Narsingdi',
  'Raipura, Narsingdi',
  'Manikganj Sadar, Manikganj',
  'Singair, Manikganj',
  'Munshiganj Sadar, Munshiganj',
  'Sreenagar, Munshiganj',
  'Tangail Sadar, Tangail',
  'Mirzapur, Tangail',
  'Madhupur, Tangail',
  'Faridpur Sadar, Faridpur',
  'Madaripur Sadar, Madaripur',
  'Gopalganj Sadar, Gopalganj',
  'Rajbari Sadar, Rajbari',
  'Shariatpur Sadar, Shariatpur',
  'Kishoreganj Sadar, Kishoreganj',
  'Bhairab, Kishoreganj',

  // Chattogram Division
  'Panchlaish, Chattogram',
  'Kotwali, Chattogram',
  'Agrabad, Chattogram',
  'Halishahar, Chattogram',
  'Khulshi, Chattogram',
  'Bakalia, Chattogram',
  'Double Mooring, Chattogram',
  'Patenga, Chattogram',
  'Hathazari, Chattogram',
  'Sitakunda, Chattogram',
  'Raozan, Chattogram',
  'Patiya, Chattogram',
  "Cox's Bazar Sadar, Cox's Bazar",
  'Teknaf, Cox\'s Bazar',
  'Ramu, Cox\'s Bazar',
  'Cumilla Adarsha Sadar, Cumilla',
  'Laksam, Cumilla',
  'Daudkandi, Cumilla',
  'Feni Sadar, Feni',
  'Daganbhuiyan, Feni',
  'Noakhali Sadar, Noakhali',
  'Begumganj, Noakhali',
  'Brahmanbaria Sadar, Brahmanbaria',
  'Chandpur Sadar, Chandpur',
  'Lakshmipur Sadar, Lakshmipur',
  'Rangamati Sadar, Rangamati',
  'Bandarban Sadar, Bandarban',
  'Khagrachhari Sadar, Khagrachhari',

  // Rajshahi Division
  'Boalia, Rajshahi',
  'Motihar, Rajshahi',
  'Rajpara, Rajshahi',
  'Shah Makhdum, Rajshahi',
  'Paba, Rajshahi',
  'Bogura Sadar, Bogura',
  'Sherpur, Bogura',
  'Pabna Sadar, Pabna',
  'Ishwardi, Pabna',
  'Sirajganj Sadar, Sirajganj',
  'Naogaon Sadar, Naogaon',
  'Natore Sadar, Natore',
  'Chapainawabganj Sadar, Chapainawabganj',
  'Joypurhat Sadar, Joypurhat',

  // Khulna Division
  'Sonadanga, Khulna',
  'Khalishpur, Khulna',
  'Daulatpur, Khulna',
  'Kotwali, Khulna',
  'Rupsha, Khulna',
  'Jashore Sadar, Jashore',
  'Jhikargachha, Jashore',
  'Kushtia Sadar, Kushtia',
  'Satkhira Sadar, Satkhira',
  'Bagerhat Sadar, Bagerhat',
  'Jhenaidah Sadar, Jhenaidah',
  'Chuadanga Sadar, Chuadanga',
  'Magura Sadar, Magura',
  'Meherpur Sadar, Meherpur',
  'Narail Sadar, Narail',

  // Sylhet Division
  'Kotwali, Sylhet',
  'Shah Paran, Sylhet',
  'Jalalabad, Sylhet',
  'Beanibazar, Sylhet',
  'Golapganj, Sylhet',
  'Sreemangal, Moulvibazar',
  'Moulvibazar Sadar, Moulvibazar',
  'Habiganj Sadar, Habiganj',
  'Sunamganj Sadar, Sunamganj',

  // Barishal Division
  'Kotwali, Barishal',
  'Barishal Sadar, Barishal',
  'Bhola Sadar, Bhola',
  'Patuakhali Sadar, Patuakhali',
  'Pirojpur Sadar, Pirojpur',
  'Jhalokati Sadar, Jhalokati',
  'Barguna Sadar, Barguna',

  // Rangpur Division
  'Kotwali, Rangpur',
  'Rangpur Sadar, Rangpur',
  'Dinajpur Sadar, Dinajpur',
  'Saidpur, Nilphamari',
  'Nilphamari Sadar, Nilphamari',
  'Gaibandha Sadar, Gaibandha',
  'Kurigram Sadar, Kurigram',
  'Lalmonirhat Sadar, Lalmonirhat',
  'Thakurgaon Sadar, Thakurgaon',
  'Panchagarh Sadar, Panchagarh',

  // Mymensingh Division
  'Kotwali, Mymensingh',
  'Mymensingh Sadar, Mymensingh',
  'Muktagachha, Mymensingh',
  'Jamalpur Sadar, Jamalpur',
  'Sherpur Sadar, Sherpur',
  'Netrokona Sadar, Netrokona',
] as const;

// Verified Real Denimisia catalog products with live CDN images for immediate load
const INITIAL_PRODUCTS: readonly CatalogProduct[] = [
  {
    name: 'Winterborn Denim Jacket || 4010',
    slug: 'winterborn-denim-jacket-4010',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/6d75738d-ee55-4376-8ee8-f15c957c8ea2.jpeg',
    price: 1499,
  },
  {
    name: 'Merry Cherry Denim || 002',
    slug: 'merry-cherry-denim',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/31289525-4358-4d9f-af2f-140343151257.png',
    price: 1599,
  },
  {
    name: 'Onyx Mist Denim || 004',
    slug: 'onyx-mist-denim-004',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/a17e3b4f-d3ce-42b3-b586-577e3b845c42.png',
    price: 999,
  },
  {
    name: 'Smoke Form Denim || 2121',
    slug: 'smoke-form-denim-2121',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/56087de0-d633-4818-96db-c38057fa54cf.png',
    price: 899,
  },
  {
    name: 'TwinRise Denim || 017',
    slug: 'twinrise-denim-017',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/18637fb8-76bd-48d0-9da8-faa937043cce.png',
    price: 1599,
  },
  {
    name: 'Autumn Cherry Denim || 003',
    slug: 'autumn-cherry-denim-002',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/a8cd60c4-f38d-45bc-9b37-60f622acee6b.webp',
    price: 1580,
  },
  {
    name: 'Broken Theory Denim || 21035',
    slug: 'broken-theory-denim-21035',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/f69547d5-b444-44c4-b2ba-8a39d2ce9e96.png',
    price: 1599,
  },
  {
    name: 'Denimisia Trafaluc Denim || 21003',
    slug: 'denimisia-trafaluc-denim-21003',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/3b58deef-546e-4bef-9276-87ca3378e2f7.jpeg',
    price: 999,
  },
  {
    name: "Signature Chic Wide Leg Jean's || 21001",
    slug: 'signature-chic-wide-leg-baggy-denim-21001',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/04afc1ff-2a79-41ef-95ea-cfa32b676e25.jpeg',
    price: 999,
  },
  {
    name: 'Mellow Barrel Denim || 91002',
    slug: 'mellow-barrel-denim-91002',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/00f642f0-0f21-449c-bede-8631a1138042.jpeg',
    price: 850,
  },
  {
    name: 'Butter Bow Denim || 21032',
    slug: 'butter-bow-denim-21032',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/3aecdc53-8d9b-437a-b2f7-beac3abfb583.jpeg',
    price: 999,
  },
  {
    name: 'Cupid Cowgirl Denim || 10014',
    slug: 'cupid-cowgirl-denim-10014',
    thumbnail: 'https://pub-8fd9fc20a2834533934345af65d2a992.r2.dev/products/a8e7d552-d521-424c-ad6d-e335c2d78ac2.jpeg',
    price: 1050,
  },
];

const SUPPRESS_ROUTES = ['/checkout', '/login', '/register'];
const INITIAL_DELAY_MS = 1000;         // Starts exactly 1 second after opening
const VISIBLE_DURATION_MS = 4000;      // Visible for 4 seconds
const WAIT_BETWEEN_MS = 5000;          // 5 seconds wait after showing one before showing next!

function getTimeAgoString(idx: number): string {
  const times = ['4 min ago', '12 min ago', '18 min ago', '25 min ago', '34 min ago', '48 min ago', '1 hour ago'];
  return times[idx % times.length] ?? '15 min ago';
}

function cleanProductName(name: string): string {
  if (!name) return '';
  return name.replace(/\s*\|\|\s*\d+/g, '').trim() || name;
}

export function RecentOrderPopup() {
  const pathname = usePathname() || '/';
  const isSuppressed = SUPPRESS_ROUTES.some((prefix) => pathname.startsWith(prefix));

  const [remoteProducts, setRemoteProducts] = useState<CatalogProduct[]>([]);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [isEnabled, setIsEnabled] = useState(true);
  const [visibleDurationMs, setVisibleDurationMs] = useState(5000);
  const [initialDelayMs, setInitialDelayMs] = useState(8000);
  const [waitBetweenMs, setWaitBetweenMs] = useState(25000);        // delay before next popup default
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isShowing, setIsShowing] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState<{
    name: string;
    slug: string;
    price: number;
    image: string;
  } | null>(null);

  // Check manual dismissal
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && sessionStorage.getItem('denimisia:recent-order-dismissed') === '1') {
        setDismissed(true);
      }
    } catch {}
  }, []);

  // Fetch live products & recent locations in parallel
  useEffect(() => {
    if (isSuppressed || dismissed) return;
    let active = true;

    // 1. Fetch recent locations / orders config (already excludes One of One products)
    fetch(`${API_URL}/orders/recent-locations`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !json) return;
        const payload = (json.data ?? json) as RecentOrderApiResponse;
        if (payload?.enabled === false || payload?.config?.enabled === false) {
          setIsEnabled(false);
          return;
        }
        if (payload?.config) {
          if (typeof payload.config.visibleDurationSeconds === 'number' && payload.config.visibleDurationSeconds > 0) {
            setVisibleDurationMs(payload.config.visibleDurationSeconds * 1000);
          }
          const resolvedInitialDelay =
            typeof payload.config.delayMs === 'number' && payload.config.delayMs > 0
              ? payload.config.delayMs
              : typeof payload.config.waitDelaySeconds === 'number' && payload.config.waitDelaySeconds > 0
                ? payload.config.waitDelaySeconds * 1000
                : 8000;
          setInitialDelayMs(resolvedInitialDelay);

          const resolvedWaitBetween =
            typeof payload.config.intervalMs === 'number' && payload.config.intervalMs > 0
              ? payload.config.intervalMs
              : typeof payload.config.waitDelaySeconds === 'number' && payload.config.waitDelaySeconds > 0
                ? payload.config.waitDelaySeconds * 1000
                : 25000;
          setWaitBetweenMs(resolvedWaitBetween);
        }
        if (Array.isArray(payload?.products) && payload.products.length > 0) {
          setRemoteProducts(
            (payload.products as Array<CatalogProduct & { isOneOfOne?: boolean }>).filter(
              (p) => !p.isOneOfOne
            )
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setConfigLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [isSuppressed, dismissed]);

  // Build notifications list
  const playlist = useMemo<DisplayNotification[]>(() => {
    const list: DisplayNotification[] = [];
    const sourceProducts = remoteProducts.length > 0 ? remoteProducts : INITIAL_PRODUCTS;

    // Interleave products with all Bangladesh Thanas & Districts
    for (let i = 0; i < Math.max(sourceProducts.length, BANGLADESH_THANAS.length); i++) {
      const prod = sourceProducts[i % sourceProducts.length];
      const loc = BANGLADESH_THANAS[i % BANGLADESH_THANAS.length];
      if (!prod || !loc) continue;

      // Extract verified real thumbnail
      const thumb = prod.thumbnail || INITIAL_PRODUCTS[i % INITIAL_PRODUCTS.length]?.thumbnail;
      if (!thumb) continue;

      list.push({
        id: `pop-${i}-${prod.slug}`,
        location: loc,
        productName: prod.name,
        productSlug: prod.slug,
        thumbnail: thumb,
        price: typeof prod.price === 'number' ? prod.price : Number(prod.price) || 999,
        timeAgo: getTimeAgoString(i),
      });
    }

    return list;
  }, [remoteProducts]);

// Timing: 1s initial delay -> stay visible for visibleDurationMs -> wait waitBetweenMs -> show next
  const displayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const waitTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Randomize initial start index on mount so no two visitors ever start at the same location
  useEffect(() => {
    if (playlist.length > 0) {
      setCurrentIndex(Math.floor(Math.random() * playlist.length));
    }
  }, [playlist.length]);

  useEffect(() => {
    if (!configLoaded || isSuppressed || dismissed || !isEnabled || playlist.length === 0) {
      setIsShowing(false);
      return;
    }

    let isMounted = true;

    const showNotification = () => {
      if (!isMounted) return;
      setIsShowing(true);

      // Keep visible for visibleDurationMs (default 3s or admin configured)
      displayTimerRef.current = setTimeout(() => {
        if (!isMounted) return;
        setIsShowing(false); // Smooth slide out

        // Wait waitBetweenMs before showing next (default 20s or admin configured)
        waitTimerRef.current = setTimeout(() => {
          if (!isMounted) return;
          // Jump to a different random index so each popup is distinct, random and varied
          setCurrentIndex((prev) => {
            if (playlist.length <= 1) return 0;
            const jump = 1 + Math.floor(Math.random() * (playlist.length - 1));
            return (prev + jump) % playlist.length;
          });
          showNotification();
        }, waitBetweenMs);
      }, visibleDurationMs);
    };

    // Wait admin-configured initial delay before showing first popup
    const initialTimer = setTimeout(() => {
      if (!isMounted) return;
      setCurrentIndex(Math.floor(Math.random() * playlist.length));
      showNotification();
    }, initialDelayMs);

    return () => {
      isMounted = false;
      clearTimeout(initialTimer);
      if (displayTimerRef.current) clearTimeout(displayTimerRef.current);
      if (waitTimerRef.current) clearTimeout(waitTimerRef.current);
    };
  }, [configLoaded, isSuppressed, dismissed, isEnabled, playlist.length, visibleDurationMs, initialDelayMs, waitBetweenMs]);

  const handleDismiss = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    e?.preventDefault();
    setDismissed(true);
    setIsShowing(false);
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('denimisia:recent-order-dismissed', '1');
      }
    } catch {}
  };

  if (isSuppressed || dismissed || !isEnabled || playlist.length === 0) {
    return null;
  }

  const current = playlist[currentIndex % playlist.length];
  if (!current) return null;

  const displayName = cleanProductName(current.productName);

  return (
    <>
      <aside
        aria-live="polite"
        className={`fixed bottom-4 left-4 z-50 w-[305px] max-w-[calc(100vw-32px)] transition-all duration-500 ease-out md:bottom-6 md:left-6 ${
          isShowing
            ? 'translate-x-0 opacity-100 scale-100 pointer-events-auto'
            : '-translate-x-4 opacity-0 scale-95 pointer-events-none'
        }`}
      >
        <div className="relative flex items-stretch gap-3 rounded-2xl border border-gray-100 bg-white p-3 shadow-[0_12px_36px_rgba(0,0,0,0.14)]">
          {/* Left: Portrait Product Image Thumbnail with generous height */}
          <Link
            href={`/products/${current.productSlug || ''}`}
            className="relative h-[96px] w-[72px] shrink-0 overflow-hidden rounded-xl border border-gray-100 bg-gray-50"
            title={displayName}
          >
            <img
              src={current.thumbnail}
              alt={displayName}
              className="h-full w-full object-cover object-top transition-transform duration-300 hover:scale-105"
              loading="eager"
            />
          </Link>

          {/* Right: Content with generous height and zero vertical clipping */}
          <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
            {/* Top Line: SALE badge + Close Button */}
            <div className="flex items-center justify-between">
              <span className="rounded bg-[#e91e63] px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white leading-none">
                SALE
              </span>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Close notification"
                className="text-gray-400 transition-colors hover:text-gray-800 p-0.5 -mr-1"
              >
                <X size={14} strokeWidth={2.4} />
              </button>
            </div>

            {/* Product Name (Clean, single-line, comfortable line-height) */}
            <Link
              href={`/products/${current.productSlug || ''}`}
              className="block truncate text-[12px] font-semibold text-gray-900 leading-normal transition-colors hover:text-[#e91e63]"
              title={displayName}
            >
              {displayName}
            </Link>

            {/* Bottom Line: Social proof metadata + Interactive Eye Icon */}
            <div className="flex items-end justify-between">
              <div className="text-[10px] leading-tight space-y-0.5">
                <p className="text-gray-500 font-normal">Someone purchased</p>
                <p className="text-gray-400 font-normal">{current.timeAgo}</p>
                <p className="text-gray-900 font-semibold truncate max-w-[150px]" title={`From ${current.location}`}>
                  From {current.location}
                </p>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (current.productSlug) {
                    setQuickViewProduct({
                      name: current.productName || displayName,
                      slug: current.productSlug,
                      price: typeof current.price === 'number' ? current.price : 999,
                      image: current.thumbnail,
                    });
                  }
                }}
                aria-label="Quick view product"
                className="group/eye flex h-7 w-7 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-900 transition-all cursor-pointer -mr-1 -mb-1"
                title="Quick view product"
              >
                <Eye size={15} strokeWidth={2} className="transition-transform group-hover/eye:scale-110" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {quickViewProduct && (
        <ProductQuickView
          product={quickViewProduct}
          related={[]}
          onClose={() => setQuickViewProduct(null)}
        />
      )}
    </>
  );
}
