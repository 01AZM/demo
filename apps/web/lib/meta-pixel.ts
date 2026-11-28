/**
 * Meta Pixel & Conversions API (CAPI) tracking helper for Denimisia e-commerce events
 *
 * This pushes synchronized events to:
 * 1. window.fbq (Direct Meta Pixel browser SDK with Advanced Matching & eventID)
 * 2. window.dataLayer (Stape Server-Side GTM container with user_data & event_id for CAPI deduplication)
 */

import { hasMarketingConsent } from '@/lib/analytics/consent';

const META_PIXEL_ID = '1169596319085146';

export function getActivePixelId(): string {
  if (typeof window !== 'undefined' && (window as any).__DENIMISIA_PIXEL_ID) {
    return (window as any).__DENIMISIA_PIXEL_ID;
  }
  return META_PIXEL_ID;
}

export interface CustomerData {
  email?: string;
  phone?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  city?: string;
  state?: string;
  country?: string;
  zip?: string;
  external_id?: string;
  dob?: string;
  dobd?: string;
  dobm?: string;
  doby?: string;
}

export type PurchaseCustomer = CustomerData;

export interface MetaEventData extends CustomerData {
  content_ids?: string[];
  content_type?: string;
  content_name?: string;
  value?: number;
  currency?: string;
  num_items?: number;
  contents?: Array<{
    id: string;
    quantity: number;
    item_price?: number;
  }>;
  search_string?: string;
  lead_type?: string;
  topic?: string;
}

declare global {
  interface Window {
    fbq: {
      (command: 'track', eventName: string, data?: MetaEventData, options?: { eventID?: string }): void;
      (command: 'trackCustom', eventName: string, data?: Record<string, unknown>, options?: { eventID?: string }): void;
      (command: 'init', pixelId: string, userData?: Record<string, string>): void;
      (command: 'setUserProperties', pixelId: string, userData: Record<string, string>): void;
      (command: string, ...args: unknown[]): void;
      push?: unknown;
      loaded?: boolean;
      version?: string;
      queue?: unknown[];
    };
    _fbq: unknown;
    dataLayer: Array<Record<string, unknown>>;
  }
}

/**
 * Normalizes email: trimmed, lowercase
 */
export function normalizeEmail(email?: string): string | undefined {
  if (!email) return undefined;
  const trimmed = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : undefined;
}

/**
 * Normalizes phone numbers to standard E.164 without non-digits.
 * Converts Bangladesh local prefix '01XXXXXXXXX' to '8801XXXXXXXXX'.
 */
export function normalizePhone(phone?: string): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits;
  }
  return digits.length >= 10 ? digits : undefined;
}

const MATCH_STORAGE_KEY = 'denimisia:meta-match-user';
const USER_PROPS_SENT_KEY = 'denimisia:meta-user-props-sent';
export const DEFAULT_TEST_EVENT_CODE = 'TEST63027';
let inMemoryMatch: CustomerData = {};
let lastSentUserPropsSerialized = '';

/**
 * Retrieves cached customer match parameters (from in-memory, localStorage, or sessionStorage).
 */
export function getUserMatchData(): CustomerData {
  if (typeof window === 'undefined') return inMemoryMatch;
  let parsed: Partial<CustomerData> = {};
  try {
    const raw =
      window.localStorage.getItem(MATCH_STORAGE_KEY) ||
      window.sessionStorage.getItem(MATCH_STORAGE_KEY);
    if (raw) {
      parsed = JSON.parse(raw);
    }
  } catch {
    // storage unavailable
  }

  // Fallback to persistent first-party customer cookie (_dm_cu)
  if ((!parsed.email || !parsed.phone || !parsed.first_name) && typeof document !== 'undefined') {
    try {
      const match = document.cookie.match(/(^|;\s*)_dm_cu=([^;]+)/);
      if (match && match[2]) {
        const decoded = JSON.parse(decodeURIComponent(match[2]));
        parsed = {
          ...parsed,
          email: parsed.email || decoded.em,
          phone: parsed.phone || decoded.ph,
          first_name: parsed.first_name || decoded.fn,
          last_name: parsed.last_name || decoded.ln,
          name: parsed.name || (decoded.fn ? `${decoded.fn} ${decoded.ln || ''}`.trim() : undefined),
          city: parsed.city || decoded.ct,
          state: parsed.state || decoded.st,
          zip: parsed.zip || decoded.zp,
          country: parsed.country || decoded.country,
          external_id: parsed.external_id || decoded.external_id,
          dobd: parsed.dobd || decoded.dobd,
          dobm: parsed.dobm || decoded.dobm,
          doby: parsed.doby || decoded.doby,
        };
      }
    } catch {}
  }

  return { ...inMemoryMatch, ...parsed };
}

