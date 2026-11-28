import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEFAULT_AFFILIATE_CONFIG,
  DEFAULT_HOT_METER_CONFIG,
  DEFAULT_HOT_SELLER_CONFIG,
  DEFAULT_RECENT_ORDER_POPUP_CONFIG,
  type AffiliateProgramConfig,
  type HotMeterConfig,
  type HotSellerConfig,
  type RecentOrderPopupConfig,
  type UpdateSettingsDto,
} from './settings.dto';

export interface ResolvedStoreSettings {
  freeShippingThreshold: number;
  dhakaShippingCost: number;
  outsideDhakaShippingCost: number;
  returnWindowDays: number;
  supportPhone: string;
  supportEmail: string;
  lowStockThreshold: number;
  hotSellerConfig: HotSellerConfig;
  hotMeterConfig: HotMeterConfig;
  recentOrderPopupConfig: RecentOrderPopupConfig;
  affiliateConfig: AffiliateProgramConfig;
  storeInfo: Record<string, unknown>;
}

const DEFAULT_SETTINGS: ResolvedStoreSettings = {
  freeShippingThreshold: 1500,
  dhakaShippingCost: 70,
  outsideDhakaShippingCost: 130,
  returnWindowDays: 7,
  supportPhone: '',
  supportEmail: 'support@denimisia.com',
  lowStockThreshold: 5,
  hotSellerConfig: DEFAULT_HOT_SELLER_CONFIG,
  hotMeterConfig: DEFAULT_HOT_METER_CONFIG,
  recentOrderPopupConfig: DEFAULT_RECENT_ORDER_POPUP_CONFIG,
  affiliateConfig: DEFAULT_AFFILIATE_CONFIG,
  storeInfo: {
    fbPixelId: '1169596319085146',
    gtmId: 'GTM-WTDMTJ8G',
    gaMeasurementId: 'G-DVY271VB28',
    sgtmContainerId: 'GTM-M36SLBVX',
    stapeContainerIdentifier: 'hghvutna',
    stapeContainerApiKey: 'ina:hghvutna:2352e5910249217d6690894e11739ae88d5cc74ehghvutna',
    stapeContainerConfig: 'aWQ9R1RNLU0zNlNMQlZYJmVudj0xJmF1dGg9djd5NTRUZmg1NVlMaUpxUHdGUkZCdw==',
    stapeServerUrl: 'https://gtm.denimisia.com',
  },
};

