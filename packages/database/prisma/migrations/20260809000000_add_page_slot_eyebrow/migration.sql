-- Add eyebrow text to PageSlot and PageSlotHistory.
-- Nullable → existing rows are unaffected. Safe forward/backward.
ALTER TABLE "PageSlot"        ADD COLUMN "eyebrow" TEXT;
ALTER TABLE "PageSlotHistory" ADD COLUMN "eyebrow" TEXT;
