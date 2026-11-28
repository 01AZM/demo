import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InjectRedis } from '../redis/redis.decorator';
import Redis from 'ioredis';
import {
  CreateReviewDto,
  UpdateReviewDto,
  CreateSocialReviewDto,
  UpdateSocialReviewDto,
  AdminReviewScreenshotDto,
} from './reviews.dto';

@Injectable()
export class ReviewsService {
  // 30-day TTL for per-user "helpful" dedup
  private static readonly HELPFUL_TTL_SECONDS = 30 * 24 * 60 * 60;

  constructor(
    private prisma: PrismaService,
    @InjectRedis() private redis: Redis,
  ) {}

  async getProductReviews(productId: string, page = 1, limit = 10) {
    // Public listing: only APPROVED reviews. Pending + rejected reviews are
    // invisible to the storefront. Admin uses listAllReviews() for the
    // moderation queue. See @@index([productId, isApproved]) on schema for
    // the matching index.
    const where = { productId, isApproved: true };
    const skip = (page - 1) * limit;
    const [reviews, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          user: { select: { firstName: true, lastName: true } },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    const ratingBreakdown = await this.prisma.review.groupBy({
      by: ['rating'],
      where,
      _count: { rating: true },
    });

    return { reviews, total, page, limit, ratingBreakdown };
  }

  async createReview(userId: string, dto: CreateReviewDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
    });
    if (!product) throw new NotFoundException('Product not found');

    // Verify the user has purchased the product. Only DELIVERED counts —
    // SHIPPED is in-transit and can still be refused/returned. LR-001
    // amendment S8 hard-requires this gate: no purchase, no review. The
    // verified-buyer badge is preserved as `isVerified` for UI use, but
    // it's now always true (any review that exists must be from a buyer).
    //
    // Guest-checkout orders attach to the new account via the C2 flow
    // (verified email signup); only after that attach does the orderItem
    // match userId here, so guests can review their own purchases as
    // soon as they finish account creation.
    const hasPurchased = await this.prisma.orderItem.findFirst({
      where: {
        productId: dto.productId,
        order: { userId, status: 'DELIVERED' },
      },
    });
    if (!hasPurchased) {
      throw new ForbiddenException(
        'Only customers who have received this product can review it.',
      );
    }

    const existing = await this.prisma.review.findUnique({
      where: { userId_productId: { userId, productId: dto.productId } },
    });
    if (existing)
      throw new ConflictException('You have already reviewed this product');