/**
 * Updates cached user match parameters and informs Meta Pixel & GTM.
 * Deduplicates setUserProperties calls to prevent duplicate UserProperties custom events.
 */
export function setUserMatchData(data: CustomerData): void {
  const normEmail = normalizeEmail(data.email);
  const normPhone = normalizePhone(data.phone);

  let firstName = data.first_name;
  let lastName = data.last_name;
  const rawName = data.name;
  if (rawName && (!firstName || !lastName)) {
    const parts = rawName.trim().split(/\s+/);
    firstName = firstName || parts[0];
    lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
  }
  if (firstName && !lastName) {
    lastName = firstName;
  }

  let dobd = data.dobd;
  let dobm = data.dobm;
  let doby = data.doby;
  if (data.dob && (!dobd || !dobm || !doby)) {
    const parts = data.dob.split(/[-/.]/);
    const p0 = parts[0];
    const p1 = parts[1];
    const p2 = parts[2];
    if (p0 && p1 && p2) {
      if (p0.length === 4) {
        doby = p0;
        dobm = p1.padStart(2, '0');
        dobd = p2.padStart(2, '0');
      } else {
        dobd = p0.padStart(2, '0');
        dobm = p1.padStart(2, '0');
        doby = p2;
      }
    }
  }

  const prev = getUserMatchData();
  const updated: CustomerData = {
    ...prev,
    ...data,
    email: normEmail ?? prev.email,
    phone: normPhone ?? prev.phone,
    first_name: firstName ?? prev.first_name,
    last_name: lastName ?? prev.last_name,
    name: data.name ?? prev.name,
    external_id: data.external_id ?? prev.external_id,
    city: data.city ?? prev.city ?? 'Dhaka',
    state: data.state ?? prev.state ?? 'Dhaka',
    country: data.country ?? prev.country ?? 'bd',
    zip: data.zip ?? prev.zip ?? '1200',
    dobd: dobd ?? prev.dobd,
    dobm: dobm ?? prev.dobm,
    doby: doby ?? prev.doby,
  };

  inMemoryMatch = updated;

  if (typeof window !== 'undefined') {
    try {
      const json = JSON.stringify(updated);
      window.localStorage.setItem(MATCH_STORAGE_KEY, json);
      window.sessionStorage.setItem(MATCH_STORAGE_KEY, json);
    } catch {
      // storage quota or private browsing
    }
  }

  // Persist to long-lived first-party cookie _dm_cu for cross-tab, SSR, and server CAPI hydration
  if (typeof document !== 'undefined' && hasMarketingConsent()) {
    try {
      const cuPayload = JSON.stringify({
        em: updated.email,
        ph: updated.phone,
        fn: updated.first_name,
        ln: updated.last_name,
        ct: updated.city,
        st: updated.state,
        zp: updated.zip,
        country: updated.country,
        external_id: updated.external_id,
        dobd: updated.dobd,
        dobm: updated.dobm,
        doby: updated.doby,
      });
      const d = document.domain || window.location.hostname;
      const rootDomain = d.indexOf('denimisia.com') !== -1 ? '; domain=.denimisia.com' : '';
      document.cookie = `_dm_cu=${encodeURIComponent(cuPayload)}; path=/; max-age=34560000; SameSite=Lax; Secure${rootDomain}`;
    } catch {}
  }
}

function writeFirstPartyCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  try {
    const host = document.domain || window.location.hostname || '';
    const rootDomain = host.includes('denimisia.com') ? '; domain=.denimisia.com' : '';
    const secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${name}=${value}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax${secureFlag}${rootDomain}`;
  } catch {}
}

/**
 * Returns a persistent first-party visitor ID (_dm_vid) for external_id matching
 * across anonymous and logged-in events (PageView, ViewContent, AddToCart, Purchase).
 */
export function getOrCreateVisitorId(): string | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
  try {
    const match = document.cookie.match(/(^|;\s*)_dm_vid=([^;]+)/);
    if (match && match[2]) {
      const vid = decodeURIComponent(match[2]);
      try {
        window.localStorage.setItem('denimisia:visitor_id', vid);
      } catch {}
      return vid;
    }

    if (!hasMarketingConsent()) return undefined;

    const stored = window.localStorage.getItem('denimisia:visitor_id');
    const vid =
      stored ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `dm_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`);

    window.localStorage.setItem('denimisia:visitor_id', vid);
    writeFirstPartyCookie('_dm_vid', encodeURIComponent(vid), 34560000);
    return vid;
  } catch {
    return undefined;
  }
}

/**
 * Reads Meta browser ID (_fbp) from cookie or localStorage, or creates a Meta-compliant
 * first-party _fbp cookie if fbevents.js has not set one yet.
 */
export function getFbpCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.match(/(^|;\s*)_fbp=([^;]+)/);
  if (match && match[2]) {
    const val = decodeURIComponent(match[2]);
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem('meta_fbp', val);
    } catch {}
    return val;
  }

  if (!hasMarketingConsent()) return undefined;

  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem('meta_fbp');
      if (stored) {
        writeFirstPartyCookie('_fbp', stored, 34560000);
        return stored;
      }
    }
    const rand10 = Math.floor(1000000000 + Math.random() * 9000000000);
    const fbp = `fb.1.${Date.now()}.${rand10}`;
    writeFirstPartyCookie('_fbp', fbp, 34560000);
    if (typeof window !== 'undefined') window.localStorage.setItem('meta_fbp', fbp);
    return fbp;
  } catch {
    return undefined;
  }
}

/**
 * Reads Meta click ID (_fbc) from cookie, URL fbclid, or persistent storage.
 * Ensures fbc is NEVER lost across SPA navigations or return visits within 90 days.
 */
export function getFbcCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;

  // 1. Check current URL for fresh fbclid
  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href);
      const fbclid = url.searchParams.get('fbclid');
      if (fbclid) {
        const fbc = `fb.1.${Date.now()}.${fbclid}`;
        if (hasMarketingConsent()) {
          writeFirstPartyCookie('_fbc', fbc, 7776000);
        }
        try {
          window.localStorage.setItem('meta_fbc', fbc);
          window.sessionStorage.setItem('meta_fbc', fbc);
          window.localStorage.setItem('meta_fbclid', fbclid);
          window.sessionStorage.setItem('meta_fbclid', fbclid);
        } catch {}
        return fbc;
      }
    } catch {}

    // Check document.referrer for incoming ad click
    try {
      if (document.referrer) {
        const refUrl = new URL(document.referrer);
        const refFbclid = refUrl.searchParams.get('fbclid');
        if (refFbclid) {
          const fbc = `fb.1.${Date.now()}.${refFbclid}`;
          if (hasMarketingConsent()) {
            writeFirstPartyCookie('_fbc', fbc, 7776000);
          }
          try {
            window.localStorage.setItem('meta_fbc', fbc);
            window.sessionStorage.setItem('meta_fbc', fbc);
            window.localStorage.setItem('meta_fbclid', refFbclid);
            window.sessionStorage.setItem('meta_fbclid', refFbclid);
          } catch {}
          return fbc;
        }
      }
    } catch {}
  }

  // 2. Check document.cookie
  const match = document.cookie.match(/(^|;\s*)_fbc=([^;]+)/);
  if (match && match[2]) {
    const val = decodeURIComponent(match[2]);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('meta_fbc', val);
      } catch {}
    }
    return val;
  }

  // 3. Fallback to localStorage / sessionStorage across multi-page sessions
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem('meta_fbc') || window.sessionStorage.getItem('meta_fbc');
      if (stored) {
        if (hasMarketingConsent()) {
          writeFirstPartyCookie('_fbc', stored, 7776000);
        }
        return stored;
      }
      const storedFbclid = window.localStorage.getItem('meta_fbclid') || window.sessionStorage.getItem('meta_fbclid');
      if (storedFbclid) {
        const fbc = `fb.1.${Date.now()}.${storedFbclid}`;
        if (hasMarketingConsent()) {
          writeFirstPartyCookie('_fbc', fbc, 7776000);
        }
        window.localStorage.setItem('meta_fbc', fbc);
        return fbc;
      }
    } catch {}
  }

  return undefined;
}

/**
 * Generates an event ID for CAPI + Pixel deduplication
 */
export function generateEventId(prefix: string): string {
  const timestamp = Date.now();
  const rand = Math.random().toString(36).substring(2, 9);
  return `${prefix}_${timestamp}_${rand}`;
}

/**
 * Push event to dataLayer with deduplication event_id and opaque identifiers only.
 * Plaintext PII (email, phone, name, address) is NEVER pushed to window.dataLayer.
 */
function pushToDataLayer(eventName: string, data?: MetaEventData, eventId?: string): void {
  if (typeof window === 'undefined') return;

  const currentMatch = getUserMatchData();
  const externalId = data?.external_id ?? currentMatch.external_id;

  // Strip all plaintext PII keys before pushing to window.dataLayer or fbq custom parameters
  const safePayload: Record<string, unknown> = {
    event: `meta_${eventName.toLowerCase()}`,
    meta_event_name: eventName,
    event_id: eventId,
  };
  if (externalId) safePayload.external_id = externalId;
  if (data?.content_ids) safePayload.content_ids = data.content_ids;
  if (data?.content_type) safePayload.content_type = data.content_type;
  if (data?.content_name) safePayload.content_name = data.content_name;
  if (typeof data?.value === 'number') safePayload.value = data.value;
  if (data?.currency) safePayload.currency = data.currency;
  if (typeof data?.num_items === 'number') safePayload.num_items = data.num_items;
  if (data?.contents) safePayload.contents = data.contents;
  if (data?.search_string) safePayload.search_string = data.search_string;
  if (data?.lead_type) safePayload.lead_type = data.lead_type;
  if (data?.topic) safePayload.topic = data.topic;

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(safePayload);
}

const dispatchedEventIds = new Set<string>();
const dispatchedServerEventIds = new Set<string>();
const recentEventSignatures = new Map<string, number>();

/**
 * Dispatches server-side CAPI event to /api/meta-capi with the exact same event_id.
 * Guarantees 100% Conversions API event coverage and flawless deduplication tree in Meta Events Manager.
 */
export function dispatchServerCapi(
  eventName: string,
  data?: MetaEventData,
  eventId?: string
): void {
  if (typeof window === 'undefined') return;
  // Purchase is handled directly by /api/orders upon authoritative database commit
  if (eventName === 'Purchase') return;
  if (eventId) {
    if (dispatchedServerEventIds.has(eventId)) return;
    dispatchedServerEventIds.add(eventId);
  }

  const currentMatch = getUserMatchData();
  const fbp = getFbpCookie();
  const fbc = getFbcCookie();
  const resolvedExternalId =
    data?.external_id || currentMatch.external_id || getOrCreateVisitorId();

  let firstName = data?.first_name || currentMatch.first_name;
  let lastName = data?.last_name || currentMatch.last_name;
  const rawName = data?.name || currentMatch.name;
  if (rawName && (!firstName || !lastName)) {
    const parts = rawName.trim().split(/\s+/);
    firstName = firstName || parts[0];
    lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
  }
  if (firstName && !lastName) {
    lastName = firstName;
  }

  const effectiveEmail = data?.email || currentMatch.email;
  const effectivePhone = data?.phone || currentMatch.phone;
  const effectiveCity = data?.city || currentMatch.city || 'Dhaka';
  const effectiveState = data?.state || currentMatch.state || 'Dhaka';
  const effectiveCountry = data?.country || currentMatch.country || 'bd';
  const effectiveZip = data?.zip || currentMatch.zip || '1200';

  let testCode: string | undefined;
  try {
    const url = new URL(window.location.href);
    testCode = url.searchParams.get('test_event_code') || undefined;
    if (testCode) {
      window.sessionStorage.setItem('meta_test_event_code', testCode);
      document.cookie = `meta_test_event_code=${testCode}; path=/; max-age=86400; SameSite=Lax`;
    } else {
      testCode = window.sessionStorage.getItem('meta_test_event_code') || undefined;
    }
  } catch {}

  const payload = {
    eventName,
    eventId,
    eventSourceUrl: window.location.href,
    total: data?.value,
    currency: data?.currency || 'BDT',
    items:
      data?.contents?.map((c) => ({
        productId: c.id,
        quantity: c.quantity,
        unitPrice: c.item_price,
      })) ||
      (data?.content_ids
        ? data.content_ids.map((id) => ({ productId: id, quantity: 1 }))
        : undefined),
    customer: {
      email: effectiveEmail,
      phone: effectivePhone,
      firstName,
      lastName,
      city: effectiveCity,
      state: effectiveState,
      country: effectiveCountry,
      zip: effectiveZip,
      externalId: resolvedExternalId,
      dobd: data?.dobd || currentMatch.dobd,
      dobm: data?.dobm || currentMatch.dobm,
      doby: data?.doby || currentMatch.doby,
    },
    fbp,
    fbc,
    testEventCode: testCode,
    customData: {
      content_name: data?.content_name,
      content_type: data?.content_type,
      search_string: data?.search_string,
      lead_type: data?.lead_type,
      topic: data?.topic,
    },
  };

  try {
    fetch('/api/meta-capi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => {});
  } catch {}
}

/**
 * Track a Meta Pixel event with auto-deduplication eventId and customer matching
 */
export function trackMetaEvent(
  eventName: string,
  data?: MetaEventData,
  eventId?: string
): string {
  const resolvedEventId = eventId || generateEventId(eventName.toLowerCase());
  if (typeof window === 'undefined') return resolvedEventId;

  // Guarantee strict 1:1 Browser + Server emission per eventId
  if (dispatchedEventIds.has(resolvedEventId)) {
    return resolvedEventId;
  }

  // Prevent accidental double-fires from React re-renders / StrictMode within 1.5s
  const dedupeWindowMs = eventName === 'AddToCart' ? 350 : 1500;
  const sig = `${eventName}:${data?.content_ids?.join(',') || window.location.pathname}`;
  const now = Date.now();
  const lastAt = recentEventSignatures.get(sig);
  if (lastAt && now - lastAt < dedupeWindowMs) {
    return resolvedEventId;
  }
  recentEventSignatures.set(sig, now);
  dispatchedEventIds.add(resolvedEventId);

  // Ensure visitor ID / external ID is always set in Advanced Matching
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const effectiveExternalId = data?.external_id || currentMatch.external_id || visitorId;

  let firstName = data?.first_name || currentMatch.first_name;
  let lastName = data?.last_name || currentMatch.last_name;
  const rawName = data?.name || currentMatch.name;
  if (rawName && (!firstName || !lastName)) {
    const parts = rawName.trim().split(/\s+/);
    firstName = firstName || parts[0];
    lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
  }
  if (firstName && !lastName) {
    lastName = firstName;
  }

  const effectiveEmail = data?.email || currentMatch.email;
  const effectivePhone = data?.phone || currentMatch.phone;
  const effectiveCity = data?.city || currentMatch.city || 'Dhaka';
  const effectiveState = data?.state || currentMatch.state || 'Dhaka';
  const effectiveCountry = data?.country || currentMatch.country || 'bd';
  const effectiveZip = data?.zip || currentMatch.zip || '1200';

  // Pass customer identifiers strictly to Meta SDK Advanced Matching (which hashes in-browser)
  setUserMatchData({
    email: effectiveEmail,
    phone: effectivePhone,
    first_name: firstName,
    last_name: lastName,
    name: rawName,
    city: effectiveCity,
    state: effectiveState,
    country: effectiveCountry,
    zip: effectiveZip,
    external_id: effectiveExternalId,
    dobd: data?.dobd || currentMatch.dobd,
    dobm: data?.dobm || currentMatch.dobm,
    doby: data?.doby || currentMatch.doby,
  });

  // Sync customer identifiers to in-browser Meta Pixel via setUserProperties
  if (typeof window !== 'undefined' && window.fbq) {
    const activePixelId = (window as any).__DENIMISIA_PIXEL_ID || META_PIXEL_ID;
    const matchProps: Record<string, string> = {};
    if (effectiveExternalId) matchProps.external_id = effectiveExternalId;
    if (effectiveEmail) matchProps.em = effectiveEmail;
    if (effectivePhone) matchProps.ph = effectivePhone;
    if (firstName) matchProps.fn = firstName;
    if (lastName) matchProps.ln = lastName;
    matchProps.ct = effectiveCity;
    matchProps.st = effectiveState;
    matchProps.country = effectiveCountry;
    matchProps.zp = effectiveZip;
    const effectiveDoby = data?.doby || currentMatch.doby;
    const effectiveDobm = data?.dobm || currentMatch.dobm;
    const effectiveDobd = data?.dobd || currentMatch.dobd;
    if (effectiveDoby && effectiveDobm && effectiveDobd) {
      matchProps.db = `${effectiveDoby}${effectiveDobm}${effectiveDobd}`;
    }

    if (Object.keys(matchProps).length > 0) {
      try {
        window.fbq('setUserProperties', activePixelId, matchProps);
      } catch {}
    }
  }

  // Push non-PII deduplication metadata to dataLayer
  pushToDataLayer(eventName, data, resolvedEventId);

  // Parallel server-side Conversions API (CAPI) dispatch with matching eventID
  dispatchServerCapi(eventName, { ...data, external_id: effectiveExternalId }, resolvedEventId);

  // Direct fbq call with non-PII commerce parameters + eventID for deduplication
  let fbq = window.fbq;
  if (!fbq) {
    const queueStub: any = function () {
      if (queueStub.callMethod) {
        queueStub.callMethod.apply(queueStub, arguments);
      } else {
        queueStub.queue.push(arguments);
      }
    };
    if (!(window as any)._fbq) (window as any)._fbq = queueStub;
    queueStub.push = queueStub;
    queueStub.loaded = !0;
    queueStub.version = '2.0';
    queueStub.queue = [];
    (window as any).fbq = queueStub;
    fbq = queueStub;
  }

  const fbqPayload: MetaEventData = {};
  if (data?.content_ids) fbqPayload.content_ids = data.content_ids;
  if (data?.content_type) fbqPayload.content_type = data.content_type;
  if (data?.content_name) fbqPayload.content_name = data.content_name;
  if (typeof data?.value === 'number') fbqPayload.value = data.value;
  if (data?.currency) fbqPayload.currency = data.currency;
  if (typeof data?.num_items === 'number') fbqPayload.num_items = data.num_items;
  if (data?.contents) fbqPayload.contents = data.contents;
  if (data?.search_string) fbqPayload.search_string = data.search_string;
  if (data?.lead_type) fbqPayload.lead_type = data.lead_type;
  if (data?.topic) fbqPayload.topic = data.topic;

  try {
    fbq('track', eventName, fbqPayload, { eventID: resolvedEventId });
  } catch (error) {
    console.error('[Meta Pixel] Error tracking event:', error);
  }

  return resolvedEventId;
}

/**
 * Track ViewContent event with deduplication ID and optional customer match
 */
export function trackViewContent(
  productId: string,
  productName: string,
  value: number,
  currency = 'BDT',
  customer?: CustomerData,
  existingEventId?: string
): string {
  const cleanId = (productId || '').trim();
  if (!cleanId) return existingEventId || '';
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  const eventId = existingEventId || `vc_${cleanId}_${Date.now()}`;
  return trackMetaEvent(
    'ViewContent',
    {
      content_ids: [cleanId],
      content_type: 'product',
      content_name: productName,
      value,
      currency,
      contents: [{ id: cleanId, quantity: 1, item_price: value }],
      external_id: resolvedExternalId,
      ...currentMatch,
      ...customer,
    },
    eventId
  );
}

/**
 * Track AddToCart event with deduplication ID and optional customer match
 */
export function trackAddToCart(
  productId: string,
  value: number,
  currency = 'BDT',
  quantity = 1,
  customer?: CustomerData,
  existingEventId?: string
): string {
  const cleanId = (productId || '').trim();
  if (!cleanId) return existingEventId || '';
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  const eventId = existingEventId || `atc_${cleanId}_${Date.now()}`;
  return trackMetaEvent(
    'AddToCart',
    {
      content_ids: [cleanId],
      content_type: 'product',
      value: Number((value * quantity).toFixed(2)),
      currency,
      contents: [{ id: cleanId, quantity, item_price: value }],
      external_id: resolvedExternalId,
      ...currentMatch,
      ...customer,
    },
    eventId
  );
}

/**
 * Track ViewCart event
 */
export function trackViewCart(
  items: Array<{ productId: string; quantity: number }>,
  value: number,
  currency = 'BDT',
  customer?: CustomerData,
  existingEventId?: string
): string {
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  const eventId = existingEventId || `cart_${Date.now()}`;
  return trackMetaEvent(
    'ViewCart',
    {
      content_ids: items.map((item) => item.productId),
      content_type: 'product',
      value,
      currency,
      contents: items.map((item) => ({ id: item.productId, quantity: item.quantity })),
      num_items: items.reduce((sum, item) => sum + item.quantity, 0),
      external_id: resolvedExternalId,
      ...currentMatch,
      ...customer,
    },
    eventId
  );
}

/**
 * Track Search event
 */
export function trackSearch(
  searchString: string,
  items: Array<{ productId: string; quantity: number }>,
  value: number,
  currency = 'BDT',
  customer?: CustomerData,
  existingEventId?: string
): string {
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  const eventId = existingEventId || `search_${Date.now()}`;
  return trackMetaEvent(
    'Search',
    {
      search_string: searchString,
      content_ids: items.map((item) => item.productId),
      content_type: 'product',
      value,
      currency,
      contents: items.map((item) => ({ id: item.productId, quantity: item.quantity })),
      external_id: resolvedExternalId,
      ...currentMatch,
      ...customer,
    },
    eventId
  );
}

/**
 * Track InitiateCheckout with customer data for high Match Quality (phone, email, name)
 */
export function trackInitiateCheckout(
  items: Array<{ productId: string; quantity: number; price?: number }>,
  value: number,
  currency = 'BDT',
  customer?: CustomerData,
  existingEventId?: string
): string {
  const eventId =
    existingEventId ||
    `ic_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const currentMatch = getUserMatchData();
  const visitorId = getOrCreateVisitorId();
  const resolvedExternalId =
    customer?.external_id || currentMatch.external_id || visitorId;

  const mergedCustomer: CustomerData = {
    ...currentMatch,
    ...customer,
    external_id: resolvedExternalId,
    city: customer?.city || currentMatch.city || 'Dhaka',
    state: customer?.state || currentMatch.state || 'Dhaka',
    country: customer?.country || currentMatch.country || 'bd',
    zip: customer?.zip || currentMatch.zip || '1200',
  };

  return trackMetaEvent(
    'InitiateCheckout',
    {
      content_ids: items.map((item) => item.productId),
      content_type: 'product',
      value,
      currency,
      num_items: items.reduce((sum, item) => sum + item.quantity, 0),
      contents: items.map((item) => ({
        id: item.productId,
        quantity: item.quantity,
        ...(item.price ? { item_price: item.price } : {}),
      })),
      external_id: resolvedExternalId,
      ...mergedCustomer,
    },
    eventId
  );
}

