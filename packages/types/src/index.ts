// ─── Image variants (shared with apps/api + storefront) ─────────────────────
//
// SERVER (apps/api/.../uploads.service.ts) reads IMAGE_VARIANTS to know what
// sizes to generate from each upload, then builds R2 keys as
// `<original-basename>-<variantName>.webp`.
//
// CLIENT (apps/web/lib/image.ts) reads IMAGE_VARIANT_NAMES + the same naming
// convention to synthesize variant URLs at render time. Widths are
// server-only; clients just request by name.
//
// Adding a variant: append here, all consumers pick it up via TypeScript.
// Removing/renaming: pre-existing variant files in R2 keep their old URLs;
// storefronts will 404 them and fall back to the original via
// <ImageWithFallback>.

export const IMAGE_VARIANTS = {
  // Catalog thumbnails (mini lists, search results). 240px width covers
  // ~120px display at 2x DPR.
  thumb: { width: 240, quality: 70 },
  // Storefront product cards. ~360px on a 1440px desktop, 50vw on phones.
  // 480w hits both at >=1x.
  card: { width: 480, quality: 80 },
  // Product detail main image. ~720px desktop, 100vw phones. 1024w covers
  // desktop 1x and phone 2x without over-fetching.
  hero: { width: 1024, quality: 82 },
} as const;

export type ImageVariantName = keyof typeof IMAGE_VARIANTS;

export const IMAGE_VARIANT_NAMES: readonly ImageVariantName[] = Object.keys(
  IMAGE_VARIANTS,
) as ImageVariantName[];

// ─── Product Types ───────────────────────────────────────────────────────────

export interface ProductVariant {
  id: string;
  sku: string;
  size: string;
  color: string;
  colorHex?: string | null;
  material?: string | null;
  stock: number;
  price: string | null;
  images: string[];
  isPreorder?: boolean;
  preorderLimit?: number | null;
  preorderCount?: number;
  preorderDispatchWindow?: string | null;
  preorderDepositPct?: number | null;
}

export interface ProductColorMedia {
  id?: string;
  productId?: string;
  color: string;
  colorHex?: string | null;
  coverImage?: string | null;
  images: string[];
  sortOrder?: number;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string;
  price: string;
  compareAtPrice: string | null;
  images: string[];
  tags: string[];
  isFeatured?: boolean;
  isTrending?: boolean;
  isNewArrival?: boolean;
  showStarBadge?: boolean;
  isOneOfOne?: boolean;
  featuredColor?: string | null;
  lowStockThreshold?: number | null;
  modelInfo?: string | null;
  colorMedia?: ProductColorMedia[];
  minPrice?: number;
  maxPrice?: number;
  hasVariablePricing?: boolean;
  totalStock?: number;
  hasPreorder?: boolean;
  effectiveLowStockThreshold?: number;
  isHotSeller?: boolean;
  hotSellerBadgeText?: string;
  hotMeterLevel?: 'TRENDING' | 'POPULAR' | null;
  suppressSalesBadge?: boolean;
  category: { id?: string; name: string; slug: string };
  variants: ProductVariant[];
}

export interface ProductListResponse {
  products: Product[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ─── Category Types ──────────────────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  children?: Category[];
}

// ─── Collection Types ────────────────────────────────────────────────────────

export interface Collection {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image: string | null;
}

// ─── User Types ──────────────────────────────────────────────────────────────

export type UserRole = 'CUSTOMER' | 'MANAGER' | 'SUPPORT_STAFF' | 'ADMIN' | 'SUPER_ADMIN';

export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: UserRole;
}

// ─── Address Types ───────────────────────────────────────────────────────────

export interface Address {
  id: string;
  userId: string;
  label: string;
  firstName: string;
  lastName: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone: string | null;
  isDefault: boolean;
}

// ─── Order Types ─────────────────────────────────────────────────────────────

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'RETURNED'
  | 'REFUNDED'
  | 'PAYMENT_FAILED';

export interface OrderItem {
  id: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPrice: string;
  product: { name: string; slug: string; images: string[] };
}

export interface Order {
  id: string;
  userId: string;
  status: OrderStatus;
  total: string;
  items: OrderItem[];
  createdAt: string;
}

// ─── Review Types ────────────────────────────────────────────────────────────

export interface Review {
  id: string;
  userId: string;
  productId: string;
  rating: number;
  title: string | null;
  body: string;
  images: string[];
  isVerified: boolean;
  helpfulCount: number;
  user: { firstName: string; lastName: string };
  createdAt: string;
}

export interface SocialReview {
  id: string;
  productId: string | null;
  platform: 'FACEBOOK' | 'INSTAGRAM';
  authorName: string;
  authorHandle: string | null;
  rating: number;
  body: string;
  sourceUrl: string;
  sourceDate: string | null;
  mediaUrls: string[];
  permissionGranted: boolean;
  orderNumber: string | null;
  isVerifiedPurchase: boolean;
  isApproved: boolean;
  createdAt: string;
}

export interface StorePublicSettings {
  freeShippingThreshold: number;
  dhakaShippingCost: number;
  outsideDhakaShippingCost: number;
  returnWindowDays: number;
  supportPhone: string;
  supportEmail: string;
  lowStockThreshold: number;
  hotSellerConfig: {
    windowDays: number;
    minUnits: number;
    minOrders: number;
    excludeCancelled: boolean;
    excludeRefunded: boolean;
  };
  hotMeterConfig: {
    enabled: boolean;
    windowDays: number;
    minDataUnits: number;
    popularUnits: number;
    trendingUnits: number;
  };
  recentOrderPopupConfig: {
    enabled: boolean;
    delayMs: number;
    intervalMs: number;
    maxPerSession: number;
    demoMode: boolean;
    demoLocations: string[];
    visibleDurationSeconds?: number;
    waitDelaySeconds?: number;
  };
  affiliateConfig: {
    enabled: boolean;
    defaultCommissionPct: number;
    attributionWindowDays: number;
    minPayoutBdt: number;
    payoutSchedule: string;
    payoutMethods: string[];
  };
}

export type AffiliateStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAUSED';
export type AffiliateCommissionStatus =
  | 'PENDING'
  | 'AVAILABLE'
  | 'PAID'
  | 'VOIDED';

export interface AffiliateDashboardResponse {
  partner: {
    id: string;
    name: string;
    referralCode: string;
    status: AffiliateStatus;
    commissionRate: number;
    payoutMethod: string | null;
    payoutAccount: string | null;
    createdAt: string;
  };
  summary: {
    pendingBalance: number;
    availableBalance: number;
    paidTotal: number;
    voidedTotal: number;
    adjustmentsTotal: number;
    totalOrders: number;
  };
  coupons: Array<{
    id: string;
    discount: {
      code: string;
      type: string;
      value: number;
      isActive: boolean;
      expiresAt: string | null;
    };
  }>;
  commissions: Array<{
    id: string;
    orderNumber: string;
    attributionType: 'COUPON' | 'LINK';
    orderSubtotal: number;
    commissionAmount: number;
    status: AffiliateCommissionStatus;
    matureAt: string;
    createdAt: string;
  }>;
}

// ─── API Response ────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  meta?: {
    total: number;
    page: number;
    limit: number;
  };
}
