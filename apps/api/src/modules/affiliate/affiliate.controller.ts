import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AffiliateStatus } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Role, Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  ApplyAffiliateDto,
  CreateAffiliateCouponDto,
  CreateAffiliatePartnerAdminDto,
  CreateAffiliatePayoutDto,
  ReviewSelfReferralDto,
  UpdateAffiliateCouponDto,
  UpdateAffiliatePartnerDto,
} from './affiliate.dto';
import { AffiliateService } from './affiliate.service';

@Controller()
export class AffiliateController {
  constructor(private readonly affiliateService: AffiliateService) {}

  // ─── Partner Portal ────────────────────────────────────────────────────────

  @Post('affiliate/apply')
  @UseGuards(OptionalJwtAuthGuard)
  apply(
    @Body() dto: ApplyAffiliateDto,
    @CurrentUser() user: { id: string } | null,
  ) {
    return this.affiliateService.apply(dto, user?.id ?? null);
  }

  @Get('affiliate/me')
  @UseGuards(JwtAuthGuard)
  getMyDashboard(@CurrentUser() user: { id: string; email?: string }) {
    return this.affiliateService.getMyDashboard(user.id, user.email);
  }

  // ─── Admin Management ──────────────────────────────────────────────────────

  @Get('admin/affiliates/partners')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  listPartners(@Query('status') status?: AffiliateStatus) {
    return this.affiliateService.listPartners(status);
  }

  @Post('admin/affiliates/partners')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  createPartner(
    @Body() dto: CreateAffiliatePartnerAdminDto,
    @CurrentUser() admin: { id: string },
  ) {
    return this.affiliateService.createPartnerAdmin(dto, admin.id);
  }

  @Patch('admin/affiliates/partners/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  updatePartner(
    @Param('id') id: string,
    @Body() dto: UpdateAffiliatePartnerDto,
    @CurrentUser() admin: { id: string },
  ) {
    return this.affiliateService.updatePartner(id, dto, admin.id);
  }

  @Post('admin/affiliates/coupons')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  createPartnerCoupon(@Body() dto: CreateAffiliateCouponDto) {
    return this.affiliateService.createPartnerCoupon(dto);
  }

  @Patch('admin/affiliates/coupons/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  updatePartnerCoupon(
    @Param('id') id: string,
    @Body() dto: UpdateAffiliateCouponDto,
  ) {
    return this.affiliateService.updatePartnerCoupon(id, dto);
  }

  @Get('admin/affiliates/commissions')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  listCommissions(@Query('selfReferral') selfReferral?: string) {
    return this.affiliateService.listCommissions(selfReferral === 'true');
  }

  @Patch('admin/affiliates/commissions/:id/review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  reviewSelfReferral(
    @Param('id') id: string,
    @Body() dto: ReviewSelfReferralDto,
  ) {
    return this.affiliateService.reviewSelfReferral(id, dto);
  }

  @Get('admin/affiliates/payouts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  listPayouts() {
    return this.affiliateService.listPayouts();
  }

  @Post('admin/affiliates/payouts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  createPayout(
    @Body() dto: CreateAffiliatePayoutDto,
    @CurrentUser() admin: { id: string },
  ) {
    return this.affiliateService.createPayout(dto, admin.id);
  }

  @Get('admin/affiliates/report/csv')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  exportCsvReport() {
    return this.affiliateService.exportCsvReport();
  }
}
