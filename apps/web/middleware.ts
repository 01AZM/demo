import { auth } from '@/lib/auth';
import { NextResponse, type NextRequest } from 'next/server';

function parseConsentCookie(raw: string | undefined): { analytics: boolean; marketing: boolean } {
  if (!raw) return { analytics: true, marketing: true };
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as { a?: number | boolean; m?: number | boolean };
    return {
      analytics: parsed.a === undefined ? true : Boolean(parsed.a),
      marketing: parsed.m === undefined ? true : Boolean(parsed.m),
    };
  } catch {
    return { analytics: true, marketing: true };
  }
}

function generateRandomDigits(len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += Math.floor(Math.random() * 10).toString();
  }
  return out;
}

// Auth guard for `/account/*` paths.
//
// The same check lives in `app/account/layout.tsx` for defense-in-depth, but
// when the layout fires `redirect('/login')` mid-stream Next.js emits an
// HTTP 200 with an embedded meta-refresh tag instead of a proper 307 with
// `Location`. Real browsers honor the meta-refresh after ~1s, but the brief
// account-shell flash is poor UX and non-browser tooling (curl, Postman,
// security scanners) reads the 200 as "the page is accessible without auth"
// — which it isn't, but the appearance matters.
//
// Middleware runs before any streaming begins, so we can return a real 307
// with `Location: /login?callbackUrl=...` and skip the flash entirely.
export default async function middleware(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  // Auth guard for `/account/*` paths
  if (pathname.startsWith('/account')) {
    const session = await auth();
    if (!session) {
      const loginUrl = new URL('/login', req.nextUrl);
      loginUrl.searchParams.set(
        'callbackUrl',
        pathname + req.nextUrl.search,
      );
      return NextResponse.redirect(loginUrl);
    }
  }

  const res = NextResponse.next();

  // Strictly respect user consent before setting any analytics or marketing cookies
  const consentCookie = req.cookies.get('denimisia:consent-v1')?.value;
  const { analytics, marketing } = parseConsentCookie(consentCookie);

  const host = req.nextUrl.hostname;
  const cookieDomain = host.includes('denimisia.com') ? '.denimisia.com' : undefined;
  const ITP_MAX_AGE = 34560000; // 400 days (maximum Safari/Chrome cookie lifetime)

  if (analytics) {
    const masterId =
      req.cookies.get('_stape_mc')?.value ||
      `mc_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

    // 1. Stape Cookie Keeper master cookies (server-set HTTP Set-Cookie to bypass ITP 7-day JS cap)
    res.cookies.set({
      name: '_stape_mc',
      value: masterId,
      maxAge: ITP_MAX_AGE,
      path: '/',
      domain: cookieDomain,
      sameSite: 'lax',
      secure: true,
      httpOnly: false,
    });

    res.cookies.set({
      name: '_sbp',
      value: req.cookies.get('_sbp')?.value || masterId,
      maxAge: ITP_MAX_AGE,
      path: '/',
      domain: cookieDomain,
      sameSite: 'lax',
      secure: true,
      httpOnly: false,
    });

    // 2. GA4 Server-Side First-Party ID (FPID) - HttpOnly to be fully immune to Safari ITP
    const existingFpid = req.cookies.get('FPID')?.value;
    if (!existingFpid) {
      const fpidVal = `FPID2.2.${Date.now()}.${generateRandomDigits(10)}`;
      res.cookies.set({
        name: 'FPID',
        value: fpidVal,
        maxAge: ITP_MAX_AGE,
        path: '/',
        domain: cookieDomain,
        sameSite: 'lax',
        secure: true,
        httpOnly: true,
      });
    } else {
      res.cookies.set({
        name: 'FPID',
        value: existingFpid,
        maxAge: ITP_MAX_AGE,
        path: '/',
        domain: cookieDomain,
        sameSite: 'lax',
        secure: true,
        httpOnly: true,
      });
    }

    // 3. Extend all _ga and _ga_* session cookies via same-origin HTTP Set-Cookie
    for (const c of req.cookies.getAll()) {
      if (c.name === '_ga' || c.name.startsWith('_ga_')) {
        res.cookies.set({
          name: c.name,
          value: c.value,
          maxAge: ITP_MAX_AGE,
          path: '/',
          domain: cookieDomain,
          sameSite: 'lax',
          secure: true,
          httpOnly: false,
        });
      }
    }
  }

  if (marketing) {
    // 1. Server-set/extended Meta _fbp cookie (400 days)
    const existingFbp = req.cookies.get('_fbp')?.value;
    const fbpValue = existingFbp || `fb.1.${Date.now()}.${generateRandomDigits(10)}`;
    res.cookies.set({
      name: '_fbp',
      value: fbpValue,
      maxAge: ITP_MAX_AGE,
      path: '/',
      domain: cookieDomain,
      sameSite: 'lax',
      secure: true,
      httpOnly: false,
    });

    // 2. Server-set/extended Meta _fbc cookie when fbclid is present or cookie exists (90 days)
    const fbclid = req.nextUrl.searchParams.get('fbclid');
    const existingFbc = req.cookies.get('_fbc')?.value;
    const fbcValue = fbclid ? `fb.1.${Date.now()}.${fbclid}` : existingFbc;
    if (fbcValue) {
      res.cookies.set({
        name: '_fbc',
        value: fbcValue,
        maxAge: 7776000, // 90 days
        path: '/',
        domain: cookieDomain,
        sameSite: 'lax',
        secure: true,
        httpOnly: false,
      });
    }

    // 3. Server-set/extended TikTok ttclid and _ttp cookies (400 days)
    const ttclidParam = req.nextUrl.searchParams.get('ttclid');
    const existingTtclid = req.cookies.get('ttclid')?.value;
    const ttclidValue = ttclidParam || existingTtclid;
    if (ttclidValue) {
      res.cookies.set({
        name: 'ttclid',
        value: ttclidValue,
        maxAge: ITP_MAX_AGE,
        path: '/',
        domain: cookieDomain,
        sameSite: 'lax',
        secure: true,
        httpOnly: false,
      });
    }
    const existingTtp = req.cookies.get('_ttp')?.value;
    if (existingTtp) {
      res.cookies.set({
        name: '_ttp',
        value: existingTtp,
        maxAge: ITP_MAX_AGE,
        path: '/',
        domain: cookieDomain,
        sameSite: 'lax',
        secure: true,
        httpOnly: false,
      });
    }

    // 4. First-party visitor ID (_dm_vid) extended server-side (400 days)
    const existingVid = req.cookies.get('_dm_vid')?.value;
    const vidValue = existingVid || `dm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    res.cookies.set({
      name: '_dm_vid',
      value: vidValue,
      maxAge: ITP_MAX_AGE,
      path: '/',
      domain: cookieDomain,
      sameSite: 'lax',
      secure: true,
      httpOnly: false,
    });
  }

  return res;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - api routes (/api/*)
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, sitemap.xml, robots.txt
     */
    '/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)',
  ],
};