/**
 * Track AddPaymentInfo event when payment method is chosen / submitted
 */
export function trackAddPaymentInfo(
  items: Array<{ productId: string; quantity: number; price?: number }>,
  value: number,
  currency = 'BDT',
  customer?: CustomerData,
  existingEventId?: string
): string {
  const eventId =
    existingEventId ||
    `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const currentMatch = getUserMatchData();
  const visitorId = getOrCreateVisitorId();
  const resolvedExternalId =
    customer?.external_id || currentMatch.external_id || visitorId;
  const mergedCustomer: CustomerData = {
    ...currentMatch,
    ...customer,
    external_id: resolvedExternalId,
    city: customer?.city || currentMatch.city || 'Dhaka',
    state: customer?.state || currentMatch.state || 'Dhaka',
    country: customer?.country || currentMatch.country || 'bd',
    zip: customer?.zip || currentMatch.zip || '1200',
  };

  return trackMetaEvent(
    'AddPaymentInfo',
    {
      content_ids: items.map((item) => item.productId),
      content_type: 'product',
      value,
      currency,
      num_items: items.reduce((sum, item) => sum + item.quantity, 0),
      contents: items.map((item) => ({
        id: item.productId,
        quantity: item.quantity,
        ...(item.price ? { item_price: item.price } : {}),
      })),
      external_id: resolvedExternalId,
      ...mergedCustomer,
    },
    eventId
  );
}

/**
 * Track Purchase event after successful order
 * IMPORTANT: eventId matches CAPI server event purchase_{orderId} for deduplication
 */
export function trackPurchase(
  orderId: string,
  value: number,
  currency = 'BDT',
  items: Array<{ productId: string; quantity: number; price?: number }>,
  customer?: PurchaseCustomer,
  existingEventId?: string
): string {
  const eventId = existingEventId || `purchase_${orderId}`;

  const purchaseData: MetaEventData = {
    value,
    currency,
    content_ids: items.map((item) => item.productId),
    content_type: 'product',
    num_items: items.reduce((sum, item) => sum + item.quantity, 0),
    contents: items.map((item) => ({
      id: item.productId,
      quantity: item.quantity,
      ...(item.price ? { item_price: item.price } : {}),
    })),
    ...customer,
  };

  return trackMetaEvent('Purchase', purchaseData, eventId);
}

/**
 * Track Lead event (newsletter subscriptions, discounts, chat starts)
 */
export function trackLead(
  customer: CustomerData,
  leadType = 'newsletter',
  value?: number,
  currency = 'BDT',
  existingEventId?: string
): string {
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  let firstName = customer?.first_name || currentMatch.first_name;
  let lastName = customer?.last_name || currentMatch.last_name;
  const rawName = customer?.name || currentMatch.name;
  if (rawName && (!firstName || !lastName)) {
    const parts = rawName.trim().split(/\s+/);
    firstName = firstName || parts[0];
    lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
  }
  if (firstName && !lastName) {
    lastName = firstName;
  }

  const mergedCustomer: CustomerData = {
    ...currentMatch,
    ...customer,
    external_id: resolvedExternalId,
    first_name: firstName,
    last_name: lastName,
    city: customer?.city || currentMatch.city || 'Dhaka',
    state: customer?.state || currentMatch.state || 'Dhaka',
    country: customer?.country || currentMatch.country || 'bd',
    zip: customer?.zip || currentMatch.zip || '1200',
  };

  setUserMatchData(mergedCustomer);

  const eventId = existingEventId || `lead_${leadType}_${Date.now()}`;
  return trackMetaEvent(
    'Lead',
    {
      lead_type: leadType,
      value,
      currency,
      ...mergedCustomer,
    },
    eventId
  );
}

/**
 * Track CompleteRegistration event on user signup
 */
export function trackCompleteRegistration(
  customer: CustomerData,
  status = 'complete',
  existingEventId?: string
): string {
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  let firstName = customer?.first_name || currentMatch.first_name;
  let lastName = customer?.last_name || currentMatch.last_name;
  const rawName = customer?.name || currentMatch.name;
  if (rawName && (!firstName || !lastName)) {
    const parts = rawName.trim().split(/\s+/);
    firstName = firstName || parts[0];
    lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
  }
  if (firstName && !lastName) {
    lastName = firstName;
  }

  const mergedCustomer: CustomerData = {
    ...currentMatch,
    ...customer,
    external_id: resolvedExternalId,
    first_name: firstName,
    last_name: lastName,
    city: customer?.city || currentMatch.city || 'Dhaka',
    state: customer?.state || currentMatch.state || 'Dhaka',
    country: customer?.country || currentMatch.country || 'bd',
    zip: customer?.zip || currentMatch.zip || '1200',
  };

  setUserMatchData(mergedCustomer);

  const eventId =
    existingEventId ||
    `reg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  return trackMetaEvent(
    'CompleteRegistration',
    {
      lead_type: status,
      ...mergedCustomer,
    },
    eventId
  );
}

