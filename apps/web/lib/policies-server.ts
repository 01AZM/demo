/**
 * Server-side store settings fetcher for Next.js App Router (layout, RSC).
 * No 'use client' boundary, safe to invoke from Server Components.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export interface StorefrontPublicSettings {
  navbarMenuVisible: boolean;
  navbarMenuOverHero: boolean;
  signupPopupEnabled: boolean;
  fbPixelId: string;
  gtmId: string;
  gaMeasurementId: string;
  freeShippingThresholdBdt: number;
  sgtmContainerId: string;
  stapeContainerIdentifier: string;
  stapeServerUrl: string;
}

export async function fetchStoreSettings(): Promise<StorefrontPublicSettings> {
  const fallback: StorefrontPublicSettings = {
    navbarMenuVisible: false,
    navbarMenuOverHero: false,
    signupPopupEnabled: false,
    fbPixelId: '1169596319085146',
    gtmId: 'GTM-WTDMTJ8G',
    gaMeasurementId: 'G-DVY271VB28',
    freeShippingThresholdBdt: 1500,
    sgtmContainerId: 'GTM-M36SLBVX',
    stapeContainerIdentifier: 'hghvutna',
    stapeServerUrl: 'https://gtm.denimisia.com',
  };

  try {
    const res = await fetch(`${API}/settings/public`, {
      next: { revalidate: 15, tags: ['store-settings'] },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return fallback;
    const json = await res.json();
    const data = json?.data ?? json;
    const navMenuCfg = data?.storeInfo?.navbarMenuConfig ?? data?.navbarMenuConfig;
    const isVisible =
      typeof data?.navbarMenuVisible === 'boolean'
        ? data.navbarMenuVisible
        : typeof navMenuCfg?.visible === 'boolean'
          ? navMenuCfg.visible
          : fallback.navbarMenuVisible;
    const isOverHero =
      typeof data?.navbarMenuOverHero === 'boolean'
        ? data.navbarMenuOverHero
        : typeof navMenuCfg?.showOverHero === 'boolean'
          ? navMenuCfg.showOverHero
          : fallback.navbarMenuOverHero;

    const fbPixelId =
      (typeof data?.fbPixelId === 'string' && data.fbPixelId.trim()) ||
      (typeof data?.storeInfo?.fbPixelId === 'string' && data.storeInfo.fbPixelId.trim()) ||
      fallback.fbPixelId;

    const gtmId =
      (typeof data?.gtmId === 'string' && data.gtmId.trim()) ||
      (typeof data?.storeInfo?.gtmId === 'string' && data.storeInfo.gtmId.trim()) ||
      fallback.gtmId;

    const gaMeasurementId =
      (typeof data?.gaMeasurementId === 'string' && data.gaMeasurementId.trim()) ||
      (typeof data?.storeInfo?.gaMeasurementId === 'string' && data.storeInfo.gaMeasurementId.trim()) ||
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
      fallback.gaMeasurementId;

    const rawThreshold = data?.freeShippingThresholdBdt ?? data?.freeShippingThreshold;
    const freeShippingThresholdBdt =
      typeof rawThreshold === 'number' && rawThreshold >= 0
        ? rawThreshold
        : fallback.freeShippingThresholdBdt;

    const sgtmContainerId =
      (typeof data?.sgtmContainerId === 'string' && data.sgtmContainerId.trim()) ||
      (typeof data?.storeInfo?.sgtmContainerId === 'string' && data.storeInfo.sgtmContainerId.trim()) ||
      fallback.sgtmContainerId;

    const stapeContainerIdentifier =
      (typeof data?.stapeContainerIdentifier === 'string' && data.stapeContainerIdentifier.trim()) ||
      (typeof data?.storeInfo?.stapeContainerIdentifier === 'string' && data.storeInfo.stapeContainerIdentifier.trim()) ||
      fallback.stapeContainerIdentifier;

    const stapeServerUrl =
      (typeof data?.stapeServerUrl === 'string' && data.stapeServerUrl.trim()) ||
      (typeof data?.storeInfo?.stapeServerUrl === 'string' && data.storeInfo.stapeServerUrl.trim()) ||
      fallback.stapeServerUrl;

    const signupPopupEnabled =
      typeof data?.signupPopupEnabled === 'boolean'
        ? data.signupPopupEnabled
        : typeof data?.storeInfo?.signupPopupEnabled === 'boolean'
          ? data.storeInfo.signupPopupEnabled
          : fallback.signupPopupEnabled;

    return {
      navbarMenuVisible: isVisible,
      navbarMenuOverHero: isOverHero,
      signupPopupEnabled,
      fbPixelId,
      gtmId,
      gaMeasurementId,
      freeShippingThresholdBdt,
      sgtmContainerId,
      stapeContainerIdentifier,
      stapeServerUrl,
    };
  } catch {
    return fallback;
  }
}
