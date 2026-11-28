'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { adminFetch } from '@/lib/api';
import { Modal, ConfirmModal } from '@/components/modal';
import { IconButton } from '@/components/admin-ui';
import { TaxonomyManager } from '@/components/products/taxonomy-manager';

interface StoreInfo {
  storeName: string;
  contactEmail: string;
  address: string;
  city: string;
  country: string;
  currency: string;
}

interface ShippingZone {
  id: string;
  name: string;
  description: string;
  rate: string;
}

interface PaymentMethod {
  id: string;
  name: string;
  description: string;
  icon: string;
  enabled: boolean;
  featured?: boolean;
  locked?: boolean;
  lockedLabel?: string;
}

interface TeamRole {
  label: string;
  access: string;
  dot: string;
}

interface HotSellerConfigState {
  windowDays: number;
  minUnits: number;
  minOrders: number;
  excludeCancelled: boolean;
  excludeRefunded: boolean;
}

interface HotMeterConfigState {
  enabled: boolean;
  windowDays: number;
  minDataUnits: number;
  popularUnits: number;
  trendingUnits: number;
}

interface RecentOrderPopupConfigState {
  enabled: boolean;
  delayMs: number;
  intervalMs: number;
  maxPerSession: number;
  demoMode: boolean;
  demoLocations: string[];
}

interface AffiliateConfigState {
  enabled: boolean;
  defaultCommissionPct: number;
  attributionWindowDays: number;
  minPayoutBdt: number;
  payoutSchedule: string;
  payoutMethods: string[];
}

interface NavbarMenuConfigState {
  visible: boolean;
  showOverHero: boolean;
}

interface TrackingConfigState {
  fbPixelId: string;
  gtmId: string;
  gaMeasurementId: string;
  metaCapiToken: string;
  sgtmContainerId: string;
  stapeContainerIdentifier: string;
  stapeServerUrl: string;
}

interface CommercePoliciesState {
  freeShippingThreshold: number;
  dhakaShippingCost: number;
  outsideDhakaShippingCost: number;
  returnWindowDays: number;
  supportPhone: string;
  supportEmail: string;
  lowStockThreshold: number;
  hotSellerConfig: HotSellerConfigState;
  hotMeterConfig: HotMeterConfigState;
  recentOrderPopupConfig: RecentOrderPopupConfigState;
  affiliateConfig: AffiliateConfigState;
  navbarMenuConfig: NavbarMenuConfigState;
  signupPopupEnabled: boolean;
  trackingConfig: TrackingConfigState;
}

interface SettingsSnapshot {
  storeInfo: StoreInfo;
  paymentMethods: readonly PaymentMethod[];
  shippingZones: readonly ShippingZone[];
  policies: CommercePoliciesState;
}

const LOCAL_STORAGE_KEY = 'admin-settings-v2';

const DEFAULT_STORE_INFO: StoreInfo = {
  storeName: 'Denimisia',
  contactEmail: 'support@denimisia.com',
  address: 'Plot 42, Block C, Banani, Dhaka 1213, Bangladesh',
  city: 'Dhaka',
  country: 'Bangladesh',
  currency: 'BDT',
};

const DEFAULT_POLICIES: CommercePoliciesState = {
  freeShippingThreshold: 1500,
  dhakaShippingCost: 70,
  outsideDhakaShippingCost: 130,
  returnWindowDays: 7,
  supportPhone: '+880 1338-523345',
  supportEmail: 'support@denimisia.com',
  lowStockThreshold: 5,
  hotSellerConfig: {
    windowDays: 30,
    minUnits: 5,
    minOrders: 3,
    excludeCancelled: true,
    excludeRefunded: true,
  },
  hotMeterConfig: {
    enabled: true,
    windowDays: 14,
    minDataUnits: 3,
    popularUnits: 5,
    trendingUnits: 15,
  },
  recentOrderPopupConfig: {
    enabled: true,
    delayMs: 8000,
    intervalMs: 25000,
    maxPerSession: 3,
    demoMode: false,
    demoLocations: ['Dhaka', 'Chattogram', 'Sylhet'],
  },
  affiliateConfig: {
    enabled: true,
    defaultCommissionPct: 10,
    attributionWindowDays: 30,
    minPayoutBdt: 500,
    payoutSchedule: 'Monthly',
    payoutMethods: ['bKash', 'Nagad', 'Bank Transfer'],
  },
  navbarMenuConfig: {
    visible: true,
    showOverHero: true,
  },
  signupPopupEnabled: false,
  trackingConfig: {
    fbPixelId: '1169596319085146',
    gtmId: 'GTM-WTDMTJ8G',
    gaMeasurementId: 'G-DVY271VB28',
    metaCapiToken:
      'EAAPsLqBOy4IBTFTjlgZCcyJsPzA64DcTyZBqCZAYIok7oHhqjfVvRfWVJQSpdQ5uKUZAcdW3yer0WGZBwVSHtZAWlDwEFxY8hZCZAq0QkjUIA5voqrpln356rKlIVMCx6jK0yE78QYgNhFHbMZAHwqeRTwNA7D7RsfMHe4oZBNsX4tREq3DGhVGLIF5lfIuL4IFgZDZD',
    sgtmContainerId: 'GTM-M36SLBVX',
    stapeContainerIdentifier: 'hghvutna',
    stapeServerUrl: 'https://gtm.denimisia.com',
  },
};

const CURRENCY_OPTIONS: ReadonlyArray<string> = [
  'BDT',
  'USD ($)',
  'EUR (€)',
];

const TEAM_ROLES: ReadonlyArray<TeamRole> = [
  { label: 'Owner', access: 'Full Access', dot: 'bg-primary' },
  { label: 'Manager', access: 'Limited', dot: 'bg-secondary' },
  { label: 'Support', access: 'Orders Only', dot: 'bg-surface-container-high' },
];

const DEFAULT_SHIPPING_ZONES: ReadonlyArray<ShippingZone> = [
  {
    id: 'inside-dhaka',
    name: 'Inside Dhaka',
    description: 'Delivery within 24-48 hours',
    rate: 'BDT 70.00',
  },
  {
    id: 'outside-dhaka',
    name: 'Outside Dhaka',
    description: 'Standard delivery (3-5 business days)',
    rate: 'BDT 130.00',
  },
  {
    id: 'international',
    name: 'International Express',
    description: 'DHL/FedEx tracked shipping',
    rate: 'BDT 2,400.00',
  },
];