function mergeObj<T extends object>(defaults: T, raw: unknown): T {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...defaults };
  return { ...defaults, ...(raw as Partial<T>) };
}

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(): Promise<ResolvedStoreSettings> {
    try {
      const row = await this.prisma.storeSetting.findUnique({
        where: { id: 'singleton' },
      });
      if (!row) return { ...DEFAULT_SETTINGS };
      return {
        freeShippingThreshold: row.freeShippingThreshold,
        dhakaShippingCost: row.dhakaShippingCost,
        outsideDhakaShippingCost: row.outsideDhakaShippingCost,
        returnWindowDays: row.returnWindowDays,
        supportPhone: row.supportPhone,
        supportEmail: row.supportEmail,
        lowStockThreshold: row.lowStockThreshold,
        hotSellerConfig: mergeObj(DEFAULT_HOT_SELLER_CONFIG, row.hotSellerConfig),
        hotMeterConfig: mergeObj(DEFAULT_HOT_METER_CONFIG, row.hotMeterConfig),
        recentOrderPopupConfig: mergeObj(
          DEFAULT_RECENT_ORDER_POPUP_CONFIG,
          row.recentOrderPopupConfig,
        ),
        affiliateConfig: mergeObj(DEFAULT_AFFILIATE_CONFIG, row.affiliateConfig),
        storeInfo: {
          fbPixelId: '1169596319085146',
          gtmId: 'GTM-WTDMTJ8G',
          gaMeasurementId: 'G-DVY271VB28',
          sgtmContainerId: 'GTM-M36SLBVX',
          stapeContainerIdentifier: 'hghvutna',
          stapeContainerApiKey: 'ina:hghvutna:2352e5910249217d6690894e11739ae88d5cc74ehghvutna',
          stapeContainerConfig: 'aWQ9R1RNLU0zNlNMQlZYJmVudj0xJmF1dGg9djd5NTRUZmg1NVlMaUpxUHdGUkZCdw==',
          stapeServerUrl: 'https://gtm.denimisia.com',
          ...(row.storeInfo && typeof row.storeInfo === 'object' && !Array.isArray(row.storeInfo)
            ? (row.storeInfo as Record<string, unknown>)
            : {}),
        },
      };
    } catch {
      // Graceful fallback before StoreSetting migration is applied
      return { ...DEFAULT_SETTINGS };
    }
  }

  private extractZoneRates(storeInfo: Record<string, unknown>): {
    dhaka?: number;
    outsideDhaka?: number;
    shippingZones: unknown[];
  } {
    const zones = Array.isArray(storeInfo.shippingZones)
      ? storeInfo.shippingZones
      : [];
    let dhaka: number | undefined;
    let outsideDhaka: number | undefined;
    for (const z of zones) {
      if (!z || typeof z !== 'object') continue;
      const name = String((z as { name?: unknown }).name ?? '').toLowerCase();
      const rawRate = (z as { rate?: unknown }).rate;
      let parsed: number | undefined;
      if (typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate >= 0) {
        parsed = rawRate;
      } else if (typeof rawRate === 'string') {
        const m = rawRate.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
        if (m) {
          const n = Number(m[1]);
          if (Number.isFinite(n) && n >= 0) parsed = n;
        }
      }
      if (parsed === undefined) continue;
      if (name.includes('outside') && name.includes('dhaka')) {
        outsideDhaka = parsed;
      } else if (name.includes('inside') && name.includes('dhaka')) {
        dhaka = parsed;
      }
    }
    return { dhaka, outsideDhaka, shippingZones: zones };
  }

  async getPublicSettings() {
    const s = await this.getSettings();
    const storeInfoObj = (s.storeInfo && typeof s.storeInfo === 'object' ? s.storeInfo : {}) as Record<string, unknown>;
    const navMenuCfg = (storeInfoObj.navbarMenuConfig && typeof storeInfoObj.navbarMenuConfig === 'object' ? storeInfoObj.navbarMenuConfig : {}) as Record<string, unknown>;
    const zoneRates = this.extractZoneRates(storeInfoObj);
    const dhakaShippingCost = zoneRates.dhaka ?? s.dhakaShippingCost;
    const outsideDhakaShippingCost = zoneRates.outsideDhaka ?? s.outsideDhakaShippingCost;
    return {
      freeShippingThreshold: s.freeShippingThreshold,
      freeShippingThresholdBdt: s.freeShippingThreshold,
      dhakaShippingCost,
      dhakaShippingBdt: dhakaShippingCost,
      outsideDhakaShippingCost,
      outsideDhakaShippingBdt: outsideDhakaShippingCost,
      shippingZones: zoneRates.shippingZones,
      returnWindowDays: s.returnWindowDays,
      supportPhone: s.supportPhone,
      supportEmail: s.supportEmail,
      lowStockThreshold: s.lowStockThreshold,
      hotSellerConfig: s.hotSellerConfig,
      hotMeterConfig: s.hotMeterConfig,
      recentOrderPopupConfig: s.recentOrderPopupConfig,
      affiliateEnabled: s.affiliateConfig.enabled,
      affiliateAttributionWindowDays: s.affiliateConfig.attributionWindowDays,
      affiliateDefaultCommissionPct: s.affiliateConfig.defaultCommissionPct,
      referralConfig: s.storeInfo?.referralEngine ?? null,
      navbarMenuVisible: typeof navMenuCfg.visible === 'boolean' ? navMenuCfg.visible : (typeof storeInfoObj.navbarMenuVisible === 'boolean' ? storeInfoObj.navbarMenuVisible : true),
      navbarMenuOverHero: typeof navMenuCfg.showOverHero === 'boolean' ? navMenuCfg.showOverHero : (typeof storeInfoObj.navbarMenuOverHero === 'boolean' ? storeInfoObj.navbarMenuOverHero : true),
      navbarMenuConfig: {
        visible: typeof navMenuCfg.visible === 'boolean' ? navMenuCfg.visible : true,
        showOverHero: typeof navMenuCfg.showOverHero === 'boolean' ? navMenuCfg.showOverHero : true,
      },
      signupPopupEnabled: typeof storeInfoObj.signupPopupEnabled === 'boolean' ? storeInfoObj.signupPopupEnabled : false,
      fbPixelId: (storeInfoObj.fbPixelId as string) || '1169596319085146',
      gtmId: (storeInfoObj.gtmId as string) || 'GTM-WTDMTJ8G',
      gaMeasurementId: (storeInfoObj.gaMeasurementId as string) || 'G-DVY271VB28',
      metaCapiToken: (storeInfoObj.metaCapiToken as string) || 'EAAPsLqBOy4IBTFTjlgZCcyJsPzA64DcTyZBqCZAYIok7oHhqjfVvRfWVJQSpdQ5uKUZAcdW3yer0WGZBwVSHtZAWlDwEFxY8hZCZAq0QkjUIA5voqrpln356rKlIVMCx6jK0yE78QYgNhFHbMZAHwqeRTwNA7D7RsfMHe4oZBNsX4tREq3DGhVGLIF5lfIuL4IFgZDZD',
      sgtmContainerId: (storeInfoObj.sgtmContainerId as string) || 'GTM-M36SLBVX',
      stapeContainerIdentifier: (storeInfoObj.stapeContainerIdentifier as string) || 'hghvutna',
      stapeContainerApiKey: (storeInfoObj.stapeContainerApiKey as string) || 'ina:hghvutna:2352e5910249217d6690894e11739ae88d5cc74ehghvutna',
      stapeContainerConfig: (storeInfoObj.stapeContainerConfig as string) || 'aWQ9R1RNLU0zNlNMQlZYJmVudj0xJmF1dGg9djd5NTRUZmg1NVlMaUpxUHdGUkZCdw==',
      stapeServerUrl: (storeInfoObj.stapeServerUrl as string) || 'https://gtm.denimisia.com',
      storeInfo: {
        ...s.storeInfo,
        fbPixelId: (storeInfoObj.fbPixelId as string) || '1169596319085146',
        gtmId: (storeInfoObj.gtmId as string) || 'GTM-WTDMTJ8G',
        gaMeasurementId: (storeInfoObj.gaMeasurementId as string) || 'G-DVY271VB28',
        metaCapiToken: (storeInfoObj.metaCapiToken as string) || 'EAAPsLqBOy4IBTFTjlgZCcyJsPzA64DcTyZBqCZAYIok7oHhqjfVvRfWVJQSpdQ5uKUZAcdW3yer0WGZBwVSHtZAWlDwEFxY8hZCZAq0QkjUIA5voqrpln356rKlIVMCx6jK0yE78QYgNhFHbMZAHwqeRTwNA7D7RsfMHe4oZBNsX4tREq3DGhVGLIF5lfIuL4IFgZDZD',
        sgtmContainerId: (storeInfoObj.sgtmContainerId as string) || 'GTM-M36SLBVX',
        stapeContainerIdentifier: (storeInfoObj.stapeContainerIdentifier as string) || 'hghvutna',
        stapeContainerApiKey: (storeInfoObj.stapeContainerApiKey as string) || 'ina:hghvutna:2352e5910249217d6690894e11739ae88d5cc74ehghvutna',
        stapeContainerConfig: (storeInfoObj.stapeContainerConfig as string) || 'aWQ9R1RNLU0zNlNMQlZYJmVudj0xJmF1dGg9djd5NTRUZmg1NVlMaUpxUHdGUkZCdw==',
        stapeServerUrl: (storeInfoObj.stapeServerUrl as string) || 'https://gtm.denimisia.com',
      },
    };
  }

  async updateSettings(dto: UpdateSettingsDto): Promise<ResolvedStoreSettings> {
    const current = await this.getSettings();
    const nextHotSeller = dto.hotSellerConfig
      ? { ...current.hotSellerConfig, ...dto.hotSellerConfig }
      : current.hotSellerConfig;
    const nextHotMeter = dto.hotMeterConfig
      ? { ...current.hotMeterConfig, ...dto.hotMeterConfig }
      : current.hotMeterConfig;
    const nextPopup = dto.recentOrderPopupConfig
      ? { ...current.recentOrderPopupConfig, ...dto.recentOrderPopupConfig }
      : current.recentOrderPopupConfig;
    const nextAffiliate = {
      ...current.affiliateConfig,
      ...(dto.affiliateConfig ?? {}),
      ...(dto.affiliateEnabled !== undefined ? { enabled: dto.affiliateEnabled } : {}),
    };
    const nextStoreInfo = {
      ...current.storeInfo,
      ...(dto.storeInfo ?? {}),
      ...(dto.navbarMenuConfig ? { navbarMenuConfig: dto.navbarMenuConfig } : {}),
      ...(dto.fbPixelId !== undefined ? { fbPixelId: dto.fbPixelId.trim() } : {}),
      ...(dto.gtmId !== undefined ? { gtmId: dto.gtmId.trim() } : {}),
      ...(dto.gaMeasurementId !== undefined ? { gaMeasurementId: dto.gaMeasurementId.trim() } : {}),
      ...(dto.metaCapiToken !== undefined ? { metaCapiToken: dto.metaCapiToken.trim() } : {}),
      ...(dto.sgtmContainerId !== undefined ? { sgtmContainerId: dto.sgtmContainerId.trim() } : {}),
      ...(dto.stapeContainerIdentifier !== undefined ? { stapeContainerIdentifier: dto.stapeContainerIdentifier.trim() } : {}),
      ...(dto.stapeContainerApiKey !== undefined ? { stapeContainerApiKey: dto.stapeContainerApiKey.trim() } : {}),
      ...(dto.stapeContainerConfig !== undefined ? { stapeContainerConfig: dto.stapeContainerConfig.trim() } : {}),
      ...(dto.stapeServerUrl !== undefined ? { stapeServerUrl: dto.stapeServerUrl.trim() } : {}),
    };

    await this.prisma.storeSetting.upsert({
      where: { id: 'singleton' },
      create: {
        id: 'singleton',
        freeShippingThreshold: dto.freeShippingThreshold ?? current.freeShippingThreshold,
        dhakaShippingCost: dto.dhakaShippingCost ?? current.dhakaShippingCost,
        outsideDhakaShippingCost:
          dto.outsideDhakaShippingCost ?? current.outsideDhakaShippingCost,
        returnWindowDays: dto.returnWindowDays ?? current.returnWindowDays,
        supportPhone: dto.supportPhone ?? current.supportPhone,
        supportEmail: dto.supportEmail ?? current.supportEmail,
        lowStockThreshold: dto.lowStockThreshold ?? current.lowStockThreshold,
        hotSellerConfig: nextHotSeller as unknown as Prisma.InputJsonValue,
        hotMeterConfig: nextHotMeter as unknown as Prisma.InputJsonValue,
        recentOrderPopupConfig: nextPopup as unknown as Prisma.InputJsonValue,
        affiliateConfig: nextAffiliate as unknown as Prisma.InputJsonValue,
        storeInfo: nextStoreInfo as unknown as Prisma.InputJsonValue,
      },
      update: {
        ...(dto.freeShippingThreshold !== undefined
          ? { freeShippingThreshold: dto.freeShippingThreshold }
          : {}),
        ...(dto.dhakaShippingCost !== undefined
          ? { dhakaShippingCost: dto.dhakaShippingCost }
          : {}),
        ...(dto.outsideDhakaShippingCost !== undefined
          ? { outsideDhakaShippingCost: dto.outsideDhakaShippingCost }
          : {}),
        ...(dto.returnWindowDays !== undefined ? { returnWindowDays: dto.returnWindowDays } : {}),
        ...(dto.supportPhone !== undefined ? { supportPhone: dto.supportPhone } : {}),
        ...(dto.supportEmail !== undefined ? { supportEmail: dto.supportEmail } : {}),
        ...(dto.lowStockThreshold !== undefined
          ? { lowStockThreshold: dto.lowStockThreshold }
          : {}),
        hotSellerConfig: nextHotSeller as unknown as Prisma.InputJsonValue,
        hotMeterConfig: nextHotMeter as unknown as Prisma.InputJsonValue,
        recentOrderPopupConfig: nextPopup as unknown as Prisma.InputJsonValue,
        affiliateConfig: nextAffiliate as unknown as Prisma.InputJsonValue,
        storeInfo: nextStoreInfo as unknown as Prisma.InputJsonValue,
      },
    });

    return this.getSettings();
  }
}
