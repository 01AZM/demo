import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request } from 'express';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles, Role } from '../../common/decorators/roles.decorator';

@Controller('analytics')
export class AnalyticsController {
  constructor(private analyticsService: AnalyticsService) {}

  /**
   * Public beacon endpoint called by storefront visitor tabs.
   * Silently tracks real-time presence and active paths without auth.
   */
  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  recordHeartbeat(
    @Body()
    body: {
      visitorId?: string;
      sessionId?: string;
      path?: string;
      title?: string;
      device?: string;
      browser?: string;
      os?: string;
      referrer?: string;
      location?: string;
    },
    @Req() req: Request,
  ) {
    const rawCity =
      (req.headers['cf-ipcity'] as string) ||
      (req.headers['x-vercel-ip-city'] as string) ||
      (req.headers['x-forwarded-city'] as string) ||
      body?.location;
    const rawCountry =
      (req.headers['cf-ipcountry'] as string) ||
      (req.headers['x-vercel-ip-country'] as string) ||
      'Bangladesh';
    const city =
      rawCity && typeof rawCity === 'string' && rawCity.trim()
        ? rawCity.trim()
        : 'Dhaka';

    return this.analyticsService.recordHeartbeat({
      visitorId: body?.visitorId || 'anon',
      sessionId: body?.sessionId,
      path: body?.path || '/',
      title: body?.title,
      device: body?.device,
      browser: body?.browser,
      os: body?.os,
      referrer: body?.referrer,
      location: city,
      country: rawCountry,
    });
  }

  // ─── Protected Admin Endpoints ──────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('dashboard')
  getDashboardStats() {
    return this.analyticsService.getDashboardStats();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('dashboard/overview')
  getDashboardOverview(@Query('from') from?: string, @Query('to') to?: string) {
    return this.analyticsService.getDashboardOverview(from, to);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('sales-series')
  getSalesSeries(@Query('from') from?: string, @Query('to') to?: string) {
    return this.analyticsService.getSalesSeries(from, to);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('revenue')
  getRevenueByDay(@Query('days') days?: string) {
    return this.analyticsService.getRevenueByDay(Number(days) || 30);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('top-products')
  getTopProducts(
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getTopProducts(Number(limit) || 10, from, to);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('top-categories')
  getTopCategories(
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getTopCategories(Number(limit) || 5, from, to);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('top-customers')
  getTopCustomers(
    @Query('limit') limit?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getTopCustomers(Number(limit) || 5, from, to);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('low-stock')
  getLowStock(
    @Query('limit') limit?: string,
    @Query('threshold') threshold?: string,
  ) {
    return this.analyticsService.getLowStock(
      Number(limit) || 10,
      Number(threshold) || 5,
    );
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('latest-orders')
  getLatestOrders(@Query('limit') limit?: string) {
    return this.analyticsService.getLatestOrders(Number(limit) || 10);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('orders-by-status')
  getOrdersByStatus() {
    return this.analyticsService.getOrdersByStatus();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.MANAGER, Role.SUPPORT_STAFF)
  @Get('live-visitors')
  getLiveVisitors() {
    return this.analyticsService.getLiveVisitors();
  }
}