const DEFAULT_PAYMENT_METHODS: ReadonlyArray<PaymentMethod> = [
  {
    id: 'bkash',
    name: 'bKash Merchant',
    description: 'Active & Verified',
    icon: 'account_balance_wallet',
    enabled: true,
    featured: true,
  },
  {
    id: 'cod',
    name: 'Cash On Delivery',
    description: 'Enabled for specific zones',
    icon: 'local_atm',
    enabled: true,
  },
  {
    id: 'cards',
    name: 'Credit/Debit Cards',
    description: 'Requires SSLCommerz integration',
    icon: 'credit_card',
    enabled: false,
    locked: true,
    lockedLabel: 'Setup Required',
  },
];

function clonePolicies(p: CommercePoliciesState): CommercePoliciesState {
  return {
    ...p,
    hotSellerConfig: { ...p.hotSellerConfig },
    hotMeterConfig: { ...p.hotMeterConfig },
    recentOrderPopupConfig: {
      ...p.recentOrderPopupConfig,
      demoLocations: [...p.recentOrderPopupConfig.demoLocations],
    },
    affiliateConfig: {
      ...p.affiliateConfig,
      payoutMethods: [...p.affiliateConfig.payoutMethods],
    },
    navbarMenuConfig: {
      visible: p.navbarMenuConfig?.visible ?? true,
      showOverHero: p.navbarMenuConfig?.showOverHero ?? true,
    },
    trackingConfig: {
      fbPixelId: p.trackingConfig?.fbPixelId ?? '1169596319085146',
      gtmId: p.trackingConfig?.gtmId ?? 'GTM-WTDMTJ8G',
      gaMeasurementId: p.trackingConfig?.gaMeasurementId ?? 'G-DVY271VB28',
      metaCapiToken:
        p.trackingConfig?.metaCapiToken ??
        DEFAULT_POLICIES.trackingConfig.metaCapiToken,
      sgtmContainerId: p.trackingConfig?.sgtmContainerId ?? 'GTM-M36SLBVX',
      stapeContainerIdentifier: p.trackingConfig?.stapeContainerIdentifier ?? 'hghvutna',
      stapeServerUrl: p.trackingConfig?.stapeServerUrl ?? 'https://gtm.denimisia.com',
    },
  };
}

function cloneSnapshot(snap: SettingsSnapshot): SettingsSnapshot {
  return {
    storeInfo: { ...snap.storeInfo },
    paymentMethods: snap.paymentMethods.map((m) => ({ ...m })),
    shippingZones: snap.shippingZones.map((z) => ({ ...z })),
    policies: clonePolicies(snap.policies),
  };
}

function loadLocalSnapshot(): SettingsSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SettingsSnapshot>;
    if (!parsed.storeInfo || !parsed.paymentMethods || !parsed.shippingZones) {
      return null;
    }
    return {
      storeInfo: parsed.storeInfo,
      paymentMethods: parsed.paymentMethods,
      shippingZones: parsed.shippingZones,
      policies: parsed.policies ? clonePolicies({ ...DEFAULT_POLICIES, ...parsed.policies }) : clonePolicies(DEFAULT_POLICIES),
    };
  } catch {
    return null;
  }
}

