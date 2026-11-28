/**
 * Typed API client for the storefront-ordering admin endpoints.
 *
 * Mirrors the controller at apps/api/src/modules/storefront-ordering/
 * storefront-ordering.controller.ts. Three surfaces are independent:
 *   - 'shop'           → isActive = true
 *   - 'new-arrivals'   → isActive = true AND isNewArrival = true
 *   - 'best-sellers'   → isActive = true AND isFeatured = true
 *
 * The order returned by `listForSurface` (and `moveProduct`) is the
 * authoritative ordering, including preserved/ineligible rows. The UI does
 * not invent a separate client-side ordering model.
 */
import { adminFetch } from './api';

export const STOREFRONT_SURFACES = [
  'shop',
  'new-arrivals',
  'best-sellers',
  'trending',
  'one-of-one',
  'pre-order',
] as const;

export type StorefrontSurface = (typeof STOREFRONT_SURFACES)[number] | string;

export interface StorefrontSurfaceInfo {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly sectionType?: string;
  readonly sectionId?: string;
  readonly isCore?: boolean;
}

export const DEFAULT_SURFACES: readonly StorefrontSurfaceInfo[] = [
  {
    key: 'shop',
    label: 'Shop',
    description:
      'All catalogue products (excluding Pre-Order and One of One pieces) are automatically available on the Shop surface. Set priority numbers below to arrange their sequence from top to bottom.',
    isCore: true,
  },
  {
    key: 'new-arrivals',
    label: 'New Arrivals',
    description:
      'Manual ordering for the New Arrivals surface. Products are displayed in this exact sequence from top to bottom.',
    isCore: true,
  },
  {
    key: 'best-sellers',
    label: 'Best Sellers',
    description:
      'Manual ordering for the Best Sellers surface. Products are displayed in this exact sequence from top to bottom.',
    isCore: true,
  },
  {
    key: 'trending',
    label: 'Trending',
    description:
      'Manual ordering for the Trending surface. Products are displayed in this exact sequence from top to bottom.',
    isCore: true,
  },
  {
    key: 'one-of-one',
    label: 'One of One',
    description:
      'Manual ordering for the One of One surface. Products are displayed in this exact sequence from top to bottom.',
    isCore: true,
  },
  {
    key: 'pre-order',
    label: 'Pre-Order',
    description:
      'Manual ordering for the Pre-Order surface. Products are displayed in this exact sequence from top to bottom.',
    isCore: true,
  },
];

export async function listSurfaces(token?: string): Promise<StorefrontSurfaceInfo[]> {
  try {
    const res = await fetch('/api/storefront-ordering/surfaces', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) return data;
    }
  } catch {}
  return [...DEFAULT_SURFACES];
}

export function isStorefrontSurface(value: string): value is StorefrontSurface {
  return (STOREFRONT_SURFACES as readonly string[]).includes(value);
}

export interface StorefrontOrderingEntry {
  readonly productId: string;
  readonly position: number;
  readonly currentlyEligible: boolean;
  readonly product: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly thumbnail: string | null;
    readonly isActive: boolean;
    readonly isNewArrival: boolean;
    readonly isFeatured: boolean;
  };
}

export interface EligibleProduct {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly thumbnail: string | null;
  readonly isActive: boolean;
  readonly isNewArrival: boolean;
  readonly isFeatured: boolean;
  readonly alreadyOnSurface: boolean;
}

export async function listForSurface(
  surface: StorefrontSurface,
  token?: string,
): Promise<StorefrontOrderingEntry[]> {
  try {
    const res = await fetch(`/api/storefront-ordering?surface=${surface}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch {}
  return adminFetch<StorefrontOrderingEntry[]>(
    `/admin/storefront-ordering/${surface}`,
    token,
  );
}

export async function reorderProducts(
  surface: StorefrontSurface,
  orderedProductIds: string[],
  token?: string,
): Promise<StorefrontOrderingEntry[]> {
  try {
    const res = await fetch(`/api/storefront-ordering`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ surface, orderedProductIds }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch {}
  return adminFetch<StorefrontOrderingEntry[]>(
    `/admin/storefront-ordering/${surface}/reorder`,
    token,
    {
      method: 'PATCH',
      body: JSON.stringify({ orderedProductIds }),
    },
  );
}

export async function listEligible(
  surface: StorefrontSurface,
  params: { search?: string; limit?: number } = {},
  token?: string,
): Promise<EligibleProduct[]> {
  const qs = new URLSearchParams();
  qs.set('surface', surface);
  if (params.search) qs.set('search', params.search);
  if (params.limit) qs.set('limit', String(params.limit));

  try {
    const res = await fetch(`/api/storefront-ordering/eligible?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch {}

  const fallbackQs = new URLSearchParams();
  if (params.search) fallbackQs.set('search', params.search);
  if (params.limit) fallbackQs.set('limit', String(params.limit));
  const suffix = fallbackQs.toString() ? `?${fallbackQs.toString()}` : '';
  return adminFetch<EligibleProduct[]>(
    `/admin/storefront-ordering/${surface}/eligible${suffix}`,
    token,
  );
}

export async function addProduct(
  surface: StorefrontSurface,
  productId: string,
  token?: string,
): Promise<StorefrontOrderingEntry> {
  try {
    const res = await fetch(`/api/storefront-ordering`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ surface, productId }),
    });
    if (res.ok) {
      const list = await listForSurface(surface, token);
      const found = list.find((e) => e.productId === productId);
      if (found) return found;
    }
  } catch {}
  return adminFetch<StorefrontOrderingEntry>(
    `/admin/storefront-ordering/${surface}/products`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ productId }),
    },
  );
}

export async function moveProduct(
  surface: StorefrontSurface,
  productId: string,
  direction: 'up' | 'down',
  token?: string,
): Promise<StorefrontOrderingEntry[]> {
  try {
    const list = await listForSurface(surface, token);
    const idx = list.findIndex((e) => e.productId === productId);
    if (idx !== -1) {
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx >= 0 && targetIdx < list.length) {
        const nextList = [...list];
        const temp = nextList[idx]!;
        nextList[idx] = nextList[targetIdx]!;
        nextList[targetIdx] = temp;
        const reordered = await reorderProducts(
          surface,
          nextList.map((e) => e.productId),
          token,
        );
        if (Array.isArray(reordered) && reordered.length > 0) {
          return reordered;
        }
      } else {
        return list;
      }
    }
  } catch {}
  return adminFetch<StorefrontOrderingEntry[]>(
    `/admin/storefront-ordering/${surface}/products/${productId}/move`,
    token,
    {
      method: 'PATCH',
      body: JSON.stringify({ direction }),
    },
  );
}

export async function removeProduct(
  surface: StorefrontSurface,
  productId: string,
  token?: string,
): Promise<{ surface: string; removed: true }> {
  try {
    const res = await fetch(
      `/api/storefront-ordering?surface=${surface}&productId=${productId}`,
      {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (res.ok) {
      return { surface, removed: true };
    }
  } catch {}
  return adminFetch<{ surface: string; removed: true }>(
    `/admin/storefront-ordering/${surface}/products/${productId}`,
    token,
    {
      method: 'DELETE',
    },
  );
}
