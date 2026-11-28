'use client';

export interface ConsentPreferences {
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
}

export const CONSENT_STORAGE_KEY = 'denimisia:consent-v1';

export const CONSENT_DEFAULT_SCRIPT = `
window.dataLayer = window.dataLayer || [];
function gtag(){window.dataLayer.push(arguments);}
window.gtag = window.gtag || gtag;
gtag('consent', 'default', {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  functionality_storage: 'granted',
  security_storage: 'granted',
  wait_for_update: 500
});
gtag('set', 'ads_data_redaction', true);
gtag('set', 'url_passthrough', true);
try {
  var saved = null;
  var raw = window.localStorage.getItem('${CONSENT_STORAGE_KEY}');
  if (raw) {
    saved = JSON.parse(raw);
  } else {
    var cookieMatch = document.cookie.match(/(^|;\\s*)denimisia:consent-v1=([^;]+)/);
    if (cookieMatch && cookieMatch[2]) {
      var parsedCookie = JSON.parse(decodeURIComponent(cookieMatch[2]));
      saved = { analytics: Boolean(parsedCookie.a), marketing: Boolean(parsedCookie.m) };
    }
  }
  if (saved) {
    gtag('consent', 'update', {
      analytics_storage: saved.analytics ? 'granted' : 'denied',
      ad_storage: saved.marketing ? 'granted' : 'denied',
      ad_user_data: saved.marketing ? 'granted' : 'denied',
      ad_personalization: saved.marketing ? 'granted' : 'denied'
    });
  }
} catch (e) {}
`.trim();

export function getConsentState(): ConsentPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ConsentPreferences>;
      return {
        necessary: true,
        analytics: Boolean(parsed.analytics),
        marketing: Boolean(parsed.marketing),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
    const cookieMatch = document.cookie.match(/(^|;\s*)denimisia:consent-v1=([^;]+)/);
    if (cookieMatch && cookieMatch[2]) {
      const parsedCookie = JSON.parse(decodeURIComponent(cookieMatch[2])) as { a?: number; m?: number };
      return {
        necessary: true,
        analytics: Boolean(parsedCookie.a),
        marketing: Boolean(parsedCookie.m),
        updatedAt: new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function hasAnalyticsConsent(): boolean {
  const state = getConsentState();
  return state === null ? true : Boolean(state.analytics);
}

export function hasMarketingConsent(): boolean {
  const state = getConsentState();
  return state === null ? true : Boolean(state.marketing);
}

export function isMarketingOptedOut(): boolean {
  const state = getConsentState();
  return state !== null && state.marketing === false;
}

export function setConsentState(analytics: boolean, marketing: boolean): ConsentPreferences {
  const prefs: ConsentPreferences = {
    necessary: true,
    analytics,
    marketing,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(prefs));
      const host = window.location.hostname;
      const domainPart = host.includes('denimisia.com') ? '; Domain=.denimisia.com' : '';
      document.cookie = `${CONSENT_STORAGE_KEY}=${encodeURIComponent(
        JSON.stringify({ a: analytics ? 1 : 0, m: marketing ? 1 : 0 }),
      )}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax; Secure${domainPart}`;
    } catch {
      // Storage unavailable
    }

    window.dataLayer = window.dataLayer || [];
    const gtag =
      (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag ??
      function gtagFallback(...args: unknown[]) {
        window.dataLayer.push(args as unknown as Record<string, unknown>);
      };

    gtag('consent', 'update', {
      analytics_storage: analytics ? 'granted' : 'denied',
      ad_storage: marketing ? 'granted' : 'denied',
      ad_user_data: marketing ? 'granted' : 'denied',
      ad_personalization: marketing ? 'granted' : 'denied',
    });

    if (typeof (window as unknown as { fbq?: (...args: unknown[]) => void }).fbq === 'function') {
      try {
        (window as unknown as { fbq: (...args: unknown[]) => void }).fbq(
          'consent',
          marketing ? 'grant' : 'revoke',
        );
      } catch {
        // Ignore fbq consent errors
      }
    }

    window.dataLayer.push({
      event: 'consent_preferences_updated',
      analytics_consent: analytics ? 'granted' : 'denied',
      marketing_consent: marketing ? 'granted' : 'denied',
    });
  }

  return prefs;
}
