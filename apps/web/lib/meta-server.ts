import crypto from 'node:crypto';

const DEFAULT_META_PIXEL_ID = '1169596319085146';
const DEFAULT_CAPI_ACCESS_TOKEN =
  'EAAPsLqBOy4IBTFTjlgZCcyJsPzA64DcTyZBqCZAYIok7oHhqjfVvRfWVJQSpdQ5uKUZAcdW3yer0WGZBwVSHtZAWlDwEFxY8hZCZAq0QkjUIA5voqrpln356rKlIVMCx6jK0yE78QYgNhFHbMZAHwqeRTwNA7D7RsfMHe4oZBNsX4tREq3DGhVGLIF5lfIuL4IFgZDZD';

function hashData(value: string): string {
  if (!value) return '';
  return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
}

function normalizePhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits;
  }
  return digits.length >= 10 ? digits : '';
}

export interface ServerMetaCustomerData {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
  externalId?: string;
  dobd?: string;
  dobm?: string;
  doby?: string;
}

export interface ServerMetaEventParams {
  eventName: string; // 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Purchase' | 'PageView' | 'Search' | 'Lead' | 'CompleteRegistration'
  eventId: string;
  eventSourceUrl?: string;
  total?: number;
  currency?: string;
  items?: Array<{ productId: string; quantity?: number; unitPrice?: number; name?: string }>;
  customer?: ServerMetaCustomerData;
  clientIp?: string;
  clientUserAgent?: string;
  fbp?: string;
  fbc?: string;
  testEventCode?: string;
  customData?: Record<string, unknown>;
}

export type ServerMetaPurchaseParams = {
  orderId: string;
  orderNumber: string;
  total: number;
  items: Array<{ productId: string; quantity: number; unitPrice?: number; name?: string }>;
  customer: ServerMetaCustomerData;
  clientIp?: string;
  clientUserAgent?: string;
  fbp?: string;
  fbc?: string;
  eventSourceUrl?: string;
  testEventCode?: string;
};

/**
 * Universal Server-to-Server Meta Conversions API (CAPI) dispatcher.
 * Delivers exact deduplicated event to Meta Graph API v21.0 matching browser eventID.
 */
