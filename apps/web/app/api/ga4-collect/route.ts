import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface Ga4CollectItem {
  item_id: string;
  item_name: string;
  item_brand?: string;
  item_category?: string;
  item_variant?: string;
  price: number;
  quantity?: number;
  index?: number;
}

interface Ga4CollectPayload {
  measurementId?: string;
  eventName: string;
  eventId?: string;
  pageLocation?: string;
  pagePath?: string;
  pageTitle?: string;
  pageReferrer?: string;
  currency?: string;
  value?: number;
  transactionId?: string;
  shipping?: number;
  tax?: number;
  coupon?: string;
  itemListName?: string;
  items?: Ga4CollectItem[];
}

function getClientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || '';
}

function parseOrCreateGaClientId(cookieHeader: string): string {
  const gaMatch = cookieHeader.match(/(^|;\s*)_ga=([^;]+)/);
  if (gaMatch && gaMatch[2]) {
    const val = decodeURIComponent(gaMatch[2]);
    // Standard _ga format: GA1.1.1234567890.1234567890
    const parts = val.split('.');
    if (parts.length >= 4) {
      return `${parts[2]}.${parts[3]}`;
    }
  }
  const fpidMatch = cookieHeader.match(/(^|;\s*)FPID=([^;]+)/);
  if (fpidMatch && fpidMatch[2]) {
    return decodeURIComponent(fpidMatch[2]);
  }
  const rand10 = Math.floor(1000000000 + Math.random() * 9000000000);
  const ts = Math.floor(Date.now() / 1000);
  return `${rand10}.${ts}`;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Ga4CollectPayload;
    if (!body?.eventName) {
      return NextResponse.json({ success: false, message: 'Missing eventName' }, { status: 400 });
    }

    const measurementId = body.measurementId || process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-DVY271VB28';
    const cookieHeader = req.headers.get('cookie') || '';
    const clientIp = getClientIp(req);
    const userAgent = req.headers.get('user-agent') || '';
    const clientId = parseOrCreateGaClientId(cookieHeader);

    // Check consent cookie (Consent Mode v2 gcs parameter)
    let analyticsGranted = false;
    let adGranted = false;
    const consentMatch = cookieHeader.match(/(^|;\s*)denimisia:consent-v1=([^;]+)/);
    if (consentMatch && consentMatch[2]) {
      try {
        const parsed = JSON.parse(decodeURIComponent(consentMatch[2])) as { a?: number; m?: number };
        analyticsGranted = Boolean(parsed.a);
        adGranted = Boolean(parsed.m);
      } catch {}
    }

    // Build GA4 Measurement / sGTM /g/collect query string
    const params = new URLSearchParams({
      v: '2',
      tid: measurementId,
      cid: clientId,
      en: body.eventName,
      gcs: `G1${adGranted ? '1' : '0'}${analyticsGranted ? '1' : '0'}`,
      _s: '1',
      seg: '1',
    });

    if (body.pageLocation) params.set('dl', body.pageLocation);
    if (body.pageTitle) params.set('dt', body.pageTitle);
    if (body.pageReferrer) params.set('dr', body.pageReferrer);
    if (body.currency) params.set('cu', body.currency);
    if (typeof body.value === 'number') params.set('epn.value', String(body.value));
    if (body.transactionId) params.set('ep.transaction_id', body.transactionId);
    if (typeof body.shipping === 'number') params.set('epn.shipping', String(body.shipping));
    if (typeof body.tax === 'number') params.set('epn.tax', String(body.tax));
    if (body.coupon) params.set('ep.coupon', body.coupon);
    if (body.itemListName) params.set('ep.item_list_name', body.itemListName);
    if (body.eventId) params.set('ep.event_id', body.eventId);

    // Encode GA4 ecommerce items (pr1..prN)
    if (Array.isArray(body.items) && body.items.length > 0) {
      body.items.slice(0, 24).forEach((item, idx) => {
        const itemParts = [
          `id${item.item_id}`,
          `nm${item.item_name}`,
          `pr${item.price}`,
          `qt${item.quantity ?? 1}`,
        ];
        if (item.item_brand) itemParts.push(`br${item.item_brand}`);
        if (item.item_category) itemParts.push(`ca${item.item_category}`);
        if (item.item_variant) itemParts.push(`va${item.item_variant}`);
        if (typeof item.index === 'number') itemParts.push(`lp${item.index}`);
        params.set(`pr${idx + 1}`, itemParts.join('~'));
      });
    }

    const sgtmEndpoint = `https://gtm.denimisia.com/g/collect?${params.toString()}`;
    const headers: Record<string, string> = {
      'User-Agent': userAgent,
    };
    if (clientIp) {
      headers['X-Forwarded-For'] = clientIp;
    }
    if (cookieHeader) {
      headers['Cookie'] = cookieHeader;
    }

    const sgtmRes = await fetch(sgtmEndpoint, {
      method: 'POST',
      headers,
      cache: 'no-store',
    });

    const res = NextResponse.json({ success: sgtmRes.ok, status: sgtmRes.status });

    // Extend first-party GA cookies via same-origin HTTP Set-Cookie when analytics consent is granted
    if (analyticsGranted) {
      const host = req.headers.get('host') || '';
      const cookieDomain = host.includes('denimisia.com') ? '.denimisia.com' : undefined;
      if (!cookieHeader.includes('_ga=')) {
        res.cookies.set({
          name: '_ga',
          value: `GA1.1.${clientId}`,
          maxAge: 34560000,
          path: '/',
          domain: cookieDomain,
          sameSite: 'lax',
          secure: true,
          httpOnly: false,
        });
      }
    }

    return res;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'GA4 server-side dispatch error';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
