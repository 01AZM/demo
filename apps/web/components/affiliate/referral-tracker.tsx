'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStorePolicies } from '@/lib/policies';

const REF_STORAGE_KEY = 'denimisia:affiliate-ref';
const REF_COOKIE_NAME = 'denimisia_ref';

interface StoredReferral {
  code: string;
  expiresAt: number;
}

export function getStoredReferralCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(REF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredReferral>;
      if (parsed.code && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
        return parsed.code;
      }
      window.localStorage.removeItem(REF_STORAGE_KEY);
    }
    const cookieMatch = document.cookie
      .split('; ')
      .find((row) => row.startsWith(`${REF_COOKIE_NAME}=`));
    if (cookieMatch) {
      return decodeURIComponent(cookieMatch.split('=')[1] ?? '') || null;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function ReferralTracker() {
  const searchParams = useSearchParams();
  const policies = useStorePolicies();

  useEffect(() => {
    const ref = searchParams.get('ref')?.trim();
    if (!ref || ref.length > 64) return;
    if (!/^[a-zA-Z0-9_-]+$/.test(ref)) return;

    const windowDays = policies.affiliateConfig?.attributionWindowDays || 30;
    const maxAgeSec = windowDays * 24 * 60 * 60;
    const expiresAt = Date.now() + maxAgeSec * 1000;

    try {
      window.localStorage.setItem(
        REF_STORAGE_KEY,
        JSON.stringify({ code: ref.toUpperCase(), expiresAt }),
      );
      document.cookie = `${REF_COOKIE_NAME}=${encodeURIComponent(
        ref.toUpperCase(),
      )}; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax`;
    } catch {
      // Ignore storage write errors
    }
  }, [searchParams, policies.affiliateConfig?.attributionWindowDays]);

  return null;
}
