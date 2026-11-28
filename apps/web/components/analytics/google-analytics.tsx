'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

interface GoogleAnalyticsRouteTrackerProps {
  measurementId: string;
}

export function GoogleAnalyticsRouteTracker({ measurementId }: GoogleAnalyticsRouteTrackerProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isFirstLoad = useRef(true);

  useEffect(() => {
    // Initial page_view is fired automatically by gtag('config', measurementId) on load
    if (isFirstLoad.current) {
      isFirstLoad.current = false;
      return;
    }
    if (!pathname || typeof window === 'undefined' || typeof (window as any).gtag !== 'function') {
      return;
    }

    const query = searchParams?.toString();
    const url = query ? `${pathname}?${query}` : pathname;

    (window as any).gtag('event', 'page_view', {
      page_path: url,
      page_location: window.location.href,
      page_title: document.title,
      send_to: measurementId,
      server_container_url: 'https://gtm.denimisia.com',
      transport_url: 'https://gtm.denimisia.com',
      first_party_collection: true,
    });
  }, [pathname, searchParams, measurementId]);

  return null;
}