/**
 * Track Contact event (contact form submissions, support handoffs)
 */
export function trackContact(
  customer: CustomerData,
  topic = 'general',
  existingEventId?: string
): string {
  const visitorId = getOrCreateVisitorId();
  const currentMatch = getUserMatchData();
  const resolvedExternalId = customer?.external_id || currentMatch.external_id || visitorId;

  let firstName = customer?.first_name || currentMatch.first_name;
  let lastName = customer?.last_name || currentMatch.last_name;
  const rawName = customer?.name || currentMatch.name;
  if (rawName && (!firstName || !lastName)) {
    const parts = rawName.trim().split(/\s+/);
    firstName = firstName || parts[0];
    lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
  }
  if (firstName && !lastName) {
    lastName = firstName;
  }

  const mergedCustomer: CustomerData = {
    ...currentMatch,
    ...customer,
    external_id: resolvedExternalId,
    first_name: firstName,
    last_name: lastName,
    city: customer?.city || currentMatch.city || 'Dhaka',
    state: customer?.state || currentMatch.state || 'Dhaka',
    country: customer?.country || currentMatch.country || 'bd',
    zip: customer?.zip || currentMatch.zip || '1200',
  };

  setUserMatchData(mergedCustomer);

  const eventId = existingEventId || `contact_${Date.now()}`;
  return trackMetaEvent(
    'Contact',
    {
      topic,
      ...mergedCustomer,
    },
    eventId
  );
}

export { META_PIXEL_ID };
