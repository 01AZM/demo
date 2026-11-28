'use client';

/**
 * SlotsProvider — hydrates the client tree with PageSlot data fetched
 * server-side in app/layout.tsx.
 *
 * Why: the search overlay, mega-menu, and Shop-by-Fit carousel each used to
 * fetch their PageSlot data in a useEffect. That meant the initial render
 * baked in the hardcoded fallback URL (Unsplash), then the slot asset
 * swapped in after hydration — a 0.1s flash on every page load.
 *
 * By preloading the slot data on the server and handing it to the client
 * tree through this provider, the slot asset is available on the very
 * first render, so the fallback URL only shows when a slot genuinely
 * has no uploaded asset.
 *
 * Graceful degradation: if the API is unavailable, fetchPageSlots returns
 * [] (see apps/web/lib/page-slots.ts). The provider receives an empty
 * array, usePageSlots returns [], pickSlot returns undefined, and
 * resolveSlotUrl falls back to the caller's fallback URL — same behavior
 * as before, no errors, no crashes.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { PageSlotRecord } from '@/lib/page-slots';

interface SlotsState {
  readonly slotsByPage: ReadonlyMap<string, readonly PageSlotRecord[]>;
}

const SlotsContext = createContext<SlotsState | null>(null);

interface SlotsProviderProps {
  /**
   * Each entry is the slot list for a single page, fetched server-side.
   * Indexed internally by the pageKey of the first record.
   */
  readonly initial: ReadonlyArray<readonly PageSlotRecord[]>;
  readonly children: ReactNode;
}

export function SlotsProvider({ initial, children }: SlotsProviderProps) {
  const value = useMemo<SlotsState>(() => {
    const map = new Map<string, readonly PageSlotRecord[]>();
    for (const arr of initial) {
      const first = arr[0];
      if (first) map.set(first.pageKey, arr);
    }
    return { slotsByPage: map };
  }, [initial]);
  return <SlotsContext.Provider value={value}>{children}</SlotsContext.Provider>;
}

/**
 * Read the slot list for a page. Returns an empty array if no data was
 * preloaded for that pageKey (e.g. layout-level preload didn't include
 * this page, or the API was unavailable and an empty array was returned).
 */
export function usePageSlots(pageKey: string): readonly PageSlotRecord[] {
  const ctx = useContext(SlotsContext);
  return ctx?.slotsByPage.get(pageKey) ?? EMPTY;
}

const EMPTY: readonly PageSlotRecord[] = Object.freeze([]);