export async function sendServerMetaEvent(params: ServerMetaEventParams): Promise<boolean> {
  const pixelId =
    process.env.META_PIXEL_ID ||
    process.env.NEXT_PUBLIC_META_PIXEL_ID ||
    DEFAULT_META_PIXEL_ID;
  const accessToken =
    process.env.META_CONVERSIONS_API_ACCESS_TOKEN ||
    DEFAULT_CAPI_ACCESS_TOKEN;

  if (!pixelId || !accessToken) return false;

  const eventTime = Math.floor(Date.now() / 1000);
  const userData: Record<string, unknown> = {};

  if (params.customer?.email) {
    userData.em = [hashData(params.customer.email)];
  }

  const normPhone = normalizePhone(params.customer?.phone);
  if (normPhone) {
    userData.ph = [hashData(normPhone)];
  }

  const rawFn = params.customer?.firstName ? params.customer.firstName.toLowerCase().replace(/[^a-z]/g, '') : '';
  let rawLn = params.customer?.lastName ? params.customer.lastName.toLowerCase().replace(/[^a-z]/g, '') : '';
  if (rawFn && !rawLn) {
    rawLn = rawFn;
  }
  if (rawFn) {
    userData.fn = [hashData(rawFn)];
  }
  if (rawLn) {
    userData.ln = [hashData(rawLn)];
  }

  const rawCity = (params.customer?.city || 'Dhaka').toLowerCase().replace(/[^a-z]/g, '');
  if (rawCity) {
    userData.ct = [hashData(rawCity)];
  }

  const rawState = (params.customer?.state || params.customer?.city || 'Dhaka').toLowerCase().replace(/[^a-z]/g, '');
  if (rawState) {
    userData.st = [hashData(rawState)];
  }

  const rawZip = (params.customer?.zip || '1200').trim().toLowerCase();
  if (rawZip) {
    userData.zp = [hashData(rawZip)];
  }

  const rawCountry = (params.customer?.country || 'BD').trim().toLowerCase();
  const iso2 = rawCountry === 'bangladesh' ? 'bd' : rawCountry.slice(0, 2);
  userData.country = [hashData(iso2)];

  if (params.customer?.dobd) {
    const d = params.customer.dobd.replace(/\D/g, '').padStart(2, '0');
    if (d) userData.dobd = [hashData(d)];
  }
  if (params.customer?.dobm) {
    const m = params.customer.dobm.replace(/\D/g, '').padStart(2, '0');
    if (m) userData.dobm = [hashData(m)];
  }
  if (params.customer?.doby) {
    const y = params.customer.doby.replace(/\D/g, '');
    if (y.length === 4) userData.doby = [hashData(y)];
  }

  if (params.customer?.externalId) {
    const rawExternalId = params.customer.externalId.trim();
    if (rawExternalId) {
      // Meta CAPI specifies external_id as not hashed (plaintext array matching pixel external_id)
      userData.external_id = [rawExternalId];
    }
  }

  if (params.clientIp) {
    userData.client_ip_address = params.clientIp;
  }

  if (params.clientUserAgent) {
    userData.client_user_agent = params.clientUserAgent;
  }

  if (params.fbp && params.fbp.trim() && params.fbp !== 'undefined' && params.fbp !== 'null') {
    userData.fbp = params.fbp.trim();
  }

  if (params.fbc && params.fbc.trim() && params.fbc !== 'undefined' && params.fbc !== 'null') {
    userData.fbc = params.fbc.trim();
  }

  // Build custom_data
  const customData: Record<string, unknown> = {
    ...(params.customData || {}),
  };

  if (typeof params.total === 'number') {
    customData.value = params.total;
    customData.currency = params.currency || 'BDT';
  }

  if (params.items && params.items.length > 0) {
    customData.content_type = 'product';
    customData.content_ids = params.items.map((i) => i.productId);
    customData.num_items = params.items.reduce((s, i) => s + (i.quantity ?? 1), 0);
    customData.contents = params.items.map((i) => ({
      id: i.productId,
      quantity: i.quantity ?? 1,
      ...(i.unitPrice ? { item_price: i.unitPrice } : {}),
      ...(i.name ? { item_name: i.name } : {}),
    }));
  }

  const payload: Record<string, unknown> = {
    data: [
      {
        event_name: params.eventName,
        event_time: eventTime,
        action_source: 'website',
        event_id: params.eventId,
        event_source_url: params.eventSourceUrl || 'https://denimisia.com/',
        user_data: userData,
        attribution_data: {
          attribution_share: 0.3,
        },
        custom_data: Object.keys(customData).length > 0 ? customData : undefined,
        original_event_data: {
          event_name: params.eventName,
          event_time: eventTime,
        },
      },
    ],
  };

  const testEventCode = params.testEventCode || process.env.META_TEST_EVENT_CODE;
  if (testEventCode) {
    payload.test_event_code = testEventCode;
  }

  try {
    const url = `https://graph.facebook.com/v21.0/${pixelId}/events?access_token=${accessToken}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.events_received) {
      console.log(`[Meta CAPI] Event sent: ${params.eventName} (${params.eventId})`);
      return true;
    }
    console.warn(`[Meta CAPI] Response error for ${params.eventName}:`, json);
    return false;
  } catch (err) {
    console.error(`[Meta CAPI] Network error for ${params.eventName}:`, err);
    return false;
  }
}

/**
 * Convenience helper for Purchase events
 */
export async function sendServerMetaPurchase(params: ServerMetaPurchaseParams): Promise<boolean> {
  return sendServerMetaEvent({
    eventName: 'Purchase',
    eventId: `purchase_${params.orderId}`,
    eventSourceUrl:
      params.eventSourceUrl || `https://denimisia.com/account/orders/${params.orderNumber}`,
    total: params.total,
    currency: 'BDT',
    items: params.items,
    customer: params.customer,
    clientIp: params.clientIp,
    clientUserAgent: params.clientUserAgent,
    fbp: params.fbp,
    fbc: params.fbc,
    testEventCode: params.testEventCode,
  });
}
