import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Stable sort of a list of size labels into the order customers expect to see.
 *   - All-numeric input  → ascending numeric order ("26","28","30","32","34")
 *   - Mixed or alpha     → preserve input order (no surprising alphabetisation
 *                          of "XS","S","M" etc., which are not lexicographic)
 * De-duplicates by first occurrence so callers don't need to pre-Set the array.
 */
export function sortSizesAscending<T extends string>(sizes: readonly T[]): T[] {
  // Deprecated: use sortApparelSizes for apparel-specific ordering.

  const seen = new Set<T>();
  const deduped: T[] = [];
  for (const s of sizes) {
    if (!seen.has(s)) {
      seen.add(s);
      deduped.push(s);
    }
  }

  const allNumeric = deduped.every((s) => /^\d+(\.\d+)?$/.test(s));
  if (allNumeric) {
    return [...deduped].sort((a, b) => Number(a) - Number(b)) as T[];
  }
  return deduped;
}
/**
 * Sort size labels for apparel. Numeric sizes are sorted ascending.
 * Known alphabetic sizes (XS, S, M, L, XL, XXL, XXXL, etc.) are sorted
 * according to the canonical order defined in `APPAREL_ORDER`. Unknown
 * non‑numeric, non‑apparel sizes retain their original insertion order.
 *
 * The function also de‑duplicates, preserving the first occurrence of each
 * size.
 */
export function sortApparelSizes<T extends string>(sizes: readonly T[]): T[] {
  const seen = new Set<T>();
  const deduped: T[] = [];
  for (const s of sizes) {
    if (!seen.has(s)) {
      seen.add(s);
      deduped.push(s);
    }
  }

  // Partition sizes
  const numeric: T[] = [];
  const apparel: T[] = [];
  const unknown: T[] = [];

  const APPAREL_ORDER = [
    'XS',
    'S',
    'M',
    'L',
    'XL',
    'XXL',
    'XXXL',
    'XXXXL',
  ];

  for (const s of deduped) {
    if (/^\d+(\.\d+)?$/.test(s)) {
      numeric.push(s);
    } else if (APPAREL_ORDER.includes(s as any)) {
      apparel.push(s);
    } else {
      unknown.push(s);
    }
  }

  // Sort numeric ascending
  numeric.sort((a, b) => Number(a) - Number(b));

  // Sort apparel according to defined order
  apparel.sort((a, b) => {
    const ia = APPAREL_ORDER.indexOf(a as any);
    const ib = APPAREL_ORDER.indexOf(b as any);
    return ia - ib;
  });

  // unknown retains original order (already in unknown array)
  return [...numeric, ...apparel, ...unknown];
}


function formatBdtNumber(amount: number): string {
  return new Intl.NumberFormat('en-BD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

// Default money format across the storefront: "BDT 1,099". Used on all
// listing / browse / marketing surfaces.
export function formatPrice(amount: number): string {
  return 'BDT ' + formatBdtNumber(amount);
}

// Taka-glyph form: "৳1,099". Used only in the on-site buying flow (cart,
// checkout) and the order-detail invoice, where the font renders ৳ reliably.
export function formatTaka(amount: number): string {
  return '৳' + formatBdtNumber(amount);
}

/**
 * Resolve the display price + the strikethrough comparison for a product
 * card / PDP. When the API returns an active campaign, the campaign's
 * finalPrice becomes the headline price and the original product price
 * becomes the strikethrough. Otherwise returns the raw price with no
 * comparison.
 *
 * Accepts both string (Prisma Decimal) and number price inputs so callers
 * can pass API rows directly.
 */
export function priceWithCampaign(input: {
  price: string | number;
  activeCampaign?: { finalPrice: number } | null;
}): { price: number; originalPrice?: number } {
  const base = typeof input.price === 'string' ? Number(input.price) : input.price;
  if (input.activeCampaign) {
    return { price: input.activeCampaign.finalPrice, originalPrice: base };
  }
  return { price: base };
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .trim();
}
