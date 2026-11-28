import { IsBoolean, IsInt, IsObject, IsOptional, IsString, Max, Min } from 'class-validator';

export interface HotSellerConfig {
  windowDays: number;
  minUnits: number;
  minOrders: number;
  excludeCancelled: boolean;
  excludeRefunded: boolean;
}

export interface HotMeterConfig {
  enabled: boolean;
  windowDays: number;
  minDataUnits: number;
  popularUnits: number;
  trendingUnits: number;
}

export interface RecentOrderPopupConfig {
  enabled: boolean;
  delayMs: number;
  intervalMs: number;
  maxPerSession: number;
  demoMode: boolean;
  demoLocations: string[];
  visibleDurationSeconds?: number;
  waitDelaySeconds?: number;
}

export interface AffiliateProgramConfig {
  enabled: boolean;
  defaultCommissionPct: number;
  attributionWindowDays: number;
  minPayoutBdt: number;
  payoutSchedule: string;
  payoutMethods: string[];
}

export const DEFAULT_HOT_SELLER_CONFIG: HotSellerConfig = {
  windowDays: 30,
  minUnits: 5,
  minOrders: 3,
  excludeCancelled: true,
  excludeRefunded: true,
};

export const DEFAULT_HOT_METER_CONFIG: HotMeterConfig = {
  enabled: true,
  windowDays: 14,
  minDataUnits: 3,
  popularUnits: 5,
  trendingUnits: 15,
};

export const DEFAULT_RECENT_ORDER_POPUP_CONFIG: RecentOrderPopupConfig = {
  enabled: true,
  delayMs: 20000,
  intervalMs: 20000,
  maxPerSession: 3,
  demoMode: false,
  demoLocations: ['Dhaka', 'Chattogram', 'Sylhet'],
  visibleDurationSeconds: 3,
  waitDelaySeconds: 20,
};

export const DEFAULT_AFFILIATE_CONFIG: AffiliateProgramConfig = {
  enabled: true,
  defaultCommissionPct: 10,
  attributionWindowDays: 30,
  minPayoutBdt: 500,
  payoutSchedule: 'Monthly',
  payoutMethods: ['bKash', 'Nagad', 'Bank Transfer'],
};

export class UpdateSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  freeShippingThreshold?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  dhakaShippingCost?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  outsideDhakaShippingCost?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  returnWindowDays?: number;

  @IsOptional()
  @IsString()
  supportPhone?: string;

  @IsOptional()
  @IsString()
  supportEmail?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  lowStockThreshold?: number;

  @IsOptional()
  @IsObject()
  hotSellerConfig?: Partial<HotSellerConfig>;

  @IsOptional()
  @IsObject()
  hotMeterConfig?: Partial<HotMeterConfig>;

  @IsOptional()
  @IsObject()
  recentOrderPopupConfig?: Partial<RecentOrderPopupConfig>;

  @IsOptional()
  @IsObject()
  affiliateConfig?: Partial<AffiliateProgramConfig>;

  @IsOptional()
  @IsObject()
  storeInfo?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  navbarMenuConfig?: { visible?: boolean; showOverHero?: boolean };

  @IsOptional()
  @IsString()
  fbPixelId?: string;

  @IsOptional()
  @IsString()
  gtmId?: string;

  @IsOptional()
  @IsString()
  gaMeasurementId?: string;

  @IsOptional()
  @IsString()
  metaCapiToken?: string;

  @IsOptional()
  @IsString()
  sgtmContainerId?: string;

  @IsOptional()
  @IsString()
  stapeContainerIdentifier?: string;

  @IsOptional()
  @IsString()
  stapeContainerApiKey?: string;

  @IsOptional()
  @IsString()
  stapeContainerConfig?: string;

  @IsOptional()
  @IsString()
  stapeServerUrl?: string;

  @IsOptional()
  @IsBoolean()
  affiliateEnabled?: boolean;
}
