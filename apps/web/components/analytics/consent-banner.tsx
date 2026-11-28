'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getConsentState, setConsentState } from '@/lib/analytics/consent';

export function ConsentBanner() {
  const [visible, setVisible] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [analytics, setAnalytics] = useState(true);
  const [marketing, setMarketing] = useState(true);

  useEffect(() => {
    const existing = getConsentState();
    if (!existing) {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const handleAcceptAll = () => {
    setConsentState(true, true);
    setVisible(false);
  };

  const handleEssentialOnly = () => {
    setConsentState(false, false);
    setVisible(false);
  };

  const handleSavePrefs = () => {
    setConsentState(analytics, marketing);
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie and privacy preferences"
      className="fixed bottom-4 left-4 right-4 z-[85] mx-auto max-w-2xl border border-ink/15 bg-paper p-5 shadow-2xl md:bottom-6 md:left-6 md:right-auto"
    >
      <div className="space-y-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-ink">
            Privacy &amp; Cookie Settings
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-secondary)]">
            We use cookies for essential cart functionality, store analytics, and personalised offers.
            Review our{' '}
            <Link href="/privacy" className="text-ink underline underline-offset-4">
              Privacy Policy
            </Link>
            .
          </p>
        </div>

        {showPrefs && (
          <div className="space-y-2 border-y border-ink/10 py-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium text-ink">Essential (Cart &amp; Checkout)</span>
              <span className="text-[10px] uppercase tracking-wider text-muted">Always on</span>
            </div>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">Analytics &amp; Store Performance</span>
              <input
                type="checkbox"
                checked={analytics}
                onChange={(e) => setAnalytics(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">Marketing &amp; Attribution</span>
              <input
                type="checkbox"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowPrefs((prev) => !prev)}
            className="mr-auto text-[11px] font-medium uppercase tracking-[0.15em] text-[var(--color-secondary)] underline underline-offset-4 hover:text-ink"
          >
            {showPrefs ? 'Hide options' : 'Customize'}
          </button>
          <button
            type="button"
            onClick={handleEssentialOnly}
            className="border border-ink/25 px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-ink transition-colors hover:border-ink"
          >
            Essential Only
          </button>
          {showPrefs ? (
            <button
              type="button"
              onClick={handleSavePrefs}
              className="bg-ink px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-paper transition-opacity hover:opacity-85"
            >
              Save Preferences
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAcceptAll}
              className="bg-ink px-5 py-2 text-[10px] font-bold uppercase tracking-[0.2em] text-paper transition-opacity hover:opacity-85"
            >
              Accept All
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
