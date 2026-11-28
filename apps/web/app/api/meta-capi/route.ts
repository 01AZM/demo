import { NextResponse } from 'next/server';
import { sendServerMetaEvent } from '@/lib/meta-server';
import { auth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

function extractClientIp(req: Request): string | undefined {
  const headerKeys = [
    'cf-connecting-ip',
    'x-real-ip',
    'x-forwarded-for',
    'x-nf-client-connection-ip',
    'true-client-ip',
    'fastly-client-ip',
  ];

  const ips: string[] = [];
  for (const key of headerKeys) {
    const val = req.headers.get(key);
    if (!val) continue;
    const parts = val.split(',').map((s) => s.trim()).filter(Boolean);
    ips.push(...parts);
  }

  // Meta strongly prefers IPv6 over IPv4 for IPv6-enabled visitors
  const ipv6 = ips.find((ip) => ip.includes(':') && !ip.startsWith('::ffff:'));
  if (ipv6) return ipv6;

  const ipv4 = ips.find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
  return ipv4 || ips[0] || undefined;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      eventName,
      eventId,
      eventSourceUrl,
      total,
      currency,
      items,
      customer,
      fbp,
      fbc,
      testEventCode,
      customData,
    } = body;

    if (!eventName || !eventId) {
      return NextResponse.json(
        { success: false, message: 'eventName and eventId required' },
        { status: 400 }
      );
    }

    const clientIp = extractClientIp(req);
    const clientUserAgent = req.headers.get('user-agent') || undefined;

    // Cookie fallback for fbp / fbc / visitor external_id
    const cookieHeader = req.headers.get('cookie') || '';
    let extractedFbp = fbp;
    let extractedFbc = fbc;
    if (!extractedFbp) {
      const match = cookieHeader.match(/(^|;\s*)_fbp=([^;]+)/);
      if (match && match[2]) extractedFbp = decodeURIComponent(match[2]);
    }
    if (!extractedFbc) {
      const match = cookieHeader.match(/(^|;\s*)_fbc=([^;]+)/);
      if (match && match[2]) extractedFbc = decodeURIComponent(match[2]);
    }
    // Also parse fbclid from eventSourceUrl or referer if fbc is still missing
    if (!extractedFbc) {
      const refUrl = eventSourceUrl || req.headers.get('referer') || '';
      try {
        const u = new URL(refUrl);
        const fbclid = u.searchParams.get('fbclid');
        if (fbclid) {
          extractedFbc = `fb.1.${Date.now()}.${fbclid}`;
        }
      } catch {}
    }

    // Read fallback customer data from persistent first-party _dm_cu cookie
    let cookieCustomer: Record<string, string> = {};
    const cuMatch = cookieHeader.match(/(^|;\s*)_dm_cu=([^;]+)/);
    if (cuMatch && cuMatch[2]) {
      try {
        cookieCustomer = JSON.parse(decodeURIComponent(cuMatch[2]));
      } catch {}
    }

    // Session user fallback for authenticated customers
    let sessionUser: { email?: string | null; name?: string | null; id?: string } | null = null;
    try {
      const session = await auth();
      if (session?.user) {
        sessionUser = session.user as { email?: string | null; name?: string | null; id?: string };
      }
    } catch {}

    const effectiveEmail =
      customer?.email ||
      cookieCustomer.em ||
      (sessionUser?.email ? sessionUser.email : undefined);

    const effectivePhone =
      customer?.phone ||
      cookieCustomer.ph;

    let firstName = customer?.firstName || cookieCustomer.fn;
    let lastName = customer?.lastName || cookieCustomer.ln;
    const rawName = customer?.name || (!firstName && sessionUser?.name ? sessionUser.name : undefined);
    if (rawName && (!firstName || !lastName)) {
      const parts = rawName.trim().split(/\s+/);
      firstName = firstName || parts[0];
      lastName = lastName || (parts.length > 1 ? parts.slice(1).join(' ') : parts[0]);
    }
    if (firstName && !lastName) {
      lastName = firstName;
    }

    let resolvedExternalId =
      customer?.externalId ||
      cookieCustomer.external_id ||
      (sessionUser?.id ? sessionUser.id : undefined);

    if (!resolvedExternalId) {
      const vidMatch = cookieHeader.match(/(^|;\s*)_dm_vid=([^;]+)/);
      if (vidMatch && vidMatch[2]) resolvedExternalId = decodeURIComponent(vidMatch[2]);
    }

    const mergedCustomer = {
      city: customer?.city || cookieCustomer.ct || 'Dhaka',
      state: customer?.state || cookieCustomer.st || customer?.city || 'Dhaka',
      country: customer?.country || cookieCustomer.country || 'bd',
      zip: customer?.zip || cookieCustomer.zp || '1200',
      ...(customer || {}),
      ...(effectiveEmail ? { email: effectiveEmail } : {}),
      ...(effectivePhone ? { phone: effectivePhone } : {}),
      ...(firstName ? { firstName } : {}),
      ...(lastName ? { lastName } : {}),
      ...(resolvedExternalId ? { externalId: resolvedExternalId } : {}),
      dobd: customer?.dobd || cookieCustomer.dobd,
      dobm: customer?.dobm || cookieCustomer.dobm,
      doby: customer?.doby || cookieCustomer.doby,
    };

    // Fire server CAPI event asynchronously
    const success = await sendServerMetaEvent({
      eventName,
      eventId,
      eventSourceUrl: eventSourceUrl || req.headers.get('referer') || undefined,
      total,
      currency,
      items,
      customer: mergedCustomer,
      clientIp,
      clientUserAgent,
      fbp: extractedFbp,
      fbc: extractedFbc,
      testEventCode,
      customData,
    });

    const res = NextResponse.json({ success, eventId });

    // Extend Meta first-party cookies via HTTP Set-Cookie to bypass Safari ITP when marketing consent is granted
    const consentMatch = cookieHeader.match(/(^|;\s*)denimisia:consent-v1=([^;]+)/);
    let hasMarketingConsent = true;
    if (consentMatch && consentMatch[2]) {
      try {
        const parsed = JSON.parse(decodeURIComponent(consentMatch[2]));
        if (parsed && parsed.m === 0) hasMarketingConsent = false;
      } catch {}
    }
    if (hasMarketingConsent) {
      const host = req.headers.get('host') || '';
      const cookieDomain = host.includes('denimisia.com') ? '.denimisia.com' : undefined;
      if (extractedFbp) {
        res.cookies.set({
          name: '_fbp',
          value: extractedFbp,
          maxAge: 34560000,
          path: '/',
          domain: cookieDomain,
          sameSite: 'lax',
          secure: true,
          httpOnly: false,
        });
      }
      if (extractedFbc) {
        res.cookies.set({
          name: '_fbc',
          value: extractedFbc,
          maxAge: 7776000,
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
    const message = err instanceof Error ? err.message : 'Meta CAPI dispatch error';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
