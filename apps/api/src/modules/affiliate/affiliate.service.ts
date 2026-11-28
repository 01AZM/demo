import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  AffiliateCommissionStatus,
  AffiliateLedgerType,
  AffiliateStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  OrderCancelledEvent,
  OrderStatusChangedEvent,
} from '../../common/events/order.events';
import type {
  ApplyAffiliateDto,
  CreateAffiliateCouponDto,
  CreateAffiliatePartnerAdminDto,
  CreateAffiliatePayoutDto,
  ReviewSelfReferralDto,
  UpdateAffiliateCouponDto,
  UpdateAffiliatePartnerDto,
} from './affiliate.dto';

function normalizeRefCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class AffiliateService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly settingsService?: SettingsService,
  ) {}

  private async getConfig() {
    if (this.settingsService) {
      const s = await this.settingsService.getSettings();
      return {
        returnWindowDays: s.returnWindowDays,
        ...s.affiliateConfig,
      };
    }
    return {
      returnWindowDays: 7,
      enabled: true,
      defaultCommissionPct: 10,
      attributionWindowDays: 30,
      minPayoutBdt: 500,
      payoutSchedule: 'Monthly',
      payoutMethods: ['bKash', 'Nagad', 'Bank Transfer'],
    };
  }

  // ─── Partner Onboarding & Dashboard ──────────────────────────────────────────

  async apply(dto: ApplyAffiliateDto, userId?: string | null) {
    const cleanEmail = dto.email.trim().toLowerCase();
    const existingByEmail = await this.prisma.affiliatePartner.findUnique({
      where: { email: cleanEmail },
    });
    if (existingByEmail) {
      throw new ConflictException('An affiliate application already exists for this email');
    }
    if (userId) {
      const existingByUser = await this.prisma.affiliatePartner.findUnique({
        where: { userId },
      });
      if (existingByUser) {
        throw new ConflictException('Your account already has an affiliate profile');
      }
    }

    const config = await this.getConfig();
    const baseCode =
      normalizeRefCode(dto.preferredCode || dto.name.split(/\s+/)[0] || 'PARTNER') || 'PARTNER';
    let referralCode = baseCode;
    for (let i = 0; i < 6; i++) {
      const candidate =
        i === 0 ? baseCode : `${baseCode.slice(0, 16)}${Math.floor(100 + Math.random() * 900)}`;
      const exists = await this.prisma.affiliatePartner.findUnique({
        where: { referralCode: candidate },
      });
      if (!exists) {
        referralCode = candidate;
        break;
      }
    }

    const partner = await this.prisma.affiliatePartner.create({
      data: {
        userId: userId ?? null,
        name: dto.name.trim(),
        email: cleanEmail,
        phone: dto.phone?.trim() || null,
        socialHandle: dto.socialHandle?.trim() || null,
        websiteUrl: dto.websiteUrl?.trim() || null,
        bio: dto.bio?.trim() || null,
        payoutMethod: dto.payoutMethod?.trim() || null,
        referralCode,
        commissionRatePct: config.defaultCommissionPct,
        status: AffiliateStatus.PENDING,
      },
    });

    return {
      id: partner.id,
      status: partner.status,
      name: partner.name,
      email: partner.email,
      message: 'Application submitted. An admin will review and approve your partner account.',
    };
  }

  async createPartnerAdmin(dto: CreateAffiliatePartnerAdminDto, adminId?: string) {
    const cleanEmail = dto.email.trim().toLowerCase();
    const existingByEmail = await this.prisma.affiliatePartner.findUnique({
      where: { email: cleanEmail },
    });
    if (existingByEmail) {
      throw new ConflictException('An affiliate partner already exists with this email');
    }

    const config = await this.getConfig();
    const baseCode =
      normalizeRefCode(dto.referralCode || dto.name.split(/\s+/)[0] || 'PARTNER') || 'PARTNER';
    let referralCode = baseCode;
    for (let i = 0; i < 6; i++) {
      const candidate =
        i === 0 ? baseCode : `${baseCode.slice(0, 16)}${Math.floor(100 + Math.random() * 900)}`;
      const exists = await this.prisma.affiliatePartner.findUnique({
        where: { referralCode: candidate },
      });
      if (!exists) {
        referralCode = candidate;
        break;
      }
    }

    const partnerStatus = dto.status ?? AffiliateStatus.APPROVED;
    const partner = await this.prisma.affiliatePartner.create({
      data: {
        name: dto.name.trim(),
        email: cleanEmail,
        phone: dto.phone?.trim() || null,
        socialHandle: dto.socialHandle?.trim() || null,
        payoutMethod: dto.payoutMethod?.trim() || null,
        referralCode,
        commissionRatePct:
          dto.commissionRatePct !== undefined
            ? dto.commissionRatePct
            : config.defaultCommissionPct,
        status: partnerStatus,
        approvedAt: partnerStatus === AffiliateStatus.APPROVED ? new Date() : null,
        approvedBy: adminId ?? null,
      },
      include: {
        coupons: { include: { discount: true } },
        _count: { select: { commissions: true, payouts: true } },
      },
    });

    return partner;
  }

  async getMyDashboard(userId: string, userEmail?: string) {
    await this.syncMatureCommissions();
    let partner = await this.prisma.affiliatePartner.findUnique({
      where: { userId },
      include: {
        coupons: { include: { discount: true } },
        commissions: {
          orderBy: { createdAt: 'desc' },
          include: {
            order: {
              select: { orderNumber: true, status: true, createdAt: true },
            },
          },
        },
        payouts: { orderBy: { paidAt: 'desc' } },
        ledgerEntries: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });

    if (!partner && userEmail) {
      const byEmail = await this.prisma.affiliatePartner.findUnique({
        where: { email: userEmail.trim().toLowerCase() },
      });
      if (byEmail && !byEmail.userId) {
        await this.prisma.affiliatePartner.update({
          where: { id: byEmail.id },
          data: { userId },
        });
        return this.getMyDashboard(userId);
      }
    }

    if (!partner) {
      return { applied: false, dashboardAllowed: false };
    }

    if (
      partner.status === AffiliateStatus.PENDING ||
      partner.status === AffiliateStatus.REJECTED
    ) {
      return {
        applied: true,
        dashboardAllowed: false,
        status: partner.status,
        name: partner.name,
        email: partner.email,
      };
    }

    const pendingAmount = partner.commissions
      .filter((c) => c.status === AffiliateCommissionStatus.PENDING)
      .reduce((s, c) => s + Number(c.amount), 0);
    const eligibleAmount = partner.commissions
      .filter((c) => c.status === AffiliateCommissionStatus.ELIGIBLE)
      .reduce((s, c) => s + Number(c.amount), 0);
    const paidAmount = partner.payouts.reduce((s, p) => s + Number(p.amount), 0);
    const adjustmentsTotal = partner.ledgerEntries
      .filter((l) => l.type === AffiliateLedgerType.RETURN_ADJUSTMENT)
      .reduce((s, l) => s + Number(l.amount), 0);

    return {
      applied: true,
      dashboardAllowed: true,
      canEarn: partner.status === AffiliateStatus.APPROVED,
      partner: {
        id: partner.id,
        name: partner.name,
        email: partner.email,
        status: partner.status,
        referralCode: partner.referralCode,
        commissionRatePct: Number(partner.commissionRatePct),
        payoutMethod: partner.payoutMethod,
      },
      coupons: partner.coupons.map((c) => ({
        id: c.id,
        code: c.discount.code,
        type: c.discount.type,
        value: Number(c.discount.value),
        isPaused: c.isPaused || !c.discount.isActive,
        usedCount: c.discount.usedCount,
        maxUses: c.discount.maxUses,
        startDate: c.discount.startDate,
        endDate: c.discount.endDate,
      })),
      summary: {
        pendingBdt: round2(pendingAmount),
        eligibleBdt: round2(Math.max(0, eligibleAmount + adjustmentsTotal)),
        paidBdt: round2(paidAmount),
        adjustmentsBdt: round2(adjustmentsTotal),
        totalOrders: partner.commissions.length,
      },
      // Strictly omit customer name, email, phone, or shipping address!
      trackedOrders: partner.commissions.map((c) => ({
        id: c.id,
        orderNumber: c.order.orderNumber,
        orderStatus: c.order.status,
        orderDate: c.order.createdAt,
        attributionSource: c.attributionSource,
        couponCode: c.couponCode,
        eligibleSubtotal: Number(c.eligibleSubtotal),
        commissionRatePct: Number(c.commissionRatePct),
        commissionAmount: Number(c.amount),
        status: c.status,
        matureAt: c.matureAt,
      })),
      payouts: partner.payouts.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        reference: p.reference,
        method: p.method,
        paidAt: p.paidAt,
      })),
      ledger: partner.ledgerEntries.map((l) => ({
        id: l.id,
        type: l.type,
        amount: Number(l.amount),
        note: l.note,
        createdAt: l.createdAt,
      })),
    };
  }

  // ─── Referral Attribution During Order Creation ──────────────────────────────

  /**
   * Resolves the winning affiliate partner for an order.
   * Rule: Valid affiliate coupon ALWAYS takes precedence over referral link.
   * Only APPROVED partners can earn on new referrals.
   */
  async resolveWinningAttribution(params: {
    discountId?: string;
    discountCode?: string;
    referralCode?: string;
  }): Promise<{
    partnerId: string;
    referralCode: string;
    attributionType: 'COUPON' | 'REFERRAL_LINK';
    commissionRatePct: number;
    eligibleProductIds: string[];
    partnerUserId: string | null;
    partnerEmail: string;
    partnerPhone: string | null;
  } | null> {
    try {
      const config = await this.getConfig();
      if (!config.enabled) return null;

      if (params.discountId) {
        const affCoupon = await this.prisma.affiliateCoupon.findUnique({
          where: { discountId: params.discountId },
          include: { partner: true },
        });
        if (
          affCoupon &&
          !affCoupon.isPaused &&
          affCoupon.partner.status === AffiliateStatus.APPROVED
        ) {
          return {
            partnerId: affCoupon.partner.id,
            referralCode: affCoupon.partner.referralCode,
            attributionType: 'COUPON',
            commissionRatePct: Number(affCoupon.partner.commissionRatePct),
            eligibleProductIds: affCoupon.partner.eligibleProductIds,
            partnerUserId: affCoupon.partner.userId,
            partnerEmail: affCoupon.partner.email,
            partnerPhone: affCoupon.partner.phone,
          };
        }
      }

      if (params.referralCode?.trim()) {
        const code = normalizeRefCode(params.referralCode);
        if (!code) return null;
        const partner = await this.prisma.affiliatePartner.findUnique({
          where: { referralCode: code },
        });
        if (partner && partner.status === AffiliateStatus.APPROVED) {
          return {
            partnerId: partner.id,
            referralCode: partner.referralCode,
            attributionType: 'REFERRAL_LINK',
            commissionRatePct: Number(partner.commissionRatePct),
            eligibleProductIds: partner.eligibleProductIds,
            partnerUserId: partner.userId,
            partnerEmail: partner.email,
            partnerPhone: partner.phone,
          };
        }
      }
    } catch {
      // Safe fallback if affiliate tables are not yet migrated
    }
    return null;
  }

  /**
   * Records at most ONE AffiliateCommission per order based on eligible item
   * subtotal after discounts (excluding shipping & tax).
   */
  async recordOrderCommission(params: {
    orderId: string;
    attribution: NonNullable<Awaited<ReturnType<AffiliateService['resolveWinningAttribution']>>>;
    couponCode?: string;
    items: Array<{ productId?: string | null; total: number }>;
    orderSubtotal: number;
    orderDiscount: number;
    customerUserId: string | null;
    customerEmail?: string | null;
    customerPhone?: string | null;
  }): Promise<void> {
    try {
      const existing = await this.prisma.affiliateCommission.findUnique({
        where: { orderId: params.orderId },
      });
      if (existing) return;

      const eligibleIds = params.attribution.eligibleProductIds;
      const rawEligible =
        eligibleIds.length > 0
          ? params.items
              .filter((i) => i.productId && eligibleIds.includes(i.productId))
              .reduce((s, i) => s + i.total, 0)
          : params.items.reduce((s, i) => s + i.total, 0);

      if (rawEligible <= 0 || params.orderSubtotal <= 0) return;

      // Apportion order-level discount across eligible subtotal (never shipping/tax)
      const eligibleShare = Math.min(1, rawEligible / params.orderSubtotal);
      const eligibleAfterDiscount = Math.max(
        0,
        round2(rawEligible - params.orderDiscount * eligibleShare),
      );
      if (eligibleAfterDiscount <= 0) return;

      const commissionAmount = round2(
        eligibleAfterDiscount * (params.attribution.commissionRatePct / 100),
      );
      if (commissionAmount <= 0) return;

      const cleanCustomerEmail = params.customerEmail?.trim().toLowerCase();
      const cleanCustomerPhone = params.customerPhone?.replace(/\D/g, '');
      const cleanPartnerPhone = params.attribution.partnerPhone?.replace(/\D/g, '');
      const isSelfReferral = Boolean(
        (params.attribution.partnerUserId &&
          params.customerUserId &&
          params.attribution.partnerUserId === params.customerUserId) ||
          (cleanCustomerEmail &&
            cleanCustomerEmail === params.attribution.partnerEmail.toLowerCase()) ||
          (cleanCustomerPhone && cleanPartnerPhone && cleanCustomerPhone === cleanPartnerPhone),
      );

      await this.prisma.$transaction(async (tx) => {
        const comm = await tx.affiliateCommission.create({
          data: {
            partnerId: params.attribution.partnerId,
            orderId: params.orderId,
            attributionSource: params.attribution.attributionType,
            couponCode: params.couponCode?.toUpperCase() || null,
            eligibleSubtotal: eligibleAfterDiscount,
            commissionRatePct: params.attribution.commissionRatePct,
            amount: commissionAmount,
            status: AffiliateCommissionStatus.PENDING,
            isSelfReferral,
            notes: isSelfReferral ? 'Flagged for self-referral review' : null,
          },
        });
        await tx.affiliateLedgerEntry.create({
          data: {
            partnerId: params.attribution.partnerId,
            commissionId: comm.id,
            type: AffiliateLedgerType.COMMISSION_EARNED,
            amount: commissionAmount,
            note: `Order commission (${params.attribution.attributionType})`,
          },
        });
      });
    } catch {
      // Never block checkout on non-critical affiliate ledger write
    }
  }

  // ─── Order & Return Lifecycle Listeners ──────────────────────────────────────

  @OnEvent('order.status_changed')
  async handleOrderStatusChanged(event: OrderStatusChangedEvent): Promise<void> {
    try {
      const comm = await this.prisma.affiliateCommission.findUnique({
        where: { orderId: event.orderId },
      });
      if (!comm) return;

      if (event.toStatus === OrderStatus.DELIVERED) {
        if (comm.isSelfReferral) return; // Hold until admin reviews self-referral
        const config = await this.getConfig();
        const matureAt = new Date();
        matureAt.setDate(matureAt.getDate() + config.returnWindowDays);
        await this.prisma.affiliateCommission.update({
          where: { id: comm.id },
          data: { matureAt },
        });
        return;
      }

      if (
        event.toStatus === OrderStatus.CANCELLED ||
        event.toStatus === OrderStatus.PAYMENT_FAILED ||
        event.toStatus === OrderStatus.RETURNED ||
        event.toStatus === OrderStatus.REFUNDED
      ) {
        await this.reverseCommission(
          comm.id,
          event.toStatus === OrderStatus.CANCELLED ||
            event.toStatus === OrderStatus.PAYMENT_FAILED
            ? AffiliateLedgerType.CANCELLATION_REVERSAL
            : AffiliateLedgerType.RETURN_ADJUSTMENT,
          `Order transitioned to ${event.toStatus}`,
        );
      }
    } catch {
      // Non-blocking listener
    }
  }

  @OnEvent('order.cancelled')
  async handleOrderCancelled(event: OrderCancelledEvent): Promise<void> {
    try {
      const comm = await this.prisma.affiliateCommission.findUnique({
        where: { orderId: event.orderId },
      });
      if (!comm) return;
      await this.reverseCommission(
        comm.id,
        AffiliateLedgerType.CANCELLATION_REVERSAL,
        'Customer cancelled order',
      );
    } catch {
      // Non-blocking
    }
  }

  @OnEvent('return.refunded')
  async handleReturnRefunded(payload: {
    returnId: string;
    rtnNumber: string;
    amount: number;
  }): Promise<void> {
    try {
      const ret = await this.prisma.return.findUnique({
        where: { id: payload.returnId },
        select: { orderId: true },
      });
      if (!ret?.orderId) return;

      const comm = await this.prisma.affiliateCommission.findUnique({
        where: { orderId: ret.orderId },
      });
      if (!comm || comm.status === AffiliateCommissionStatus.REVERSED) return;

      const eligibleSubtotal = Number(comm.eligibleSubtotal);
      if (eligibleSubtotal <= 0) return;

      const ratio = Math.min(1, Number(payload.amount) / eligibleSubtotal);
      const deduction = round2(Number(comm.amount) * ratio);
      if (deduction <= 0) return;

      const nextAmount = Math.max(0, round2(Number(comm.amount) - deduction));
      const newStatus =
        nextAmount <= 0
          ? AffiliateCommissionStatus.REVERSED
          : AffiliateCommissionStatus.ADJUSTED;

      await this.prisma.$transaction(async (tx) => {
        await tx.affiliateCommission.update({
          where: { id: comm.id },
          data: {
            amount: nextAmount,
            status: newStatus,
            notes: `Partial/full return refund (${payload.rtnNumber})`,
          },
        });
        // Always record negative adjustment on ledger (even if already PAID)
        await tx.affiliateLedgerEntry.create({
          data: {
            partnerId: comm.partnerId,
            commissionId: comm.id,
            type: AffiliateLedgerType.RETURN_ADJUSTMENT,
            amount: -deduction,
            note: `Return adjustment for ${payload.rtnNumber} (BDT ${deduction})`,
          },
        });
      });
    } catch {
      // Non-blocking
    }
  }

  private async reverseCommission(
    commissionId: string,
    ledgerType: AffiliateLedgerType,
    note: string,
  ): Promise<void> {
    const comm = await this.prisma.affiliateCommission.findUnique({
      where: { id: commissionId },
    });
    if (!comm || comm.status === AffiliateCommissionStatus.REVERSED) return;

    const reversalAmt = Number(comm.amount);
    await this.prisma.$transaction(async (tx) => {
      await tx.affiliateCommission.update({
        where: { id: comm.id },
        data: { status: AffiliateCommissionStatus.REVERSED, notes: note },
      });
      if (reversalAmt > 0) {
        await tx.affiliateLedgerEntry.create({
          data: {
            partnerId: comm.partnerId,
            commissionId: comm.id,
            type: ledgerType,
            amount: -reversalAmt,
            note,
          },
        });
      }
    });
  }

  async syncMatureCommissions(): Promise<void> {
    try {
      await this.prisma.affiliateCommission.updateMany({
        where: {
          status: AffiliateCommissionStatus.PENDING,
          isSelfReferral: false,
          matureAt: { lte: new Date() },
        },
        data: { status: AffiliateCommissionStatus.ELIGIBLE },
      });
    } catch {
      // Ignore if table not migrated yet
    }
  }

  // ─── Admin Management, Coupons, Reports & Payouts ────────────────────────────

  async listPartners(status?: AffiliateStatus) {
    await this.syncMatureCommissions();
    const partners = await this.prisma.affiliatePartner.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        coupons: { include: { discount: true } },
        commissions: true,
        payouts: true,
      },
    });
    return partners.map((p) => ({
      ...p,
      commissionRatePct: Number(p.commissionRatePct),
      coupons: p.coupons.map((c) => ({
        id: c.id,
        isPaused: c.isPaused,
        code: c.discount.code,
        type: c.discount.type,
        value: Number(c.discount.value),
        usedCount: c.discount.usedCount,
        maxUses: c.discount.maxUses,
        stackable: c.discount.stackable,
        isActive: c.discount.isActive,
        startDate: c.discount.startDate,
        endDate: c.discount.endDate,
      })),
      pendingBdt: round2(
        p.commissions
          .filter((c) => c.status === AffiliateCommissionStatus.PENDING)
          .reduce((s, c) => s + Number(c.amount), 0),
      ),
      eligibleBdt: round2(
        p.commissions
          .filter((c) => c.status === AffiliateCommissionStatus.ELIGIBLE)
          .reduce((s, c) => s + Number(c.amount), 0),
      ),
      paidBdt: round2(p.payouts.reduce((s, pay) => s + Number(pay.amount), 0)),
    }));
  }

  async updatePartner(id: string, dto: UpdateAffiliatePartnerDto, adminId: string) {
    const partner = await this.prisma.affiliatePartner.findUnique({ where: { id } });
    if (!partner) throw new NotFoundException('Affiliate partner not found');

    return this.prisma.affiliatePartner.update({
      where: { id },
      data: {
        ...(dto.status !== undefined
          ? {
              status: dto.status,
              ...(dto.status === AffiliateStatus.APPROVED && !partner.approvedAt
                ? { approvedAt: new Date(), approvedBy: adminId }
                : {}),
            }
          : {}),
        ...(dto.commissionRatePct !== undefined
          ? { commissionRatePct: dto.commissionRatePct }
          : {}),
        ...(dto.eligibleProductIds !== undefined
          ? { eligibleProductIds: dto.eligibleProductIds }
          : {}),
      },
    });
  }

  async createPartnerCoupon(dto: CreateAffiliateCouponDto) {
    const partner = await this.prisma.affiliatePartner.findUnique({
      where: { id: dto.partnerId },
    });
    if (!partner) throw new NotFoundException('Affiliate partner not found');

    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.discount.findUnique({ where: { code } });
    if (existing) throw new ConflictException('Coupon code already exists');

    return this.prisma.$transaction(async (tx) => {
      const discount = await tx.discount.create({
        data: {
          code,
          type: dto.type,
          value: dto.value,
          minOrderAmount: dto.minOrderAmount,
          maxUses: dto.maxUses,
          startDate: dto.startDate ? new Date(dto.startDate) : undefined,
          endDate: dto.endDate ? new Date(dto.endDate) : undefined,
          applicableProductIds: dto.applicableProductIds ?? [],
          applicableCategoryIds: [],
          stackable: dto.stackable ?? false,
          isActive: true,
        },
      });

      return tx.affiliateCoupon.create({
        data: {
          partnerId: partner.id,
          discountId: discount.id,
          isPaused: false,
        },
        include: { discount: true },
      });
    });
  }

  async updatePartnerCoupon(id: string, dto: UpdateAffiliateCouponDto) {
    const coupon = await this.prisma.affiliateCoupon.findUnique({
      where: { id },
      include: { discount: true },
    });
    if (!coupon) throw new NotFoundException('Affiliate coupon not found');

    return this.prisma.$transaction(async (tx) => {
      await tx.discount.update({
        where: { id: coupon.discountId },
        data: {
          ...(dto.isPaused !== undefined ? { isActive: !dto.isPaused } : {}),
          ...(dto.stackable !== undefined ? { stackable: dto.stackable } : {}),
          ...(dto.maxUses !== undefined ? { maxUses: dto.maxUses } : {}),
          ...(dto.endDate !== undefined ? { endDate: new Date(dto.endDate) } : {}),
        },
      });
      return tx.affiliateCoupon.update({
        where: { id },
        data: {
          ...(dto.isPaused !== undefined ? { isPaused: dto.isPaused } : {}),
        },
        include: { discount: true },
      });
    });
  }

  async listCommissions(onlySelfReferrals = false) {
    await this.syncMatureCommissions();
    return this.prisma.affiliateCommission.findMany({
      where: onlySelfReferrals ? { isSelfReferral: true } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        partner: { select: { id: true, name: true, email: true, referralCode: true } },
        order: { select: { id: true, orderNumber: true, status: true, total: true, createdAt: true } },
      },
    });
  }

  async reviewSelfReferral(id: string, dto: ReviewSelfReferralDto) {
    const comm = await this.prisma.affiliateCommission.findUnique({ where: { id } });
    if (!comm) throw new NotFoundException('Commission not found');

    if (dto.decision === 'REVERSE') {
      await this.reverseCommission(
        comm.id,
        AffiliateLedgerType.CANCELLATION_REVERSAL,
        dto.notes || 'Reversed after self-referral review',
      );
      return this.prisma.affiliateCommission.findUnique({ where: { id } });
    }

    return this.prisma.affiliateCommission.update({
      where: { id },
      data: {
        isSelfReferral: false,
        status: AffiliateCommissionStatus.ELIGIBLE,
        notes: dto.notes || 'Approved after self-referral review',
      },
    });
  }

  async listPayouts() {
    await this.syncMatureCommissions();
    const [payouts, partners] = await Promise.all([
      this.prisma.affiliatePayout.findMany({
        orderBy: { paidAt: 'desc' },
        include: { partner: { select: { id: true, name: true, email: true, referralCode: true } } },
      }),
      this.prisma.affiliatePartner.findMany({
        where: { status: { in: [AffiliateStatus.APPROVED, AffiliateStatus.PAUSED] } },
        include: {
          commissions: {
            where: { status: AffiliateCommissionStatus.ELIGIBLE, paidPayoutId: null },
          },
          ledgerEntries: true,
        },
      }),
    ]);

    const queue = partners
      .map((p) => {
        const eligibleGross = p.commissions.reduce((s, c) => s + Number(c.amount), 0);
        // Any post-payout negative adjustments reduce next payout
        const unappliedAdjustments = p.ledgerEntries
          .filter(
            (l) =>
              l.type === AffiliateLedgerType.RETURN_ADJUSTMENT &&
              !p.commissions.some((c) => c.id === l.commissionId),
          )
          .reduce((s, l) => s + Number(l.amount), 0);
        const payable = round2(Math.max(0, eligibleGross + unappliedAdjustments));
        return {
          partnerId: p.id,
          name: p.name,
          email: p.email,
          referralCode: p.referralCode,
          payoutMethod: p.payoutMethod,
          eligibleCount: p.commissions.length,
          payableBdt: payable,
        };
      })
      .filter((row) => row.eligibleCount > 0 && row.payableBdt > 0);

    return { payouts, queue };
  }

  async createPayout(dto: CreateAffiliatePayoutDto, adminId: string) {
    await this.syncMatureCommissions();
    return this.prisma.$transaction(async (tx) => {
      const eligible = await tx.affiliateCommission.findMany({
        where: {
          partnerId: dto.partnerId,
          status: AffiliateCommissionStatus.ELIGIBLE,
          paidPayoutId: null,
        },
      });
      if (eligible.length === 0) {
        throw new BadRequestException('No eligible unpaid commissions for this partner');
      }

      const amount = round2(eligible.reduce((s, c) => s + Number(c.amount), 0));
      if (amount <= 0) {
        throw new BadRequestException('Payable commission amount must be positive');
      }

      const payout = await tx.affiliatePayout.create({
        data: {
          partnerId: dto.partnerId,
          amount,
          reference: dto.reference.trim(),
          method: dto.method.trim(),
          notes: dto.notes?.trim() || null,
          paidById: adminId,
        },
      });

      // Atomic guard: paidPayoutId IS NULL prevents double-paying the same commission
      const updated = await tx.affiliateCommission.updateMany({
        where: {
          id: { in: eligible.map((c) => c.id) },
          status: AffiliateCommissionStatus.ELIGIBLE,
          paidPayoutId: null,
        },
        data: {
          status: AffiliateCommissionStatus.PAID,
          paidPayoutId: payout.id,
        },
      });

      if (updated.count !== eligible.length) {
        throw new ConflictException('Concurrent payout detected; aborted to prevent double pay');
      }

      await tx.affiliateLedgerEntry.create({
        data: {
          partnerId: dto.partnerId,
          payoutId: payout.id,
          type: AffiliateLedgerType.PAYOUT,
          amount: -amount,
          note: `Payout ${dto.method} (${dto.reference})`,
        },
      });

      return payout;
    });
  }

  async exportCsvReport(): Promise<string> {
    await this.syncMatureCommissions();
    const rows = await this.prisma.affiliateCommission.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        partner: { select: { name: true, email: true, referralCode: true } },
        order: { select: { orderNumber: true, status: true, total: true, createdAt: true } },
      },
    });
    const header = [
      'OrderNumber',
      'OrderDate',
      'OrderStatus',
      'PartnerName',
      'ReferralCode',
      'Source',
      'CouponCode',
      'EligibleSubtotalBDT',
      'RatePct',
      'CommissionBDT',
      'CommissionStatus',
      'SelfReferral',
    ].join(',');
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = rows.map((r) =>
      [
        r.order.orderNumber,
        r.order.createdAt.toISOString(),
        r.order.status,
        r.partner.name,
        r.partner.referralCode,
        r.attributionSource,
        r.couponCode ?? '',
        Number(r.eligibleSubtotal).toFixed(2),
        Number(r.commissionRatePct).toFixed(2),
        Number(r.amount).toFixed(2),
        r.status,
        r.isSelfReferral ? 'YES' : 'NO',
      ]
        .map(esc)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }
}
