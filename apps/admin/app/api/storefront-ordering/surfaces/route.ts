import { NextResponse } from 'next/server';
import { getAdminPool } from '@/lib/db';
import { auth, decodeJwt } from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function verifyAuth(req: Request): Promise<boolean> {
  try {
    const session = await auth();
    if (session?.user?.role) return true;
  } catch {}

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = decodeJwt(token);
    if (payload?.role) return true;
  }
  return false;
}

export interface StorefrontSurfaceInfo {
  key: string;
  label: string;
  description: string;
  sectionType?: string;
  sectionId?: string;
  isCore?: boolean;
}

export async function GET(req: Request) {
  const isAuthed = await verifyAuth(req);
  if (!isAuthed) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  const pool = getAdminPool();
  try {
    const res = await pool.query(
      `SELECT id, type, position, "isActive", config
       FROM "HomepageSectionInstance"
       WHERE "isActive" = true
       ORDER BY position ASC`,
    );

    const PRODUCT_CONTAINER_TYPES = new Set([
      'NEW_ARRIVALS',
      'BESTSELLERS',
      'TRENDING',
      'PRE_ORDER',
      'BUNDLE_DEALS',
      'CUSTOM_ROW',
    ]);

    const surfaces: StorefrontSurfaceInfo[] = [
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

    for (const s of res.rows) {
      const isProductContainer =
        PRODUCT_CONTAINER_TYPES.has(s.type) ||
        (s.type === 'EDITORIAL_BANNER' && Boolean((s.config as any)?.isPreorder));

      if (!isProductContainer) continue;

      const title = String((s.config as any)?.title || '').trim();
      const titleLower = title.toLowerCase();

      // Check if canonical surface already covers this section
      const isOneOfOne =
        s.id === 'cmwgct7rk02lxw7wmvqsouko1' || titleLower.includes('one of one');
      const isPreorder =
        s.id === 'seed-preorder-8af51129' ||
        s.type === 'PRE_ORDER' ||
        Boolean((s.config as any)?.isPreorder);
      const isNewArrivals =
        s.id === 'seed-new-arrivals' ||
        (s.type === 'NEW_ARRIVALS' && titleLower === 'new arrival');
      const isBestSellers =
        s.id === 'cmsbr06th04igwb3s6cpgxctr' ||
        (s.type === 'BESTSELLERS' && titleLower === 'best seller');
      const isTrending =
        s.id === 'cmtfrz44904emqgwzcvu9xff0' ||
        (s.type === 'TRENDING' &&
          (titleLower === 'trending' || titleLower === 'clearance offer'));

      if (isOneOfOne || isPreorder || isNewArrivals || isBestSellers || isTrending) {
        continue;
      }

      // Dynamic new tab for this CMS section!
      const label = title || s.type.replace(/_/g, ' ');
      surfaces.push({
        key: s.id,
        label,
        description: `Manual ordering for "${label}" section from CMS. Products are displayed in this exact sequence from top to bottom.`,
        sectionType: s.type,
        sectionId: s.id,
      });
    }

    return NextResponse.json(surfaces);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database error';
    return NextResponse.json({ message }, { status: 500 });
  }
}
