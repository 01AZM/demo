'use client';

import { useEffect, useState } from 'react';
import { API_URL } from './constants';

export interface StorePolicies {
  freeShippingThresholdBdt: number;
  dhakaShippingBdt: number;
  outsideDhakaShippingBdt: number;
  returnWindowDays: number;
  supportPhone: string;
  supportEmail: string;
  defaultLowStockThreshold: number;
  hotSellerEnabled: boolean;
  hotMeterEnabled: boolean;
  recentOrderPopup: {
    enabled: boolean;
    demoMode: boolean;
    cities: string[];
    intervalSeconds: number;
  };
  affiliateConfig: {
    enabled: boolean;
    defaultCommissionRate: number;
    attributionWindowDays: number;
    minPayoutBdt: number;
  };
  referralConfig: {
    enabled: boolean;
    friendDiscountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
    friendDiscountValue: number;
    referrerRewardType: 'PERCENTAGE' | 'FIXED_AMOUNT';
    referrerRewardValue: number;
    minOrderAmount: number;
    codePrefix: string;
  };
  navbarMenuVisible: boolean;
  navbarMenuOverHero: boolean;
  gaMeasurementId: string;
}

export const DEFAULT_STORE_POLICIES: StorePolicies = {
  freeShippingThresholdBdt: 1500,
  dhakaShippingBdt: 70,
  outsideDhakaShippingBdt: 130,
  returnWindowDays: 7,
  supportPhone: process.env.NEXT_PUBLIC_SUPPORT_PHONE?.trim() || '+880 1338-523345',
  supportEmail: 'support@denimisia.com',
  defaultLowStockThreshold: 5,
  hotSellerEnabled: true,
  hotMeterEnabled: true,
  navbarMenuVisible: false,
  navbarMenuOverHero: false,
  gaMeasurementId: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-DVY271VB28',
  recentOrderPopup: {
    enabled: true,
    demoMode: false,
    cities: [
      'Uttara',
      'Dhanmondi',
      'Bashundhara R/A',
      'Gulshan',
      'Banani',
      'Mirpur',
      'Mohammadpur',
      'Savar',
      'Chattogram',
      'Rajshahi',
      'Banani DOHS',
      'Baridhara',
      'Badda',
      'Khilgaon',
      'Wari',
      'Motijheel',
      'Narayanganj',
      'Gazipur',
      'Sylhet',
      'Khulna',
    ],
    intervalSeconds: 3,
  },
  affiliateConfig: {
    enabled: true,
    defaultCommissionRate: 0.1,
    attributionWindowDays: 30,
    minPayoutBdt: 500,
  },
  referralConfig: {
    enabled: true,
    friendDiscountType: 'PERCENTAGE',
    friendDiscountValue: 10,
    referrerRewardType: 'PERCENTAGE',
    referrerRewardValue: 10,
    minOrderAmount: 1500,
    codePrefix: 'REF-',
  },
};

let cachedPolicies: StorePolicies | null = null;
let inflightPromise: Promise<StorePolicies> | null = null;

