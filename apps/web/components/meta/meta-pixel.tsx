'use client';

import { useEffect, useRef } from 'react';
import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  META_PIXEL_ID,
  getUserMatchData,
  setUserMatchData,
  trackMetaEvent,
  dispatchServerCapi,
  getOrCreateVisitorId,
  getFbpCookie,
  getFbcCookie,
} from '@/lib/meta-pixel';
import { hasMarketingConsent } from '@/lib/analytics/consent';

interface MetaPixelProps {
  pixelId?: string;
}

export function MetaPixel({ pixelId }: MetaPixelProps) {
  const { data: session } = useSession();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastTrackedPathRef = useRef<string | null>(null);
  const lastSyncedMatchRef = useRef<string>('');
  const activePixelId = (pixelId && pixelId.trim()) || META_PIXEL_ID;

  // Synchronize visitor properties and existing match data to Meta Pixel
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__DENIMISIA_PIXEL_ID = activePixelId;
      if (!hasMarketingConsent()) return;
      const vid = getOrCreateVisitorId();
      getFbpCookie();
      getFbcCookie();
      const match = getUserMatchData();
      if ((window as any).fbq) {
        try {
          const props: Record<string, string> = { external_id: vid || '' };
          if (match.email) props.em = match.email;
          if (match.phone) props.ph = match.phone;
          if (match.first_name) props.fn = match.first_name;
          if (match.last_name) props.ln = match.last_name;
          props.ct = match.city || 'Dhaka';
          props.st = match.state || 'Dhaka';
          props.country = match.country || 'bd';
          props.zp = match.zip || '1200';
          if (match.doby && match.dobm && match.dobd) {
            props.db = `${match.doby}${match.dobm}${match.dobd}`;
          }
          (window as any).fbq('setUserProperties', activePixelId, props);
        } catch {}
      }
    }
  }, [activePixelId]);

  // Universal Customer Data Autocapture (forms & campaign URL parameters)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Capture URL parameters from marketing campaigns
    try {
      const sp = new URLSearchParams(window.location.search);
      const urlEmail = sp.get('email') || sp.get('em');
      const urlPhone = sp.get('phone') || sp.get('ph') || sp.get('mobile');
      const urlName = sp.get('name') || sp.get('fn');
      const urlDob = sp.get('dob') || sp.get('birthdate');

      const urlUpdates: any = {};
      if (urlEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(urlEmail.trim())) {
        urlUpdates.email = urlEmail.trim().toLowerCase();
      }
      if (urlPhone) {
        const cleaned = urlPhone.replace(/[^\d+]/g, '');
        if (cleaned.length >= 10) urlUpdates.phone = cleaned;
      }
      if (urlName && urlName.trim().length >= 2) {
        urlUpdates.name = urlName.trim();
      }
      if (urlDob) {
        urlUpdates.dob = urlDob.trim();
      }
      if (Object.keys(urlUpdates).length > 0) {
        setUserMatchData(urlUpdates);
      }
    } catch {}

    // 2. Global form input listener across all user forms
    const handleInput = (e: Event) => {
      const target = e.target as HTMLInputElement | null;
      if (!target || typeof target.value !== 'string') return;
      const val = target.value.trim();
      if (!val) return;

      const inputType = target.type?.toLowerCase() || '';
      const inputName = (target.name || target.id || '').toLowerCase();
      const autocomplete = (target.autocomplete || '').toLowerCase();

      const isEmail =
        inputType === 'email' ||
        inputName.includes('email') ||
        autocomplete.includes('email') ||
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);

      const isPhone =
        inputType === 'tel' ||
        inputName.includes('phone') ||
        inputName.includes('mobile') ||
        autocomplete.includes('tel') ||
        /^(?:\+?88)?01[3-9]\d{8}$/.test(val.replace(/[^\d+]/g, ''));

      const isName =
        inputName === 'name' ||
        inputName === 'fullname' ||
        inputName === 'guestname' ||
        autocomplete === 'name';

      if (isEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
        setUserMatchData({ email: val.toLowerCase() });
      } else if (isPhone) {
        const cleaned = val.replace(/[^\d+]/g, '');
        if (cleaned.length >= 10) {
          setUserMatchData({ phone: cleaned });
        }
      } else if (isName && val.length >= 2 && !val.includes('@') && !/\d{5}/.test(val)) {
        setUserMatchData({ name: val });
      }
    };

    document.addEventListener('change', handleInput, true);
    document.addEventListener('blur', handleInput, true);
    return () => {
      document.removeEventListener('change', handleInput, true);
      document.removeEventListener('blur', handleInput, true);
    };
  }, []);

  useEffect(() => {
    const query = searchParams?.toString() ?? '';
    const fullUrl = query ? `${pathname}?${query}` : pathname;
    if (lastTrackedPathRef.current === null) {
      lastTrackedPathRef.current = fullUrl;
      const initialPvId =
        (typeof window !== 'undefined' && (window as any).__DENIMISIA_INITIAL_PV_ID) ||
        `pv_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      if (typeof window !== 'undefined') {
        (window as any).__DENIMISIA_INITIAL_PV_ID = initialPvId;
      }
      // Dispatch server CAPI for initial pageview so server covers 100% of pageviews without duplicate browser call
      dispatchServerCapi('PageView', {}, initialPvId);
      return;
    }
    if (lastTrackedPathRef.current !== fullUrl) {
      lastTrackedPathRef.current = fullUrl;
      const pageEventId = `pv_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      trackMetaEvent('PageView', {}, pageEventId);
      if (typeof window !== 'undefined') {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({
          event: 'virtual_page_view',
          page_path: pathname,
          event_id: pageEventId,
        });
      }
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    if (session?.user) {
      const user = session.user as { id?: string; email?: string | null; name?: string | null };
      if (user.id || user.email) {
        const key = `${user.id || ''}:${user.email || ''}:${user.name || ''}`;
        if (lastSyncedMatchRef.current !== key) {
          lastSyncedMatchRef.current = key;
          const externalId = user.id || getOrCreateVisitorId();
          setUserMatchData({
            external_id: externalId,
            email: user.email ?? undefined,
            name: user.name ?? undefined,
          });
          if (typeof window !== 'undefined' && (window as any).fbq) {
            try {
              const nameParts = (user.name || '').trim().split(/\s+/);
              (window as any).fbq('setUserProperties', activePixelId, {
                external_id: externalId,
                ...(user.email ? { em: user.email } : {}),
                ...(nameParts[0] ? { fn: nameParts[0], ln: nameParts.slice(1).join(' ') || nameParts[0] } : {}),
              });
            } catch {}
          }
        }
      }
    }
  }, [session, activePixelId]);

  return (
    <>
      <Script
        id="facebook-pixel"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            !function(f,b,e,v,n,t,s)
            {if(f.fbq && f.fbq.loaded)return;n=f.fbq=f.fbq||function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=n.queue||[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            if (!window.__fbq_initialized) {
              window.__fbq_initialized = true;
              var marketingOptedOut = false;
              try {
                var cRaw = localStorage.getItem('denimisia:consent-v1');
                if (cRaw) {
                  var cParsed = JSON.parse(cRaw);
                  if (cParsed && cParsed.marketing === false) marketingOptedOut = true;
                } else {
                  var cM = document.cookie.match(/(^|;\\s*)denimisia:consent-v1=([^;]+)/);
                  if (cM && cM[2]) {
                    var cc = JSON.parse(decodeURIComponent(cM[2]));
                    if (cc && cc.m === 0) marketingOptedOut = true;
                  }
                }
              } catch (e) {}
              fbq('consent', marketingOptedOut ? 'revoke' : 'grant');

              var initialPvId = window.__DENIMISIA_INITIAL_PV_ID || ('pv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));
              window.__DENIMISIA_INITIAL_PV_ID = initialPvId;
              var vid = '';
              var em = '', ph = '', fn = '', ln = '';
              try {
                if (!marketingOptedOut) {
                  var m = document.cookie.match(/(^|;\\s*)_dm_vid=([^;]+)/);
                  if (m && m[2]) { vid = decodeURIComponent(m[2]); }
                  else {
                    vid = localStorage.getItem('denimisia:visitor_id') || ('dm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11));
                    localStorage.setItem('denimisia:visitor_id', vid);
                    document.cookie = '_dm_vid=' + encodeURIComponent(vid) + '; path=/; max-age=34560000; SameSite=Lax; Secure';
                  }
                  var fbclidMatch = new URL(window.location.href).searchParams.get('fbclid');
                  if (fbclidMatch) {
                    var fbc = 'fb.1.' + Date.now() + '.' + fbclidMatch;
                    localStorage.setItem('meta_fbc', fbc);
                    localStorage.setItem('meta_fbclid', fbclidMatch);
                    document.cookie = '_fbc=' + fbc + '; path=/; max-age=7776000; SameSite=Lax; Secure';
                  } else {
                    var sf = localStorage.getItem('meta_fbc');
                    if (sf) { document.cookie = '_fbc=' + sf + '; path=/; max-age=7776000; SameSite=Lax; Secure'; }
                  }
                }
                var storedUser = localStorage.getItem('denimisia:meta-match-user');
                if (storedUser) {
                  var u = JSON.parse(storedUser);
                  if (u.email) em = u.email;
                  if (u.phone) ph = u.phone;
                  if (u.first_name) fn = u.first_name;
                  if (u.last_name) ln = u.last_name;
                }
                if (!em || !ph || !fn) {
                  var cuM = document.cookie.match(/(^|;\\s*)_dm_cu=([^;]+)/);
                  if (cuM && cuM[2]) {
                    try {
                      var cu = JSON.parse(decodeURIComponent(cuM[2]));
                      if (cu.em && !em) em = cu.em;
                      if (cu.ph && !ph) ph = cu.ph;
                      if (cu.fn && !fn) fn = cu.fn;
                      if (cu.ln && !ln) ln = cu.ln;
                    } catch(err) {}
                  }
                }
              } catch(e) {}
              var initProps = {
                country: 'bd',
                ct: 'dhaka',
                st: 'dhaka',
                zp: '1200'
              };
              if (vid) initProps.external_id = vid;
              if (em) initProps.em = em;
              if (ph) initProps.ph = ph;
              if (fn) initProps.fn = fn;
              if (ln) initProps.ln = ln;
              fbq('init', '${activePixelId}', initProps);
              fbq('track', 'PageView', {}, { eventID: initialPvId });
              window.dataLayer = window.dataLayer || [];
              window.dataLayer.push({
                event: 'page_view_init',
                event_id: initialPvId
              });
            }
          `,
        }}
      />
      <noscript>
        <img
          height="1"
          width="1"
          style={{ display: 'none' }}
          src={`https://www.facebook.com/tr?id=${activePixelId}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  );
}