export default function SettingsPage() {
  const { data: session } = useSession();
  const token = session?.accessToken;

  const [storeInfo, setStoreInfo] = useState<StoreInfo>(DEFAULT_STORE_INFO);
  const [paymentMethods, setPaymentMethods] = useState<ReadonlyArray<PaymentMethod>>(
    DEFAULT_PAYMENT_METHODS,
  );
  const [shippingZones, setShippingZones] = useState<ReadonlyArray<ShippingZone>>(
    DEFAULT_SHIPPING_ZONES,
  );
  const [policies, setPolicies] = useState<CommercePoliciesState>(() =>
    clonePolicies(DEFAULT_POLICIES),
  );
  const [originalSnapshot, setOriginalSnapshot] = useState<SettingsSnapshot>({
    storeInfo: DEFAULT_STORE_INFO,
    paymentMethods: DEFAULT_PAYMENT_METHODS,
    shippingZones: DEFAULT_SHIPPING_ZONES,
    policies: DEFAULT_POLICIES,
  });
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveTone, setSaveTone] = useState<'info' | 'success' | 'error'>('info');
  const [isSaving, setIsSaving] = useState(false);
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [editZone, setEditZone] = useState<ShippingZone | null>(null);
  const [deleteZoneTarget, setDeleteZoneTarget] = useState<ShippingZone | null>(null);

  useEffect(() => {
    const local = loadLocalSnapshot();
    if (local) {
      setStoreInfo(local.storeInfo);
      setPaymentMethods(local.paymentMethods);
      setShippingZones(local.shippingZones);
      setPolicies(local.policies);
      setOriginalSnapshot(cloneSnapshot(local));
    }

    if (!token) return;
    let active = true;
    adminFetch<{
      freeShippingThreshold?: number;
      dhakaShippingCost?: number;
      outsideDhakaShippingCost?: number;
      returnWindowDays?: number;
      supportPhone?: string;
      supportEmail?: string;
      lowStockThreshold?: number;
      hotSellerConfig?: Partial<HotSellerConfigState>;
      hotMeterConfig?: Partial<HotMeterConfigState>;
      recentOrderPopupConfig?: Partial<RecentOrderPopupConfigState>;
      affiliateConfig?: Partial<AffiliateConfigState>;
      storeInfo?: Partial<{
        storeInfo: StoreInfo;
        paymentMethods: PaymentMethod[];
        shippingZones: ShippingZone[];
      }> & Partial<StoreInfo>;
    }>('/settings', token)
      .then((remote) => {
        if (!active || !remote) return;
        const remotePolicies: CommercePoliciesState = {
          freeShippingThreshold:
            remote.freeShippingThreshold ?? DEFAULT_POLICIES.freeShippingThreshold,
          dhakaShippingCost:
            remote.dhakaShippingCost ?? DEFAULT_POLICIES.dhakaShippingCost,
          outsideDhakaShippingCost:
            remote.outsideDhakaShippingCost ?? DEFAULT_POLICIES.outsideDhakaShippingCost,
          returnWindowDays:
            remote.returnWindowDays ?? DEFAULT_POLICIES.returnWindowDays,
          supportPhone: remote.supportPhone ?? DEFAULT_POLICIES.supportPhone,
          supportEmail: remote.supportEmail ?? DEFAULT_POLICIES.supportEmail,
          lowStockThreshold:
            remote.lowStockThreshold ?? DEFAULT_POLICIES.lowStockThreshold,
          hotSellerConfig: {
            ...DEFAULT_POLICIES.hotSellerConfig,
            ...(remote.hotSellerConfig ?? {}),
          },
          hotMeterConfig: {
            ...DEFAULT_POLICIES.hotMeterConfig,
            ...(remote.hotMeterConfig ?? {}),
          },
          recentOrderPopupConfig: {
            ...DEFAULT_POLICIES.recentOrderPopupConfig,
            ...(remote.recentOrderPopupConfig ?? {}),
          },
          affiliateConfig: {
            ...DEFAULT_POLICIES.affiliateConfig,
            ...(remote.affiliateConfig ?? {}),
          },
          navbarMenuConfig: {
            visible:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.navbarMenuConfig === 'object' &&
              (remote.storeInfo as Record<string, unknown>).navbarMenuConfig !== null &&
              typeof ((remote.storeInfo as Record<string, unknown>).navbarMenuConfig as Record<string, unknown>).visible === 'boolean'
                ? Boolean(((remote.storeInfo as Record<string, unknown>).navbarMenuConfig as Record<string, unknown>).visible)
                : typeof (remote.storeInfo as Record<string, unknown> | undefined)?.navbarMenuVisible === 'boolean'
                  ? Boolean((remote.storeInfo as Record<string, unknown>).navbarMenuVisible)
                  : DEFAULT_POLICIES.navbarMenuConfig.visible,
            showOverHero:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.navbarMenuConfig === 'object' &&
              (remote.storeInfo as Record<string, unknown>).navbarMenuConfig !== null &&
              typeof ((remote.storeInfo as Record<string, unknown>).navbarMenuConfig as Record<string, unknown>).showOverHero === 'boolean'
                ? Boolean(((remote.storeInfo as Record<string, unknown>).navbarMenuConfig as Record<string, unknown>).showOverHero)
                : typeof (remote.storeInfo as Record<string, unknown> | undefined)?.navbarMenuOverHero === 'boolean'
                  ? Boolean((remote.storeInfo as Record<string, unknown>).navbarMenuOverHero)
                  : DEFAULT_POLICIES.navbarMenuConfig.showOverHero,
          },
          signupPopupEnabled:
            typeof (remote.storeInfo as Record<string, unknown> | undefined)?.signupPopupEnabled === 'boolean'
              ? Boolean((remote.storeInfo as Record<string, unknown>).signupPopupEnabled)
              : typeof (remote as unknown as Record<string, unknown>)?.signupPopupEnabled === 'boolean'
                ? Boolean((remote as unknown as Record<string, unknown>).signupPopupEnabled)
                : DEFAULT_POLICIES.signupPopupEnabled,
          trackingConfig: {
            fbPixelId:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.fbPixelId === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).fbPixelId)
                : typeof (remote as any).fbPixelId === 'string'
                  ? String((remote as any).fbPixelId)
                  : DEFAULT_POLICIES.trackingConfig.fbPixelId,
            gtmId:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.gtmId === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).gtmId)
                : typeof (remote as any).gtmId === 'string'
                  ? String((remote as any).gtmId)
                  : DEFAULT_POLICIES.trackingConfig.gtmId,
            gaMeasurementId:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.gaMeasurementId === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).gaMeasurementId)
                : typeof (remote as any).gaMeasurementId === 'string'
                  ? String((remote as any).gaMeasurementId)
                  : DEFAULT_POLICIES.trackingConfig.gaMeasurementId,
            metaCapiToken:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.metaCapiToken === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).metaCapiToken)
                : typeof (remote as any).metaCapiToken === 'string'
                  ? String((remote as any).metaCapiToken)
                  : DEFAULT_POLICIES.trackingConfig.metaCapiToken,
            sgtmContainerId:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.sgtmContainerId === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).sgtmContainerId)
                : typeof (remote as any).sgtmContainerId === 'string'
                  ? String((remote as any).sgtmContainerId)
                  : DEFAULT_POLICIES.trackingConfig.sgtmContainerId,
            stapeContainerIdentifier:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.stapeContainerIdentifier === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).stapeContainerIdentifier)
                : typeof (remote as any).stapeContainerIdentifier === 'string'
                  ? String((remote as any).stapeContainerIdentifier)
                  : DEFAULT_POLICIES.trackingConfig.stapeContainerIdentifier,
            stapeServerUrl:
              typeof (remote.storeInfo as Record<string, unknown> | undefined)?.stapeServerUrl === 'string'
                ? String((remote.storeInfo as Record<string, unknown>).stapeServerUrl)
                : typeof (remote as any).stapeServerUrl === 'string'
                  ? String((remote as any).stapeServerUrl)
                  : DEFAULT_POLICIES.trackingConfig.stapeServerUrl,
          },
        };
        const nestedStoreInfo =
          remote.storeInfo && 'storeInfo' in remote.storeInfo && remote.storeInfo.storeInfo
            ? remote.storeInfo.storeInfo
            : local?.storeInfo ?? DEFAULT_STORE_INFO;
        const nestedMethods =
          remote.storeInfo && Array.isArray(remote.storeInfo.paymentMethods)
            ? remote.storeInfo.paymentMethods
            : local?.paymentMethods ?? DEFAULT_PAYMENT_METHODS;
        const nestedZones =
          remote.storeInfo && Array.isArray(remote.storeInfo.shippingZones)
            ? remote.storeInfo.shippingZones
            : local?.shippingZones ?? DEFAULT_SHIPPING_ZONES;

        const nextSnap: SettingsSnapshot = {
          storeInfo: nestedStoreInfo,
          paymentMethods: nestedMethods,
          shippingZones: nestedZones,
          policies: remotePolicies,
        };
        setStoreInfo(nextSnap.storeInfo);
        setPaymentMethods(nextSnap.paymentMethods);
        setShippingZones(nextSnap.shippingZones);
        setPolicies(clonePolicies(nextSnap.policies));
        setOriginalSnapshot(cloneSnapshot(nextSnap));
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(nextSnap));
        }
      })
      .catch(() => {
        // Keep local fallback if API unavailable
      });

    return () => {
      active = false;
    };
  }, [token]);

  const updateStoreField = <K extends keyof StoreInfo>(field: K, value: StoreInfo[K]) => {
    setStoreInfo((prev) => ({ ...prev, [field]: value }));
  };

  const updatePolicyField = <K extends keyof CommercePoliciesState>(
    field: K,
    value: CommercePoliciesState[K],
  ) => {
    setPolicies((prev) => ({ ...prev, [field]: value }));
  };

  const togglePayment = (id: string) => {
    setPaymentMethods((prev) =>
      prev.map((method) =>
        method.id === id && !method.locked ? { ...method, enabled: !method.enabled } : method,
      ),
    );
  };

  const addZone = (zone: Omit<ShippingZone, 'id'>) => {
    const id = zone.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now();
    setShippingZones((prev) => [...prev, { ...zone, id }]);
  };

  const updateZone = (updated: ShippingZone) => {
    setShippingZones((prev) => prev.map((z) => (z.id === updated.id ? updated : z)));
  };

  const removeZone = (id: string) => {
    setShippingZones((prev) => prev.filter((z) => z.id !== id));
  };

  const persistLocally = (snap: SettingsSnapshot): void => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snap));
  };

  const showMessage = (message: string, tone: 'info' | 'success' | 'error', ttl = 3500): void => {
    setSaveMessage(message);
    setSaveTone(tone);
    window.setTimeout(() => setSaveMessage(null), ttl);
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveMessage(null);
    const parseZoneRate = (rate: string): number | undefined => {
      const m = rate.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
      if (!m) return undefined;
      const n = Number(m[1]);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };
    const dhakaZone = shippingZones.find((z) => {
      const n = z.name.toLowerCase();
      return n.includes('inside') && n.includes('dhaka');
    });
    const outsideZone = shippingZones.find((z) => {
      const n = z.name.toLowerCase();
      return n.includes('outside') && n.includes('dhaka');
    });
    const zoneDhakaCost = dhakaZone ? parseZoneRate(dhakaZone.rate) : undefined;
    const zoneOutsideCost = outsideZone ? parseZoneRate(outsideZone.rate) : undefined;

    const nextPolicies = {
      ...policies,
      ...(zoneDhakaCost !== undefined ? { dhakaShippingCost: zoneDhakaCost } : {}),
      ...(zoneOutsideCost !== undefined ? { outsideDhakaShippingCost: zoneOutsideCost } : {}),
    };
    const localSnapshot: SettingsSnapshot = {
      storeInfo,
      paymentMethods,
      shippingZones,
      policies: nextPolicies,
    };
    const apiPayload = {
      freeShippingThreshold: Number(nextPolicies.freeShippingThreshold) || 0,
      dhakaShippingCost: Number(nextPolicies.dhakaShippingCost) || 0,
      outsideDhakaShippingCost: Number(nextPolicies.outsideDhakaShippingCost) || 0,
      returnWindowDays: Math.max(1, Number(policies.returnWindowDays) || 7),
      supportPhone: policies.supportPhone.trim(),
      supportEmail: policies.supportEmail.trim() || 'support@denimisia.com',
      lowStockThreshold: Math.max(0, Number(policies.lowStockThreshold) || 0),
      hotSellerConfig: policies.hotSellerConfig,
      hotMeterConfig: policies.hotMeterConfig,
      recentOrderPopupConfig: policies.recentOrderPopupConfig,
      affiliateConfig: policies.affiliateConfig,
      storeInfo: {
        ...(typeof originalSnapshot?.storeInfo === 'object' ? originalSnapshot.storeInfo : {}),
        storeInfo,
        paymentMethods,
        shippingZones,
        navbarMenuConfig: policies.navbarMenuConfig,
        navbarMenuVisible: policies.navbarMenuConfig.visible,
        navbarMenuOverHero: policies.navbarMenuConfig.showOverHero,
        signupPopupEnabled: policies.signupPopupEnabled,
        fbPixelId: policies.trackingConfig.fbPixelId.trim(),
        gtmId: policies.trackingConfig.gtmId.trim(),
        gaMeasurementId: policies.trackingConfig.gaMeasurementId.trim(),
        metaCapiToken: policies.trackingConfig.metaCapiToken.trim(),
        sgtmContainerId: policies.trackingConfig.sgtmContainerId.trim(),
        stapeContainerIdentifier: policies.trackingConfig.stapeContainerIdentifier.trim(),
        stapeServerUrl: policies.trackingConfig.stapeServerUrl.trim(),
      },
    };
    try {
      await adminFetch('/settings', token, {
        method: 'PATCH',
        body: JSON.stringify(apiPayload),
      });
      persistLocally(localSnapshot);
      setOriginalSnapshot(cloneSnapshot(localSnapshot));
      showMessage('Saved to database & synced with storefront', 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unexpected error';
      showMessage(`Failed: ${message}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    const snap = cloneSnapshot(originalSnapshot);
    setStoreInfo(snap.storeInfo);
    setPaymentMethods(snap.paymentMethods);
    setShippingZones(snap.shippingZones);
    setPolicies(clonePolicies(snap.policies));
    showMessage('Changes discarded', 'info', 2500);
  };

  return (
    <div className="max-w-[1400px]">
      <div className="mb-12">
        <h2 className="mb-2 font-headline text-4xl font-semibold tracking-tight text-on-surface">
          STORE SETTINGS
        </h2>
        <p className="text-[10px] font-medium uppercase tracking-wide text-secondary">
          Configure your Digital Atelier environment
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12">
        {/* STORE INFORMATION */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 shadow-sm lg:col-span-8">
          <div className="mb-8 flex items-center gap-4">
            <span className="material-symbols-outlined text-primary">storefront</span>
            <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
              Store Information
            </h3>
          </div>

          <div className="space-y-8">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
              <FieldInput
                label="Store Name"
                type="text"
                value={storeInfo.storeName}
                onChange={(value) => updateStoreField('storeName', value)}
              />
              <FieldInput
                label="Contact Email"
                type="email"
                value={storeInfo.contactEmail}
                onChange={(value) => updateStoreField('contactEmail', value)}
              />
            </div>

            <FieldInput
              label="Primary Warehouse Address"
              type="text"
              value={storeInfo.address}
              onChange={(value) => updateStoreField('address', value)}
            />

            <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
              <FieldInput
                label="City"
                type="text"
                value={storeInfo.city}
                onChange={(value) => updateStoreField('city', value)}
              />
              <FieldInput
                label="Country"
                type="text"
                value={storeInfo.country}
                onChange={(value) => updateStoreField('country', value)}
              />
              <div>
                <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
                  Currency
                </label>
                <select
                  value={storeInfo.currency}
                  onChange={(e) => updateStoreField('currency', e.target.value)}
                  className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface transition-colors focus:border-primary focus:ring-0"
                >
                  {CURRENCY_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </section>

        {/* TEAM ROLES + EDITORIAL CARD */}
        <section className="space-y-8 lg:col-span-4">
          <div className="rounded-sm bg-surface-container-low p-8">
            <h3 className="mb-6 flex items-center gap-3 font-headline text-xs font-semibold uppercase tracking-[0.15em] text-on-surface">
              <span className="material-symbols-outlined text-sm">admin_panel_settings</span>
              Team Roles
            </h3>
            <div className="space-y-4">
              {TEAM_ROLES.map((role) => (
                <div
                  key={role.label}
                  className="flex items-center justify-between rounded-sm bg-surface-container-lowest p-3"
                >
                  <div className="flex items-center gap-3">
                    <div className={`h-2 w-2 rounded-full ${role.dot}`} />
                    <span className="text-xs font-medium uppercase tracking-wider text-on-surface">
                      {role.label}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold uppercase text-secondary">
                    {role.access}
                  </span>
                </div>
              ))}
            </div>
            <Link
              href="/system/users"
              className="mt-6 block w-full border border-outline-variant/20 py-3 text-center text-[10px] font-bold uppercase tracking-widest text-on-surface transition-colors hover:bg-surface-container-lowest"
            >
              Manage Permissions
            </Link>
          </div>
        </section>

        {/* SHIPPING ZONES */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-6">
          <div className="mb-8 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <span className="material-symbols-outlined text-primary">local_shipping</span>
              <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
                Shipping Zones
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setZoneModalOpen(true)}
              className="text-[10px] font-bold uppercase tracking-widest text-primary"
            >
              + Add Zone
            </button>
          </div>
          <div className="space-y-6">
            {shippingZones.map((zone, idx) => (
              <div
                key={zone.id}
                className={
                  idx < shippingZones.length - 1
                    ? 'border-b border-outline-variant/15 pb-4'
                    : 'pb-4'
                }
              >
                <div className="mb-2 flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">
                      {zone.name}
                    </h4>
                    <p className="text-[10px] text-secondary">{zone.description}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-headline text-xs font-semibold text-on-surface">
                      {zone.rate}
                    </span>
                    <IconButton
                      icon="edit"
                      label={`Edit ${zone.name}`}
                      onClick={() => setEditZone(zone)}
                    />
                    <IconButton
                      icon="delete"
                      label={`Delete ${zone.name}`}
                      tone="danger"
                      onClick={() => setDeleteZoneTarget(zone)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* PAYMENT METHODS */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-6">
          <div className="mb-8 flex items-center gap-4">
            <span className="material-symbols-outlined text-primary">payments</span>
            <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
              Payment Methods
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-4">
            {paymentMethods.map((method) => {
              if (method.featured) {
                return (
                  <div
                    key={method.id}
                    className="flex items-center justify-between border-l-2 border-primary bg-surface-container-low p-4"
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-container-lowest">
                        <span className="material-symbols-outlined text-primary">
                          {method.icon}
                        </span>
                      </div>
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">
                          {method.name}
                        </h4>
                        <p className="text-[10px] text-secondary">{method.description}</p>
                      </div>
                    </div>
                    <span
                      className="material-symbols-outlined text-sm text-primary"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      check_circle
                    </span>
                  </div>
                );
              }

              if (method.locked) {
                return (
                  <div
                    key={method.id}
                    className="flex items-center justify-between border border-outline-variant/15 bg-surface-container-lowest p-4 opacity-50 grayscale"
                  >
                    <div className="flex items-center gap-4">
                      <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-container-low">
                        <span className="material-symbols-outlined text-secondary">
                          {method.icon}
                        </span>
                      </div>
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">
                          {method.name}
                        </h4>
                        <p className="text-[10px] text-secondary">{method.description}</p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-tighter text-on-surface">
                      {method.lockedLabel ?? 'Setup Required'}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={method.id}
                  className="flex items-center justify-between border border-outline-variant/15 bg-surface-container-lowest p-4"
                >
                  <div className="flex items-center gap-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-container-low">
                      <span className="material-symbols-outlined text-secondary">
                        {method.icon}
                      </span>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-on-surface">
                        {method.name}
                      </h4>
                      <p className="text-[10px] text-secondary">{method.description}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePayment(method.id)}
                    aria-label={`Toggle ${method.name}`}
                    className={`relative h-4 w-8 rounded-full transition-colors ${
                      method.enabled ? 'bg-primary/20' : 'bg-surface-container-high'
                    }`}
                  >
                    <div
                      className={`absolute top-0 h-4 w-4 rounded-full transition-all ${
                        method.enabled ? 'right-0 bg-primary' : 'left-0 bg-secondary'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* STOREFRONT NAVBAR & NAVIGATION MENU */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-8 sm:p-10 lg:col-span-12">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="material-symbols-outlined text-primary text-2xl">menu</span>
              <div>
                <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
                  Navbar &amp; Storefront Navigation Menu
                </h3>
                <p className="text-[11px] text-secondary mt-0.5">
                  Control whether the storefront header navigation menu is open (displayed) or hidden for all shoppers.
                </p>
              </div>
            </div>

            {/* Main Hide / Open Toggle Switch */}
            <div className="flex items-center gap-3">
              <span
                className={`text-xs font-bold uppercase tracking-wider ${
                  policies.navbarMenuConfig.visible ? 'text-primary' : 'text-secondary'
                }`}
              >
                {policies.navbarMenuConfig.visible ? 'OPEN (VISIBLE)' : 'HIDDEN'}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const nextCfg = {
                    ...policies.navbarMenuConfig,
                    visible: !policies.navbarMenuConfig.visible,
                  };
                  const nextPolicies = { ...policies, navbarMenuConfig: nextCfg };
                  updatePolicyField('navbarMenuConfig', nextCfg);
                  persistLocally({
                    storeInfo,
                    paymentMethods,
                    shippingZones,
                    policies: nextPolicies,
                  });
                  if (token) {
                    try {
                      await adminFetch('/settings', token, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          navbarMenuConfig: nextCfg,
                          storeInfo: {
                            ...(typeof originalSnapshot?.storeInfo === 'object' ? originalSnapshot.storeInfo : {}),
                            navbarMenuConfig: nextCfg,
                            navbarMenuVisible: nextCfg.visible,
                            navbarMenuOverHero: nextCfg.showOverHero,
                          },
                        }),
                      });
                    } catch {}
                  }
                }}
                aria-pressed={policies.navbarMenuConfig.visible}
                title={`Navbar menu is currently ${policies.navbarMenuConfig.visible ? 'OPEN' : 'HIDDEN'}. Click to toggle.`}
                className={`relative h-6 w-12 rounded-full transition-colors ${
                  policies.navbarMenuConfig.visible ? 'bg-primary' : 'bg-surface-container-high'
                }`}
              >
                <div
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    policies.navbarMenuConfig.visible ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 border-t border-outline-variant/15 pt-6 md:grid-cols-2">
            {/* Status description card */}
            <div className="rounded-sm border border-outline-variant/15 bg-surface-container-low p-5">
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    policies.navbarMenuConfig.visible ? 'bg-emerald-500 animate-pulse' : 'bg-secondary'
                  }`}
                />
                <span className="text-xs font-bold uppercase tracking-wider text-on-surface">
                  Navbar Menu Status: {policies.navbarMenuConfig.visible ? 'Open' : 'Hidden'}
                </span>
              </div>
              <p className="text-[11px] text-secondary leading-relaxed">
                {policies.navbarMenuConfig.visible
                  ? 'Storefront navigation links (Shop, Collections, Series, About) and mobile drawer menu are OPEN and visible to shoppers.'
                  : 'Storefront navigation links are HIDDEN. Shoppers see only the atelier logo, search icon, and cart.'}
              </p>
              <div className="mt-4">
                <Link
                  href="/catalog/nav-menu"
                  className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-primary hover:underline"
                >
                  Manage Menu Items &amp; Links in Nav Menu →
                </Link>
              </div>
            </div>

            {/* Secondary Option: Over Hero Banner Visibility */}
            <div className="rounded-sm border border-outline-variant/15 bg-surface-container-low p-5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-on-surface">
                  Visible Over Hero Banner
                </span>
                <label className="flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policies.navbarMenuConfig.showOverHero}
                    disabled={!policies.navbarMenuConfig.visible}
                    onChange={(e) =>
                      updatePolicyField('navbarMenuConfig', {
                        ...policies.navbarMenuConfig,
                        showOverHero: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded accent-primary"
                  />
                  <span>Always Open</span>
                </label>
              </div>
              <p className="text-[11px] text-secondary leading-relaxed">
                When enabled, menu links remain clearly readable directly on top of the homepage hero banner on first load without scrolling.
              </p>
            </div>
          </div>

          {/* 20% Off First-Order Signup Popup Toggle */}
          <div className="mt-6 flex flex-col justify-between gap-4 border-t border-outline-variant/15 pt-6 sm:flex-row sm:items-center">
            <div>
              <h4 className="font-headline text-xs font-semibold uppercase tracking-[0.15em] text-on-surface">
                20% Off First-Order Signup Popup
              </h4>
              <p className="text-[11px] text-secondary">
                Show or hide the &ldquo;Get 20% off your first order&rdquo; lead-capture popup &amp; side sticker on the storefront. Turned OFF by default.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-semibold uppercase tracking-wider text-secondary">
                {policies.signupPopupEnabled ? 'ON (Visible)' : 'OFF (Hidden)'}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const nextVal = !policies.signupPopupEnabled;
                  const nextPolicies = { ...policies, signupPopupEnabled: nextVal };
                  updatePolicyField('signupPopupEnabled', nextVal);
                  persistLocally({
                    storeInfo,
                    paymentMethods,
                    shippingZones,
                    policies: nextPolicies,
                  });
                  if (token) {
                    try {
                      await adminFetch('/settings', token, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          storeInfo: {
                            ...(typeof originalSnapshot?.storeInfo === 'object' ? originalSnapshot.storeInfo : {}),
                            signupPopupEnabled: nextVal,
                          },
                        }),
                      });
                    } catch {}
                  }
                }}
                aria-pressed={policies.signupPopupEnabled}
                title={`20% Off Signup Popup is currently ${policies.signupPopupEnabled ? 'ON' : 'OFF'}. Click to toggle.`}
                className={`relative h-6 w-12 rounded-full transition-colors ${
                  policies.signupPopupEnabled ? 'bg-primary' : 'bg-surface-container-high'
                }`}
              >
                <div
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    policies.signupPopupEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* STOREFRONT POLICIES & SUPPORT */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-12">
          <div className="mb-8 flex items-center gap-4">
            <span className="material-symbols-outlined text-primary">policy</span>
            <div>
              <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
                Storefront Shipping, Returns & Support Policies
              </h3>
              <p className="text-[11px] text-secondary">
                Drives storefront checkout calculations, cart free-shipping progress, PDP copy, and contact details.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <div>
              <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
                Free Shipping Threshold (BDT)
              </label>
              <input
                type="number"
                min={0}
                value={policies.freeShippingThreshold}
                onChange={(e) =>
                  updatePolicyField('freeShippingThreshold', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:ring-0"
              />
            </div>
            <div>
              <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
                Return / Exchange Window (Days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={policies.returnWindowDays}
                onChange={(e) =>
                  updatePolicyField('returnWindowDays', Math.max(1, Number(e.target.value) || 7))
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:ring-0"
              />
            </div>
            <div>
              <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
                Public Support Email
              </label>
              <input
                type="email"
                value={policies.supportEmail}
                onChange={(e) => updatePolicyField('supportEmail', e.target.value)}
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:ring-0"
              />
            </div>
            <div>
              <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
                Public Support Phone (Optional)
              </label>
              <input
                type="text"
                value={policies.supportPhone}
                onChange={(e) => updatePolicyField('supportPhone', e.target.value)}
                placeholder="+8801..."
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:ring-0"
              />
            </div>
            <div>
              <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
                Default Low-Stock Warning Threshold (units)
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                value={policies.lowStockThreshold}
                onChange={(e) =>
                  updatePolicyField('lowStockThreshold', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:ring-0"
              />
            </div>
          </div>
        </section>

        {/* DISCOVERY, URGENCY & SOCIAL PROOF CONTROLS */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-6">
          <div className="mb-8 flex items-center gap-4">
            <span className="material-symbols-outlined text-primary">local_fire_department</span>
            <div>
              <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
                Hot Seller, Hot Meter & Order Popup
              </h3>
              <p className="text-[11px] text-secondary">
                Controls badge thresholds and recent-purchase notifications.
              </p>
            </div>
          </div>

          <div className="space-y-6">
            <div className="border-b border-outline-variant/15 pb-4">
              <p className="mb-3 text-xs font-bold uppercase tracking-wider text-on-surface">
                Hot Seller Auto-Criteria
              </p>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Window (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={policies.hotSellerConfig.windowDays}
                    onChange={(e) =>
                      updatePolicyField('hotSellerConfig', {
                        ...policies.hotSellerConfig,
                        windowDays: Math.max(1, Number(e.target.value) || 30),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Min Units Sold
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={policies.hotSellerConfig.minUnits}
                    onChange={(e) =>
                      updatePolicyField('hotSellerConfig', {
                        ...policies.hotSellerConfig,
                        minUnits: Math.max(1, Number(e.target.value) || 5),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Min Orders
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={policies.hotSellerConfig.minOrders}
                    onChange={(e) =>
                      updatePolicyField('hotSellerConfig', {
                        ...policies.hotSellerConfig,
                        minOrders: Math.max(1, Number(e.target.value) || 3),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
              </div>
            </div>

            <div className="border-b border-outline-variant/15 pb-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-on-surface">
                  Hot Meter (Storefront PDP Indicator)
                </p>
                <label className="flex items-center gap-2 text-xs text-secondary">
                  <input
                    type="checkbox"
                    checked={policies.hotMeterConfig.enabled}
                    onChange={(e) =>
                      updatePolicyField('hotMeterConfig', {
                        ...policies.hotMeterConfig,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  Enabled
                </label>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Window (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={policies.hotMeterConfig.windowDays}
                    onChange={(e) =>
                      updatePolicyField('hotMeterConfig', {
                        ...policies.hotMeterConfig,
                        windowDays: Math.max(1, Number(e.target.value) || 14),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Popular (units)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={policies.hotMeterConfig.popularUnits}
                    onChange={(e) =>
                      updatePolicyField('hotMeterConfig', {
                        ...policies.hotMeterConfig,
                        popularUnits: Math.max(1, Number(e.target.value) || 5),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Trending (units)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={policies.hotMeterConfig.trendingUnits}
                    onChange={(e) =>
                      updatePolicyField('hotMeterConfig', {
                        ...policies.hotMeterConfig,
                        trendingUnits: Math.max(1, Number(e.target.value) || 15),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-on-surface">
                  Recent Purchase Social-Proof Popup
                </p>
                <label className="flex items-center gap-2 text-xs text-secondary">
                  <input
                    type="checkbox"
                    checked={policies.recentOrderPopupConfig.enabled}
                    onChange={(e) =>
                      updatePolicyField('recentOrderPopupConfig', {
                        ...policies.recentOrderPopupConfig,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  Enabled
                </label>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Initial Delay (ms)
                  </label>
                  <input
                    type="number"
                    min={1000}
                    step={500}
                    value={policies.recentOrderPopupConfig.delayMs}
                    onChange={(e) =>
                      updatePolicyField('recentOrderPopupConfig', {
                        ...policies.recentOrderPopupConfig,
                        delayMs: Math.max(1000, Number(e.target.value) || 8000),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Interval (ms)
                  </label>
                  <input
                    type="number"
                    min={5000}
                    step={1000}
                    value={policies.recentOrderPopupConfig.intervalMs}
                    onChange={(e) =>
                      updatePolicyField('recentOrderPopupConfig', {
                        ...policies.recentOrderPopupConfig,
                        intervalMs: Math.max(5000, Number(e.target.value) || 25000),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                    Max / Session
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={policies.recentOrderPopupConfig.maxPerSession}
                    onChange={(e) =>
                      updatePolicyField('recentOrderPopupConfig', {
                        ...policies.recentOrderPopupConfig,
                        maxPerSession: Math.max(1, Number(e.target.value) || 3),
                      })
                    }
                    className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* AFFILIATE PROGRAM SETTINGS */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-6">
          <div className="mb-8 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <span className="material-symbols-outlined text-primary">handshake</span>
              <div>
                <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
                  Affiliate & Creator Program
                </h3>
                <p className="text-[11px] text-secondary">
                  Default commission rates, attribution window, and payout rules.
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-on-surface">
              <input
                type="checkbox"
                checked={policies.affiliateConfig.enabled}
                onChange={(e) =>
                  updatePolicyField('affiliateConfig', {
                    ...policies.affiliateConfig,
                    enabled: e.target.checked,
                  })
                }
              />
              Active
            </label>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Default Commission (%)
              </label>
              <input
                type="number"
                min={0}
                max={80}
                value={policies.affiliateConfig.defaultCommissionPct}
                onChange={(e) =>
                  updatePolicyField('affiliateConfig', {
                    ...policies.affiliateConfig,
                    defaultCommissionPct: Math.max(0, Number(e.target.value) || 10),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Attribution Window (Days)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={policies.affiliateConfig.attributionWindowDays}
                onChange={(e) =>
                  updatePolicyField('affiliateConfig', {
                    ...policies.affiliateConfig,
                    attributionWindowDays: Math.max(1, Number(e.target.value) || 30),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Minimum Payout (BDT)
              </label>
              <input
                type="number"
                min={0}
                value={policies.affiliateConfig.minPayoutBdt}
                onChange={(e) =>
                  updatePolicyField('affiliateConfig', {
                    ...policies.affiliateConfig,
                    minPayoutBdt: Math.max(0, Number(e.target.value) || 500),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Payout Schedule
              </label>
              <input
                type="text"
                value={policies.affiliateConfig.payoutSchedule}
                onChange={(e) =>
                  updatePolicyField('affiliateConfig', {
                    ...policies.affiliateConfig,
                    payoutSchedule: e.target.value,
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 text-sm text-on-surface"
              />
            </div>
          </div>
          <div className="mt-6">
            <Link
              href="/affiliates"
              className="inline-flex items-center gap-2 border border-outline-variant/20 px-4 py-2 text-[10px] font-bold uppercase tracking-widest text-primary transition-colors hover:bg-surface-container-low"
            >
              Open Affiliate Operations →
            </Link>
          </div>
        </section>

        {/* TRACKING & ANALYTICS SETTINGS */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-6">
          <div className="mb-8 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <span className="material-symbols-outlined text-primary">monitoring</span>
              <div>
                <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
                  Tracking & Analytics
                </h3>
                <p className="text-[11px] text-secondary">
                  Meta (Facebook) Pixel & Google Tag Manager (GTM) connection.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              Active
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6">
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Facebook Pixel ID <span className="text-primary">*</span>
              </label>
              <input
                type="text"
                placeholder="1169596319085146"
                value={policies.trackingConfig.fbPixelId}
                onChange={(e) =>
                  updatePolicyField('trackingConfig', {
                    ...policies.trackingConfig,
                    fbPixelId: e.target.value.trim(),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-secondary">
                Fires PageView, ViewContent, AddToCart, InitiateCheckout & Purchase events. Default: 1169596319085146.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Meta Conversions API (CAPI) Access Token
              </label>
              <textarea
                rows={3}
                placeholder="EAAPsLqBOy..."
                value={policies.trackingConfig.metaCapiToken}
                onChange={(e) =>
                  updatePolicyField('trackingConfig', {
                    ...policies.trackingConfig,
                    metaCapiToken: e.target.value.trim(),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 font-mono text-xs text-on-surface focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-secondary">
                Server-side Meta Conversions API (CAPI) access token for direct server-to-server event tracking and deduplication.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Google Tag Manager (GTM) Container ID
              </label>
              <input
                type="text"
                placeholder="GTM-WTDMTJ8G"
                value={policies.trackingConfig.gtmId}
                onChange={(e) =>
                  updatePolicyField('trackingConfig', {
                    ...policies.trackingConfig,
                    gtmId: e.target.value.trim(),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-secondary">
                Stape server-side or standard GTM container (e.g. GTM-XXXXXXX). Default: GTM-WTDMTJ8G.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Google Analytics 4 (GA4) Measurement ID
              </label>
              <input
                type="text"
                placeholder="G-DVY271VB28"
                value={policies.trackingConfig.gaMeasurementId}
                onChange={(e) =>
                  updatePolicyField('trackingConfig', {
                    ...policies.trackingConfig,
                    gaMeasurementId: e.target.value.trim(),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-secondary">
                GA4 web data stream measurement ID (e.g. G-XXXXXXXXXX). Default: G-DVY271VB28.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                sGTM Container ID (Server GTM)
              </label>
              <input
                type="text"
                placeholder="GTM-M36SLBVX"
                value={policies.trackingConfig.sgtmContainerId}
                onChange={(e) =>
                  updatePolicyField('trackingConfig', {
                    ...policies.trackingConfig,
                    sgtmContainerId: e.target.value.trim(),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-secondary">
                Stape server GTM container ID (e.g. GTM-M36SLBVX).
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-secondary">
                Stape Server URL / Tagging Server
              </label>
              <input
                type="text"
                placeholder="https://gtm.denimisia.com"
                value={policies.trackingConfig.stapeServerUrl}
                onChange={(e) =>
                  updatePolicyField('trackingConfig', {
                    ...policies.trackingConfig,
                    stapeServerUrl: e.target.value.trim(),
                  })
                }
                className="w-full border-b border-outline-variant/30 bg-transparent py-1.5 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-secondary">
                Stape custom domain for server-side GTM and ITP bypass (e.g. https://gtm.denimisia.com).
              </p>
            </div>
          </div>
        </section>

        {/* TAXONOMY MANAGEMENT */}
        <section className="rounded-sm border border-outline-variant/10 bg-surface-container-lowest p-10 lg:col-span-12">
          <div className="mb-8 flex items-center gap-4">
            <span className="material-symbols-outlined text-primary">category</span>
            <h3 className="font-headline text-sm font-semibold uppercase tracking-[0.15em] text-on-surface">
              Product Types & Attributes
            </h3>
          </div>
          <TaxonomyManager />
        </section>
      </div>

      {/* STICKY BOTTOM ACTIONS */}
      <div className="fixed bottom-8 right-12 z-30 flex items-center gap-4">
        {saveMessage && (
          <div
            className={
              'rounded-[4px] px-4 py-2 text-[10px] font-semibold uppercase tracking-widest shadow-lg ' +
              (saveTone === 'success'
                ? 'bg-[#059669] text-white'
                : saveTone === 'error'
                  ? 'bg-[#c62828] text-white'
                  : 'bg-inverse-surface text-inverse-on-surface')
            }
          >
            {saveMessage}
          </div>
        )}
        <button
          type="button"
          onClick={handleDiscard}
          disabled={isSaving}
          className="rounded-[4px] border border-outline-variant/20 bg-surface-container-lowest px-8 py-3 text-xs font-semibold uppercase tracking-widest text-on-surface transition-colors hover:bg-surface-container-low disabled:opacity-50"
        >
          Discard Changes
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className="rounded-[4px] bg-primary px-10 py-3 text-xs font-semibold uppercase tracking-widest text-on-primary shadow-lg shadow-primary/20 transition-transform hover:scale-[1.02] disabled:opacity-60"
        >
          {isSaving ? 'Saving…' : 'Save Configuration'}
        </button>
      </div>

      <AddZoneModal
        open={zoneModalOpen}
        onClose={() => setZoneModalOpen(false)}
        onAdd={(zone) => {
          addZone(zone);
          setZoneModalOpen(false);
        }}
      />

      <EditZoneModal
        zone={editZone}
        onClose={() => setEditZone(null)}
        onSave={(zone) => {
          updateZone(zone);
          setEditZone(null);
        }}
      />

      <ConfirmModal
        open={deleteZoneTarget !== null}
        onCancel={() => setDeleteZoneTarget(null)}
        onConfirm={() => {
          if (deleteZoneTarget) removeZone(deleteZoneTarget.id);
          setDeleteZoneTarget(null);
        }}
        title="Delete shipping zone?"
        message={
          deleteZoneTarget
            ? `"${deleteZoneTarget.name}" will be removed. Save Configuration to persist the change.`
            : ''
        }
        confirmLabel="Delete"
        tone="danger"
      />
    </div>
  );
}

interface FieldInputProps {
  label: string;
  type: 'text' | 'email';
  value: string;
  onChange: (value: string) => void;
}

function FieldInput({ label, type, value, onChange }: FieldInputProps) {
  return (
    <div>
      <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface transition-colors focus:border-primary focus:ring-0"
      />
    </div>
  );
}

interface AddZoneModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAdd: (zone: Omit<ShippingZone, 'id'>) => void;
}

interface EditZoneModalProps {
  readonly zone: ShippingZone | null;
  readonly onClose: () => void;
  readonly onSave: (zone: ShippingZone) => void;
}

function EditZoneModal({ zone, onClose, onSave }: EditZoneModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (zone) {
      setName(zone.name);
      setDescription(zone.description);
      setRate(zone.rate);
      setError('');
    }
  }, [zone]);

  const submit = (): void => {
    if (!zone) return;
    if (!name.trim() || !rate.trim()) {
      setError('Zone name and rate are required');
      return;
    }
    onSave({
      id: zone.id,
      name: name.trim(),
      description: description.trim(),
      rate: rate.trim(),
    });
  };

  return (
    <Modal
      open={zone !== null}
      onClose={onClose}
      title="Edit Shipping Zone"
      description="Save via Save Configuration to persist."
      width="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary hover:text-on-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            className="atelier-shadow-sm bg-inverse-surface px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-inverse-on-surface"
          >
            Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <p className="border border-primary/30 bg-surface-container-low px-3 py-2 text-xs text-primary">
            {error}
          </p>
        )}
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
            Zone Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
            Description
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
            Rate
          </label>
          <input
            type="text"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
      </div>
    </Modal>
  );
}

function AddZoneModal({ open, onClose, onAdd }: AddZoneModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setName('');
      setDescription('');
      setRate('');
      setError('');
    }
  }, [open]);

  const submit = (): void => {
    if (!name.trim() || !rate.trim()) {
      setError('Zone name and rate are required');
      return;
    }
    onAdd({ name: name.trim(), description: description.trim(), rate: rate.trim() });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Shipping Zone"
      description="Save via Save Configuration to persist."
      width="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-secondary hover:text-on-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            className="atelier-shadow-sm bg-inverse-surface px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-inverse-on-surface"
          >
            Add
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <p className="border border-primary/30 bg-surface-container-low px-3 py-2 text-xs text-primary">
            {error}
          </p>
        )}
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
            Zone Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Chittagong"
            className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
            Description
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Regional delivery, 2-3 days"
            className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.2em] text-secondary">
            Rate
          </label>
          <input
            type="text"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            placeholder="BDT 150.00"
            className="w-full border-b border-outline-variant/30 bg-transparent py-2 text-sm font-medium text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
      </div>
    </Modal>
  );
}
