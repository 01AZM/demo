import { NAV_ITEMS, type NavMenuItem } from './constants';

/**
 * The hardcoded navigation fallback.
 *
 * Group B reads from `apps/web/lib/constants.ts` (NAV_ITEMS)
 * exactly as today. This module exists so the call sites in
 * the storefront do not import `constants.ts` directly for the
 * fallback path — they import from here. Future migrations
 * (e.g. moving the fallback into a CMS or a config table) only
 * need to update this one file.
 *
 * The constant is returned as `readonly NavMenuItem[]` to match
 * the shape MegaMenu and MobileMenu already accept.
 */
export function getNavFallback(): readonly NavMenuItem[] {
  return NAV_ITEMS;
}
