-- Add theme JSON to PageSlot and PageSlotHistory.
--
-- theme is a JSONB column that holds per-slot styling overrides (textColor
-- today; future properties like backgroundColor / overlayColor / accentColor
-- can be added without further migrations). Nullable so existing rows are
-- unaffected. Safe forward/backward.
--
-- After this migration is applied, the storefront skips theme.textColor when
-- it is missing and falls back to the section's hardcoded default color.

ALTER TABLE "PageSlot"        ADD COLUMN "theme" JSONB;
ALTER TABLE "PageSlotHistory" ADD COLUMN "theme" JSONB;
