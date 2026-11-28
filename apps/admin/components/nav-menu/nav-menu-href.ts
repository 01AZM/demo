// apps/admin/components/nav-menu/nav-menu-href.ts
//
// Client-side mirror of apps/api/src/modules/nav-menu/href.validator.ts
// `assertValidHref`. Phase B plan §"Files proposed for modification" §B.1.4
// and §"Risks and assumptions" #4 explicitly permit duplicating the
// validator on the admin side when the admin app cannot import from
// apps/api. The duplication is flagged for a later DRY pass.
//
// Rules and human-readable messages must match the API validator exactly.
// Phase B plan §"Validation/security rules" #3 requires this validation to
// fire client-side so the modal can reject invalid hrefs before submitting
// to the API.
//
// Returns:
//   * `null`     when the href satisfies every rule.
//   * a string   describing the first violated rule, suitable for rendering
//                as an inline hint under the href field.

export function assertValidHrefClient(href: unknown): string | null {
  if (typeof href !== 'string') return 'href must be a string';
  if (href.length === 0) return 'href must not be empty';
  if (href !== href.trim()) {
    return 'href must not contain leading or trailing whitespace';
  }
  if (/[\s\n\r\t]/.test(href)) return 'href must not contain whitespace';
  if (href.includes('\\')) return 'href must not contain backslashes';
  if (href.includes('..')) {
    return 'href must not contain a path traversal sequence';
  }
  if (!href.startsWith('/')) return 'href must start with "/"';
  if (href.startsWith('//')) return 'href must not be protocol-relative';
  const lower = href.toLowerCase();
  if (
    lower.startsWith('/http:') ||
    lower.startsWith('/https:') ||
    lower.startsWith('/mailto:') ||
    lower.startsWith('/tel:') ||
    lower.startsWith('/javascript:') ||
    lower.startsWith('/data:')
  ) {
    return 'href must be an internal relative path';
  }
  return null;
}