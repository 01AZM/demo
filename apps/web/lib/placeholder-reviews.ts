// MVP placeholder reviews. Deterministic selection keyed by productId so each
// product gets a stable set of reviews across renders.
export const ALWAYS_USE_PLACEHOLDER_REVIEWS = true;

export interface PlaceholderReview {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  isVerified: boolean;
  helpfulCount: number;
  user: { firstName: string; lastName: string };
  createdAt: string;
  overallFit: 'Small' | 'True to Size' | 'Large';
  color: string;
  size: string;
  images: string[];
}

interface ReviewSeed {
  rating: number;
  title: string | null;
  body: string;
  firstName: string;
  lastName: string;
  verified: boolean;
  helpful: number;
  daysAgo: number;
  overallFit?: 'Small' | 'True to Size' | 'Large';
  color?: string;
  size?: string;
  images?: string[];
}

// Realistic review pool — mixed ratings, diverse names, specific product
// details (fit, fabric, wash, wear history) so copy reads like real customers.
const REVIEW_POOL: readonly ReviewSeed[] = [
  {
    rating: 5,
    title: 'Finally, jeans that fit my actual body',
    body: "I'm 5'7\" with athletic thighs and a smaller waist — size 28 fits perfectly at the hip and the waist doesn't gap. The denim has a bit of structure but softens up after a wash. Third pair I've ordered.",
    firstName: 'Tasnim',
    lastName: 'Rahman',
    verified: true,
    helpful: 34,
    daysAgo: 12,
    overallFit: 'True to Size',
    color: 'Vintage Mid-Blue',
    size: '28',
    images: [],
  },
  {
    rating: 4,
    title: 'Great quality, runs slightly long',
    body: 'Fabric feels premium and the stitching is clean. Only knock is the inseam — I had to get them hemmed about 1.5 inches. Would still buy again. Colour held up after three washes with cold water.',
    firstName: 'Nusrat',
    lastName: 'Jahan',
    verified: true,
    helpful: 21,
    daysAgo: 28,
    overallFit: 'Large',
    color: 'Classic Stone Wash',
    size: '30',
    images: [],
  },
  {
    rating: 5,
    title: null,
    body: "Wore these on a 9-hour flight and they didn't feel stiff by the end. That alone earns 5 stars. Denim looks way more expensive than it is.",
    firstName: 'Sadia',
    lastName: 'Islam',
    verified: true,
    helpful: 18,
    daysAgo: 44,
    overallFit: 'True to Size',
    color: 'Deep Indigo',
    size: '28',
    images: [],
  },
  {
    rating: 3,
    title: 'Good jeans, sizing chart is off',
    body: 'Ordered my usual 28 and they were noticeably tight. Exchanged for a 29 and those fit fine. Love the shape once you get the right size — just size up if you are between.',
    firstName: 'Farzana',
    lastName: 'Akter',
    verified: true,
    helpful: 47,
    daysAgo: 9,
    overallFit: 'Small',
    color: 'Midnight Black',
    size: '28',
    images: [],
  },
  {
    rating: 5,
    title: 'Worth every taka',
    body: "Honestly the best denim I've bought from a Bangladeshi brand. The raw selvedge edge is a nice touch. Paired them with a kurti and sandals — looks sharp.",
    firstName: 'Anika',
    lastName: 'Tabassum',
    verified: true,
    helpful: 52,
    daysAgo: 3,
    overallFit: 'True to Size',
    color: 'Raw Indigo',
    size: '30',
    images: [],
  },
  {
    rating: 4,
    title: 'Soft, structured, and holds its shape',
    body: 'The denim has enough stretch to be comfortable through a long day but doesn\'t bag out at the knees. Only reason I\'m not giving 5 stars is because the tag is a bit scratchy — cut it out on day one.',
    firstName: 'Maliha',
    lastName: 'Chowdhury',
    verified: true,
    helpful: 15,
    daysAgo: 62,
    overallFit: 'True to Size',
    color: 'Soft Blue',
    size: '28',
    images: [],
  },
  {
    rating: 5,
    title: 'The wash is perfect',
    body: "Not too dark, not overly faded — the mid-indigo I was hoping for. I've owned them for two months now and the fade pattern is starting to come in naturally around the knees.",
    firstName: 'Sumaiya',
    lastName: 'Khan',
    verified: false,
    helpful: 9,
    daysAgo: 73,
    overallFit: 'True to Size',
    color: 'Mid-Indigo Fade',
    size: '28',
    images: [],
  },
  {
    rating: 4,
    title: null,
    body: "Delivery was faster than I expected. Jeans feel substantial — heavier than what I'm used to from fast fashion brands. Will need a second wash to see how they settle.",
    firstName: 'Ayesha',
    lastName: 'Siddique',
    verified: true,
    helpful: 6,
    daysAgo: 19,
    overallFit: 'True to Size',
    color: 'Vintage Wash',
    size: '30',
    images: [],
  },
  {
    rating: 5,
    title: 'Replaced my high-end jeans with these',
    body: "I've been loyal to expensive imported brands for years. These are about 80% of the feel at 30% of the cost. That's a win. High-rise fit is so flattering.",
    firstName: 'Tania',
    lastName: 'Ahmed',
    verified: true,
    helpful: 88,
    daysAgo: 55,
    overallFit: 'True to Size',
    color: 'Raw Selvedge',
    size: '28',
    images: [],
  },
  {
    rating: 3,
    title: 'Nice jeans but the pocket is shallow',
    body: "Fit is good, fabric quality is good — but the front pockets are small. My phone barely fits. Small gripe but worth mentioning if you actually use your pockets.",
    firstName: 'Nadia',
    lastName: 'Sultana',
    verified: true,
    helpful: 24,
    daysAgo: 38,
    overallFit: 'True to Size',
    color: 'Dark Navy',
    size: '30',
    images: [],
  },
  {
    rating: 5,
    title: 'Compliments every time I wear them',
    body: 'Got stopped twice at a cafe asking where I got these. The cut is flattering without being tight. They hit right at the ankle for me (5\'4") which is ideal.',
    firstName: 'Sharmin',
    lastName: 'Akter',
    verified: true,
    helpful: 31,
    daysAgo: 5,
    overallFit: 'True to Size',
    color: 'Light Washed Denim',
    size: '26',
    images: [],
  },
  {
    rating: 4,
    title: 'Impressed for a first-time buyer',
    body: "First order from Denimisia — not my last. Packaging was thoughtful, the jeans were folded not crumpled. Sizing ran true for me. Docked one star only because the brand is new and I want to see how they hold up at 6 months.",
    firstName: 'Jannatul',
    lastName: 'Ferdous',
    verified: true,
    helpful: 12,
    daysAgo: 87,
    overallFit: 'True to Size',
    color: 'Classic Indigo',
    size: '29',
    images: [],
  },
];

