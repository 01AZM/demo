/**
 * Slot theme DTO + shared hex-color validator.
 *
 * The theme is a small JSON bag of styling overrides per slot. The first
 * field is `textColor`; future fields (backgroundColor, overlayColor, etc.)
 * are added here without touching the database.
 *
 * Accepts: #RGB, #RGBA, #RRGGBB, #RRGGBBAA.
 * Output is always uppercase so callers can rely on string equality for
 * cache keys / live-preview dedup.
 */

import type { Prisma } from '@prisma/client';
import {
  IsOptional,
  IsString,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';

@ValidatorConstraint({ name: 'HexColor', async: false })
class HexColorValidator implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value);
  }
  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be a valid hex color (e.g. #FFF, #FFFFFF, #RRGGBBAA)`;
  }
}

export class SlotThemeDto {
  @IsOptional()
  @IsString()
  @Validate(HexColorValidator)
  textColor?: string;
}

/**
 * Best-effort sanitizer for theme values coming back from the database.
 *
 * - Tolerates null, string (legacy serialization), and malformed objects.
 * - Drops properties the schema doesn't recognize so callers never see a
 *   typo'd or unexpected key (and so they can't be round-tripped back into
 *   the DB without an explicit definition).
 * - Returns a fresh object so mutation by callers never leaks back to the
 *   shared Prisma row.
 */
export interface SlotTheme {
  textColor?: string;
  // Future: backgroundColor?: string; overlayColor?: string; etc.
}

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_RE.test(value);
}

export function normalizeHex(value: string): string {
  return value.toUpperCase();
}

export function parseSlotTheme(raw: unknown): SlotTheme {
  if (raw == null) return {};
  let obj: unknown = raw;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); }
    catch { return {}; }
  }
  if (typeof obj !== 'object' || obj === null) return {};
  const src = obj as Record<string, unknown>;
  const out: SlotTheme = {};
  if (isValidHexColor(src['textColor'])) {
    out.textColor = normalizeHex(src['textColor'] as string);
  }
  return out;
}

/**
 * Stringify the theme for Prisma's JSON column. Always returns null when
 * the theme is empty so the DB row doesn't carry a meaningless `{}`.
 */
export function serializeSlotTheme(theme: SlotTheme | null | undefined): Prisma.JsonValue | null {
  if (!theme) return null;
  if (typeof theme.textColor !== 'string') return null;
  return { textColor: normalizeHex(theme.textColor) };
}
