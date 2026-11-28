/**
 * GA4 Enhanced Ecommerce dataLayer helper.
 * Strictly zero plaintext PII is ever pushed into window.dataLayer.
 */

export interface Ga4EcommerceItem {
  item_id: string;
  item_name: string;
  item_brand?: string;
  item_category?: string;
  item_variant?: string;
  price: number;
  quantity?: number;
  index?: number;
}

function pushEcommerce(event: string, ecommerce: Record<string, unknown>, eventId?: string) {
  if (typeof window === 'undefined') return;
  window.dataLayer = window.dataLayer || [];
  // Google-recommended clear of previous ecommerce payload before pushing new event
  window.dataLayer.push({ ecommerce: null } as unknown as Record<string, unknown>);
  const payload: Record<string, unknown> = {
    event,
    ecommerce: {
      ...ecommerce,
      ...(eventId ? { event_id: eventId } : {}),
    },
  };
  if (eventId) {
    payload.event_id = eventId;
  }
  window.dataLayer.push(payload);

  // Dispatch directly via gtag.js -> sGTM (https://gtm.denimisia.com/g/collect)
  try {
    const gtag = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
    if (typeof gtag === 'function') {
      gtag('event', event, {
        ...ecommerce,
        ...(eventId ? { event_id: eventId } : {}),
        server_container_url: 'https://gtm.denimisia.com',
        transport_url: 'https://gtm.denimisia.com',
        first_party_collection: true,
      });
    }
  } catch {}
}

export function trackGa4ViewItemList(listName: string, items: Ga4EcommerceItem[], eventId?: string): void {
  if (!items.length) return;
  pushEcommerce(
    'view_item_list',
    {
      item_list_name: listName,
      currency: 'BDT',
      items: items.slice(0, 24).map((item, idx) => ({
        ...item,
        item_brand: item.item_brand ?? 'Denimisia',
        index: item.index ?? idx,
        quantity: item.quantity ?? 1,
      })),
    },
    eventId
  );
}

export function trackGa4SelectItem(listName: string, item: Ga4EcommerceItem, eventId?: string): void {
  pushEcommerce(
    'select_item',
    {
      item_list_name: listName,
      currency: 'BDT',
      items: [
        {
          ...item,
          item_brand: item.item_brand ?? 'Denimisia',
          quantity: item.quantity ?? 1,
        },
      ],
    },
    eventId
  );
}

export function trackGa4ViewItem(item: Ga4EcommerceItem, eventId?: string): void {
  pushEcommerce(
    'view_item',
    {
      currency: 'BDT',
      value: item.price,
      items: [
        {
          ...item,
          item_brand: item.item_brand ?? 'Denimisia',
          quantity: item.quantity ?? 1,
        },
      ],
    },
    eventId
  );
}

export function trackGa4AddToCart(item: Ga4EcommerceItem, eventId?: string): void {
  const qty = item.quantity ?? 1;
  pushEcommerce(
    'add_to_cart',
    {
      currency: 'BDT',
      value: Number((item.price * qty).toFixed(2)),
      items: [
        {
          ...item,
          item_brand: item.item_brand ?? 'Denimisia',
          quantity: qty,
        },
      ],
    },
    eventId
  );
}

export function trackGa4BeginCheckout(
  items: Ga4EcommerceItem[],
  value: number,
  coupon?: string,
  eventId?: string
): void {
  if (!items.length) return;
  pushEcommerce(
    'begin_checkout',
    {
      currency: 'BDT',
      value,
      ...(coupon ? { coupon } : {}),
      items: items.map((item) => ({
        ...item,
        item_brand: item.item_brand ?? 'Denimisia',
        quantity: item.quantity ?? 1,
      })),
    },
    eventId
  );
}

export function trackGa4Purchase(params: {
  transactionId: string;
  value: number;
  shipping?: number;
  coupon?: string;
  items: Ga4EcommerceItem[];
  eventId?: string;
}): void {
  if (typeof window === 'undefined' || !params.transactionId) return;

  const dedupeKey = `denimisia:ga4-purchase:${params.transactionId}`;
  try {
    if (window.sessionStorage.getItem(dedupeKey) === '1') {
      return;
    }
    window.sessionStorage.setItem(dedupeKey, '1');
  } catch {
    // Ignore storage errors
  }

  pushEcommerce(
    'purchase',
    {
      transaction_id: params.transactionId,
      currency: 'BDT',
      value: params.value,
      shipping: params.shipping ?? 0,
      tax: 0,
      ...(params.coupon ? { coupon: params.coupon } : {}),
      items: params.items.map((item) => ({
        ...item,
        item_brand: item.item_brand ?? 'Denimisia',
        quantity: item.quantity ?? 1,
      })),
    },
    params.eventId
  );
}