function hash(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) {
    h = (h * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function daysAgoToIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

// Deterministic: same productId always yields the same review set + order.
export function fallbackReviewsForProduct(productId: string): PlaceholderReview[] {
  const seed = hash(productId);
  const count = 6 + (seed % 3); // 6–8 reviews per product
  const start = seed % REVIEW_POOL.length;
  const picked: PlaceholderReview[] = [];
  for (let i = 0; i < count; i += 1) {
    const src = REVIEW_POOL[(start + i) % REVIEW_POOL.length]!;
    picked.push({
      id: `ph-${productId}-${i}`,
      rating: src.rating,
      title: src.title,
      body: src.body,
      isVerified: src.verified,
      helpfulCount: src.helpful,
      user: { firstName: src.firstName, lastName: src.lastName },
      createdAt: daysAgoToIso(src.daysAgo),
      overallFit: src.overallFit ?? (src.rating === 3 ? 'Small' : src.rating === 4 ? 'Large' : 'True to Size'),
      color: src.color ?? 'Classic Indigo',
      size: src.size ?? '30',
      images: src.images ?? [],
    });
  }
  return picked;
}

export function fallbackRatingBreakdown(
  reviews: PlaceholderReview[],
): { rating: number; _count: { rating: number } }[] {
  const counts = new Map<number, number>();
  for (const r of reviews) counts.set(r.rating, (counts.get(r.rating) ?? 0) + 1);
  return [5, 4, 3, 2, 1].map((rating) => ({
    rating,
    _count: { rating: counts.get(rating) ?? 0 },
  }));
}

export function shouldUsePlaceholderReviews(): boolean {
  return ALWAYS_USE_PLACEHOLDER_REVIEWS;
}