function parseZoneRate(rate: unknown): number | undefined {
  if (typeof rate === 'number' && Number.isFinite(rate) && rate >= 0) return rate;
  if (typeof rate !== 'string') return undefined;
  const m = rate.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function extractZoneShippingRates(raw: Record<string, any>): {
  dhaka?: number;
  outsideDhaka?: number;
} {
  const zones = Array.isArray(raw.shippingZones)
    ? raw.shippingZones
    : Array.isArray(raw.storeInfo?.shippingZones)
      ? raw.storeInfo.shippingZones
      : [];
  let dhaka: number | undefined;
  let outsideDhaka: number | undefined;
  for (const z of zones) {
    if (!z || typeof z !== 'object') continue;
    const name = String(z.name ?? '').toLowerCase();
    const rate = parseZoneRate(z.rate);
    if (rate === undefined) continue;
    if (name.includes('outside') && name.includes('dhaka')) {
      outsideDhaka = rate;
    } else if (name.includes('inside') && name.includes('dhaka')) {
      dhaka = rate;
    }
  }
  return { dhaka, outsideDhaka };
}

function mergePolicies(raw: unknown): StorePolicies {
  if (!raw || typeof raw !== 'object') return DEFAULT_STORE_POLICIES;
  const r = raw as Partial<StorePolicies> & Record<string, any>;
  const zoneRates = extractZoneShippingRates(r);
  const rawThreshold = r.freeShippingThresholdBdt ?? r.freeShippingThreshold;
  const rawDhaka = zoneRates.dhaka ?? r.dhakaShippingBdt ?? r.dhakaShippingCost;
  const rawOutsideDhaka =
    zoneRates.outsideDhaka ?? r.outsideDhakaShippingBdt ?? r.outsideDhakaShippingCost;

  return {
    freeShippingThresholdBdt:
      typeof rawThreshold === 'number' && rawThreshold >= 0
        ? rawThreshold
        : DEFAULT_STORE_POLICIES.freeShippingThresholdBdt,
    dhakaShippingBdt:
      typeof rawDhaka === 'number' && rawDhaka >= 0
        ? rawDhaka
        : DEFAULT_STORE_POLICIES.dhakaShippingBdt,
    outsideDhakaShippingBdt:
      typeof rawOutsideDhaka === 'number' && rawOutsideDhaka >= 0
        ? rawOutsideDhaka
        : DEFAULT_STORE_POLICIES.outsideDhakaShippingBdt,
    returnWindowDays:
      typeof r.returnWindowDays === 'number' && r.returnWindowDays > 0
        ? r.returnWindowDays
        : DEFAULT_STORE_POLICIES.returnWindowDays,
    supportPhone:
      typeof r.supportPhone === 'string' && r.supportPhone.trim()
        ? r.supportPhone.trim()
        : DEFAULT_STORE_POLICIES.supportPhone,
    supportEmail:
      typeof r.supportEmail === 'string' && r.supportEmail.trim()
        ? r.supportEmail.trim()
        : DEFAULT_STORE_POLICIES.supportEmail,
    defaultLowStockThreshold:
      typeof r.defaultLowStockThreshold === 'number' && r.defaultLowStockThreshold >= 0
        ? r.defaultLowStockThreshold
        : DEFAULT_STORE_POLICIES.defaultLowStockThreshold,
    hotSellerEnabled:
      typeof r.hotSellerEnabled === 'boolean'
        ? r.hotSellerEnabled
        : DEFAULT_STORE_POLICIES.hotSellerEnabled,
    hotMeterEnabled:
      typeof r.hotMeterEnabled === 'boolean'
        ? r.hotMeterEnabled
        : DEFAULT_STORE_POLICIES.hotMeterEnabled,
    recentOrderPopup: {
      enabled: r.recentOrderPopup?.enabled ?? DEFAULT_STORE_POLICIES.recentOrderPopup.enabled,
      demoMode: r.recentOrderPopup?.demoMode ?? DEFAULT_STORE_POLICIES.recentOrderPopup.demoMode,
      cities:
        Array.isArray(r.recentOrderPopup?.cities) && r.recentOrderPopup!.cities.length > 0
          ? r.recentOrderPopup!.cities
          : DEFAULT_STORE_POLICIES.recentOrderPopup.cities,
      intervalSeconds:
        typeof r.recentOrderPopup?.intervalSeconds === 'number' &&
        r.recentOrderPopup.intervalSeconds >= 5
          ? r.recentOrderPopup.intervalSeconds
          : DEFAULT_STORE_POLICIES.recentOrderPopup.intervalSeconds,
    },
    affiliateConfig: {
      enabled: r.affiliateConfig?.enabled ?? DEFAULT_STORE_POLICIES.affiliateConfig.enabled,
      defaultCommissionRate:
        typeof r.affiliateConfig?.defaultCommissionRate === 'number'
          ? r.affiliateConfig.defaultCommissionRate
          : DEFAULT_STORE_POLICIES.affiliateConfig.defaultCommissionRate,
      attributionWindowDays:
        typeof r.affiliateConfig?.attributionWindowDays === 'number'
          ? r.affiliateConfig.attributionWindowDays
          : DEFAULT_STORE_POLICIES.affiliateConfig.attributionWindowDays,
      minPayoutBdt:
        typeof r.affiliateConfig?.minPayoutBdt === 'number'
          ? r.affiliateConfig.minPayoutBdt
          : DEFAULT_STORE_POLICIES.affiliateConfig.minPayoutBdt,
    },
    referralConfig: {
      enabled: r.referralConfig?.enabled ?? DEFAULT_STORE_POLICIES.referralConfig.enabled,
      friendDiscountType:
        r.referralConfig?.friendDiscountType === 'FIXED_AMOUNT'
          ? 'FIXED_AMOUNT'
          : DEFAULT_STORE_POLICIES.referralConfig.friendDiscountType,
      friendDiscountValue:
        typeof r.referralConfig?.friendDiscountValue === 'number'
          ? r.referralConfig.friendDiscountValue
          : DEFAULT_STORE_POLICIES.referralConfig.friendDiscountValue,
      referrerRewardType:
        r.referralConfig?.referrerRewardType === 'FIXED_AMOUNT'
          ? 'FIXED_AMOUNT'
          : DEFAULT_STORE_POLICIES.referralConfig.referrerRewardType,
      referrerRewardValue:
        typeof r.referralConfig?.referrerRewardValue === 'number'
          ? r.referralConfig.referrerRewardValue
          : DEFAULT_STORE_POLICIES.referralConfig.referrerRewardValue,
      minOrderAmount:
        typeof r.referralConfig?.minOrderAmount === 'number'
          ? r.referralConfig.minOrderAmount
          : DEFAULT_STORE_POLICIES.referralConfig.minOrderAmount,
      codePrefix:
        typeof r.referralConfig?.codePrefix === 'string' && r.referralConfig.codePrefix
          ? r.referralConfig.codePrefix
          : DEFAULT_STORE_POLICIES.referralConfig.codePrefix,
    },
    navbarMenuVisible:
      typeof r.navbarMenuVisible === 'boolean'
        ? r.navbarMenuVisible
        : typeof r.navbarMenuConfig?.visible === 'boolean'
          ? r.navbarMenuConfig.visible
          : typeof (r.storeInfo as any)?.navbarMenuVisible === 'boolean'
            ? (r.storeInfo as any).navbarMenuVisible
            : typeof (r.storeInfo as any)?.navbarMenuConfig?.visible === 'boolean'
              ? (r.storeInfo as any).navbarMenuConfig.visible
              : DEFAULT_STORE_POLICIES.navbarMenuVisible,
    navbarMenuOverHero:
      typeof r.navbarMenuOverHero === 'boolean'
        ? r.navbarMenuOverHero
        : typeof r.navbarMenuConfig?.showOverHero === 'boolean'
          ? r.navbarMenuConfig.showOverHero
          : typeof (r.storeInfo as any)?.navbarMenuOverHero === 'boolean'
            ? (r.storeInfo as any).navbarMenuOverHero
            : typeof (r.storeInfo as any)?.navbarMenuConfig?.showOverHero === 'boolean'
              ? (r.storeInfo as any).navbarMenuConfig.showOverHero
              : DEFAULT_STORE_POLICIES.navbarMenuOverHero,
    gaMeasurementId:
      (typeof r.gaMeasurementId === 'string' && r.gaMeasurementId.trim()) ||
      (typeof (r.storeInfo as any)?.gaMeasurementId === 'string' && (r.storeInfo as any).gaMeasurementId.trim()) ||
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
      DEFAULT_STORE_POLICIES.gaMeasurementId,
  };
}

export async function getStorePolicies(forceRefresh = false): Promise<StorePolicies> {
  if (!forceRefresh && cachedPolicies) return cachedPolicies;
  if (!forceRefresh && inflightPromise) return inflightPromise;

  inflightPromise = fetch(`${API_URL}/settings/public`, {
    cache: 'no-store',
  })
    .then(async (res) => {
      if (!res.ok) return DEFAULT_STORE_POLICIES;
      const json = await res.json();
      const merged = mergePolicies(json?.data ?? json);
      cachedPolicies = merged;
      return merged;
    })
    .catch(() => DEFAULT_STORE_POLICIES)
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function useStorePolicies(): StorePolicies {
  const [policies, setPolicies] = useState<StorePolicies>(cachedPolicies ?? DEFAULT_STORE_POLICIES);

  useEffect(() => {
    let active = true;
    getStorePolicies().then((resolved) => {
      if (active) setPolicies(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  return policies;
}
