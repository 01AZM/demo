'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { getSupabase } from '@/lib/supabase';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';
const HEARTBEAT_INTERVAL_MS = 25_000;

interface DeviceInfo {
  type: 'mobile' | 'tablet' | 'desktop';
  browser: string;
  os: string;
}

function getOrCreatePersistentId(key: string, prefix: string, storage: Storage): string {
  try {
    let id = storage.getItem(key);
    if (!id) {
      id = `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      storage.setItem(key, id);
    }
    return id;
  } catch {
    return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function parseClientEnvironment(): DeviceInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { type: 'desktop', browser: 'Unknown', os: 'Unknown' };
  }

  const ua = navigator.userAgent.toLowerCase();
  const width = window.innerWidth;

  // Device type
  let type: 'mobile' | 'tablet' | 'desktop' = 'desktop';
  if (/ipad|tablet|(android(?!.*mobile))/.test(ua) || (width >= 768 && width < 1024)) {
    type = 'tablet';
  } else if (/iphone|ipod|android.*mobile|mobile/.test(ua) || width < 768) {
    type = 'mobile';
  }

  // Browser
  let browser = 'Browser';
  if (/edg\//.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/.test(ua)) browser = 'Samsung';
  else if (/chrome\//.test(ua)) browser = 'Chrome';
  else if (/firefox\//.test(ua)) browser = 'Firefox';
  else if (/safari\//.test(ua)) browser = 'Safari';

  // Operating system
  let os = 'OS';
  if (/iphone|ipad|ipod/.test(ua)) os = 'iOS';
  else if (/android/.test(ua)) os = 'Android';
  else if (/macintosh|mac os x/.test(ua)) os = 'macOS';
  else if (/windows nt/.test(ua)) os = 'Windows';
  else if (/linux/.test(ua)) os = 'Linux';

  return { type, browser, os };
}

export function LiveVisitorBeacon() {
  const pathname = usePathname();
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Persistent visitor across visits (localStorage) & single-tab session (sessionStorage)
    const visitorId = getOrCreatePersistentId('denimisia_vid', 'v', window.localStorage);
    const sessionId = getOrCreatePersistentId('denimisia_sid', 's', window.sessionStorage);
    const device = parseClientEnvironment();
    const referrer = document.referrer || '';

    // ── 1. Supabase Realtime Presence Channel ──────────────────────────────
    const supabase = getSupabase();
    let presenceChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

    if (supabase) {
      try {
        presenceChannel = supabase.channel('online-visitors', {
          config: {
            presence: { key: sessionId },
          },
        });

        presenceChannel
          .subscribe(async (status) => {
            if (status === 'SUBSCRIBED' && presenceChannel) {
              await presenceChannel.track({
                visitorId,
                sessionId,
                path: pathname || '/',
                title: typeof document !== 'undefined' ? document.title : '',
                device: device.type,
                browser: device.browser,
                os: device.os,
                referrer,
                onlineAt: new Date().toISOString(),
              }).catch(() => {});
            }
          });
      } catch {
        // Fall back cleanly to HTTP beacon
      }
    }

    // ── 2. HTTP Heartbeat + Database Sync ─────────────────────────────────
    const sendHttpHeartbeat = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      const payload = JSON.stringify({
        visitorId,
        sessionId,
        path: pathname || '/',
        title: typeof document !== 'undefined' ? document.title : '',
        device: device.type,
        browser: device.browser,
        os: device.os,
        referrer,
      });

      const url = `${API}/analytics/heartbeat`;

      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        try {
          const blob = new Blob([payload], { type: 'application/json' });
          if (navigator.sendBeacon(url, blob)) return;
        } catch {}
      }

      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    };

    // Update presence on path change
    if (lastPathRef.current !== pathname) {
      lastPathRef.current = pathname;
      sendHttpHeartbeat();

      if (presenceChannel) {
        presenceChannel.track({
          visitorId,
          sessionId,
          path: pathname || '/',
          title: typeof document !== 'undefined' ? document.title : '',
          device: device.type,
          browser: device.browser,
          os: device.os,
          referrer,
          onlineAt: new Date().toISOString(),
        }).catch(() => {});
      }
    }

    const intervalId = window.setInterval(sendHttpHeartbeat, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHttpHeartbeat();
        if (presenceChannel) {
          presenceChannel.track({
            visitorId,
            sessionId,
            path: pathname || '/',
            title: typeof document !== 'undefined' ? document.title : '',
            device: device.type,
            browser: device.browser,
            os: device.os,
            referrer,
            onlineAt: new Date().toISOString(),
          }).catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (presenceChannel) {
        try {
          presenceChannel.untrack().catch(() => {});
          presenceChannel.unsubscribe().catch(() => {});
        } catch {}
      }
    };
  }, [pathname]);

  return null;
}