    return this.prisma.review.create({
      data: {
        userId,
        productId: dto.productId,
        rating: dto.rating,
        title: dto.title,
        body: dto.body,
        images: dto.images ?? [],
        // Always true under S8 enforcement; kept on the row so the UI
        // can render a verified-buyer badge without a join.
        isVerified: true,
      },
      include: {
        user: { select: { firstName: true, lastName: true } },
      },
    });
  }

  async updateReview(userId: string, reviewId: string, dto: UpdateReviewDto) {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
    });
    if (!review) throw new NotFoundException('Review not found');
    if (review.userId !== userId)
      throw new ForbiddenException("Cannot edit another user's review");

    return this.prisma.review.update({
      where: { id: reviewId },
      data: {
        ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.body !== undefined ? { body: dto.body } : {}),
        ...(dto.images !== undefined ? { images: dto.images } : {}),
      },
    });
  }

  async deleteReview(userId: string, reviewId: string, isAdmin = false) {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
    });
    if (!review) throw new NotFoundException('Review not found');
    if (!isAdmin && review.userId !== userId)
      throw new ForbiddenException('Access denied');

    await this.prisma.review.delete({ where: { id: reviewId } });
  }

  async markHelpful(reviewId: string, userId: string) {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
    });
    if (!review) throw new NotFoundException('Review not found');

    // Per-user dedup via Redis: SET NX with 30-day TTL.
    // Schema has no ReviewHelpfulVote table yet — Redis is the simplest correct fix.
    const dedupKey = `review_helpful:${reviewId}:${userId}`;
    const result = await this.redis.set(
      dedupKey,
      '1',
      'EX',
      ReviewsService.HELPFUL_TTL_SECONDS,
      'NX',
    );
    if (result !== 'OK') {
      // Already voted; return current review without incrementing.
      return review;
    }

    return this.prisma.review.update({
      where: { id: reviewId },
      data: { helpfulCount: { increment: 1 } },
    });
  }

  // ─── Admin ────────────────────────────────────────────────────────────────────

  /**
   * Admin-scope review listing for moderation tooling.
   * ADMIN-ONLY: includes PII (user email). Never call from public endpoints.
   *
   * Optional `approved` filter targets the moderation queue:
   *   - undefined (default) -> all reviews regardless of status
   *   - false -> the pending queue (admin's working list)
   *   - true -> already-approved set (for audit / un-approve)
   */
  async getAllReviewsAdmin(
    page = 1,
    limit = 20,
    approved?: boolean,
    rating?: number,
  ) {
    const where: Record<string, unknown> = {
      ...(approved === undefined ? {} : { isApproved: approved }),
      ...(rating !== undefined ? { rating } : {}),
    };
    const skip = (page - 1) * limit;
    const [reviews, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          // ADMIN-ONLY: includes PII. Never call from public endpoints.
          user: { select: { email: true, firstName: true, lastName: true } },
          product: { select: { name: true, slug: true } },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    let stats:
      | { total: number; pending: number; approved: number; averageRating: number }
      | undefined;
    if (typeof this.prisma.review.aggregate === 'function') {
      const [allCount, pendingCount, approvedCount, agg] = await Promise.all([
        this.prisma.review.count(),
        this.prisma.review.count({ where: { isApproved: false } }),
        this.prisma.review.count({ where: { isApproved: true } }),
        this.prisma.review.aggregate({ _avg: { rating: true } }),
      ]);
      stats = {
        total: allCount,
        pending: pendingCount,
        approved: approvedCount,
        averageRating: Number(agg._avg.rating ?? 0),
      };
    }
    return stats
      ? { reviews, total, page, limit, stats }
      : { reviews, total, page, limit };
  }

  /**
   * Admin moderation: approve or un-approve a review. Approval is the
   * publish action; un-approval pulls a previously-public review back into
   * pending (use deleteReview to remove a bad one entirely).
   */
  async setReviewApproval(reviewId: string, isApproved: boolean) {
    const review = await this.prisma.review.findUnique({
      where: { id: reviewId },
    });
    if (!review) throw new NotFoundException('Review not found');

    return this.prisma.review.update({
      where: { id: reviewId },
      data: { isApproved },
      include: {
        user: { select: { firstName: true, lastName: true } },
        product: { select: { name: true, slug: true } },
      },
    });
  }

  /** @deprecated Use getAllReviewsAdmin. Kept for backwards compatibility. */
  async getAllReviews(page = 1, limit = 20) {
    return this.getAllReviewsAdmin(page, limit);
  }

  // ─── Curated Social Reviews (Facebook / Instagram) ──────────────────────────

  async getPublicSocialReviews(productId?: string) {
    if (!this.prisma.socialReview?.findMany) {
      return { reviews: [] };
    }
    const where =
      productId && productId !== 'all'
        ? { isApproved: true, productId }
        : { isApproved: true };
    const reviews = await this.prisma.socialReview.findMany({
      where,
      orderBy: [{ sourceDate: 'desc' }, { createdAt: 'desc' }],
      take: 30,
    });
    return { reviews };
  }

  async listSocialReviewsAdmin(params?: {
    status?: string;
    platform?: string;
    productId?: string;
  }) {
    const where: Record<string, unknown> = {};
    if (params?.status === 'APPROVED' || params?.status === 'true') {
      where.isApproved = true;
    } else if (params?.status === 'PENDING' || params?.status === 'false') {
      where.isApproved = false;
    }
    if (params?.platform) where.platform = params.platform;
    if (params?.productId) where.productId = params.productId;
    const reviews = await this.prisma.socialReview.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        product: { select: { id: true, name: true, slug: true } },
      },
    });
    return { reviews };
  }

  private async verifyOrderMatch(
    orderNumber: string | null | undefined,
    productId: string | null | undefined,
  ): Promise<{ orderId: string | null; orderNumber: string | null; isVerifiedPurchase: boolean }> {
    const trimmed = orderNumber?.trim() || null;
    if (!trimmed) {
      return { orderId: null, orderNumber: null, isVerifiedPurchase: false };
    }
    const order = await this.prisma.order.findFirst({
      where: {
        orderNumber: trimmed,
        status: { notIn: ['CANCELLED', 'REFUNDED', 'PAYMENT_FAILED'] as any },
        ...(productId ? { items: { some: { productId } } } : {}),
      },
      select: { id: true, orderNumber: true },
    });
    return {
      orderId: order?.id ?? null,
      orderNumber: trimmed,
      isVerifiedPurchase: Boolean(order),
    };
  }

  async createSocialReview(dto: CreateSocialReviewDto) {
    const verification = await this.verifyOrderMatch(
      dto.orderNumber,
      dto.productId,
    );
    return this.prisma.socialReview.create({
      data: {
        productId: dto.productId ?? null,
        platform: dto.platform,
        authorName: dto.authorName.trim(),
        authorHandle: dto.authorHandle?.trim() || null,
        rating: dto.rating ?? 5,
        body: dto.body.trim(),
        sourceUrl: dto.sourceUrl.trim(),
        sourceDate: dto.sourceDate ? new Date(dto.sourceDate) : null,
        mediaUrls: dto.mediaUrls ?? [],
        orderId: verification.orderId,
        orderNumber: verification.orderNumber,
        isVerifiedPurchase: verification.isVerifiedPurchase,
        permissionGranted: dto.permissionGranted ?? true,
        isApproved: dto.isApproved ?? false,
      },
      include: {
        product: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  async createReviewScreenshot(dto: AdminReviewScreenshotDto) {
    const metaTag = [
      dto.overallFit ? `Fit: ${dto.overallFit}` : 'Fit: True to Size',
      dto.color ? `Color: ${dto.color}` : '',
      dto.size ? `Size: ${dto.size}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const fallbackUrl = dto.mediaUrls?.[0] || 'https://denimisia.com';
    const sourceUrl = fallbackUrl.startsWith('http')
      ? fallbackUrl
      : `https://denimisia.com/${fallbackUrl}`;

    return this.prisma.socialReview.create({
      data: {
        productId: dto.productId,
        platform: 'INSTAGRAM',
        authorName: dto.authorName?.trim() || 'F***s',
        authorHandle: metaTag,
        rating: dto.rating ?? 5,
        body: dto.body.trim(),
        sourceUrl,
        sourceDate: dto.sourceDate ? new Date(dto.sourceDate) : new Date(),
        mediaUrls: dto.mediaUrls ?? [],
        orderNumber: metaTag,
        isVerifiedPurchase: true,
        permissionGranted: true,
        isApproved: true,
      },
      include: {
        product: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  async updateSocialReview(id: string, dto: UpdateSocialReviewDto) {
    const existing = await this.prisma.socialReview.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Social review not found');

    const targetProductId =
      dto.productId === undefined ? existing.productId : dto.productId;
    const verification =
      dto.orderNumber !== undefined
        ? await this.verifyOrderMatch(dto.orderNumber, targetProductId)
        : undefined;

    return this.prisma.socialReview.update({
      where: { id },
      data: {
        ...(dto.productId !== undefined ? { productId: dto.productId } : {}),
        ...(dto.platform !== undefined ? { platform: dto.platform } : {}),
        ...(dto.authorName !== undefined
          ? { authorName: dto.authorName.trim() }
          : {}),
        ...(dto.authorHandle !== undefined
          ? { authorHandle: dto.authorHandle?.trim() || null }
          : {}),
        ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
        ...(dto.body !== undefined ? { body: dto.body.trim() } : {}),
        ...(dto.sourceUrl !== undefined
          ? { sourceUrl: dto.sourceUrl.trim() }
          : {}),
        ...(dto.sourceDate !== undefined
          ? { sourceDate: dto.sourceDate ? new Date(dto.sourceDate) : null }
          : {}),
        ...(dto.mediaUrls !== undefined ? { mediaUrls: dto.mediaUrls } : {}),
        ...(dto.permissionGranted !== undefined
          ? { permissionGranted: dto.permissionGranted }
          : {}),
        ...(dto.isApproved !== undefined ? { isApproved: dto.isApproved } : {}),
        ...(verification
          ? {
              orderId: verification.orderId,
              orderNumber: verification.orderNumber,
              isVerifiedPurchase: verification.isVerifiedPurchase,
            }
          : {}),
      },
      include: {
        product: { select: { id: true, name: true, slug: true } },
      },
    });
  }

  async deleteSocialReview(id: string) {
    const existing = await this.prisma.socialReview.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Social review not found');
    await this.prisma.socialReview.delete({ where: { id } });
  }
}
