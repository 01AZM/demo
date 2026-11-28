-- ============================================================================
-- NavMenuItem — Phase A artifact.
--
-- Companion to packages/database/prisma/schema.prisma model NavMenuItem
-- (appended in commit 6cea64f). Render does NOT auto-apply migrations —
-- this file must be applied by the operator before the new API image
-- serves traffic. See the Phase A plan in
-- rippling-jumping-lemur-phase-b.md for the full rationale.
--
-- Fail-closed: a single transaction encloses every CREATE. A pre-flight
-- DO block detects pre-existing objects (across all relevant namespaces)
-- and raises ONCE listing every detection. No CREATE runs if any
-- conflict exists.
--
-- Inspected names:
--   table     public.NavMenuItem
--   pk        NavMenuItem_pkey        (constraint contype = 'p')
--   fk        NavMenuItem_parentId_fkey (constraint contype = 'f')
--   index     NavMenuItem_parentId_position_idx
--   index     NavMenuItem_deletedAt_idx
--   index     NavMenuItem_top_level_label_active_uniq
--   index     NavMenuItem_parent_label_active_uniq
--
-- Quoted identifiers match the rest of the schema: "PascalCase".
-- ============================================================================

BEGIN;

-- ----- pre-flight: collect ALL conflicts across categories ----------------

DO $$
DECLARE
  v_conflicts text := '';
  v_piece     text;
BEGIN
  -- (a) Table — any NavMenuItem in ANY schema.
  SELECT COALESCE(string_agg(format(E'\n  - table %I.%I present',
                                    n.nspname, c.relname), ', '), '')
    INTO v_piece
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relname = 'NavMenuItem' AND c.relkind = 'r';
  v_conflicts := v_conflicts || v_piece;

  -- (b) PK constraint by name (any table, any schema, contype = 'p').
  SELECT COALESCE(string_agg(format(E'\n  - constraint %I on %I.%I present',
                                    c.conname, n.nspname, t.relname), ', '), '')
    INTO v_piece
  FROM pg_constraint c
  JOIN pg_class t     ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE c.conname = 'NavMenuItem_pkey' AND c.contype = 'p';
  v_conflicts := v_conflicts || v_piece;

  -- (c) FK constraint by name (any table, any schema, contype = 'f').
  SELECT COALESCE(string_agg(format(E'\n  - foreign key %I on %I.%I present',
                                    c.conname, n.nspname, t.relname), ', '), '')
    INTO v_piece
  FROM pg_constraint c
  JOIN pg_class t     ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE c.conname = 'NavMenuItem_parentId_fkey' AND c.contype = 'f';
  v_conflicts := v_conflicts || v_piece;

  -- (d) Each of the four expected index names — any table, any schema.
  SELECT COALESCE(string_agg(format(E'\n  - index %I on %I.%I present',
                                    c.relname, n.nspname, t.relname), ', '), '')
    INTO v_piece
  FROM pg_class c
  JOIN pg_index i     ON i.indexrelid = c.oid
  JOIN pg_class t     ON t.oid = i.indrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE c.relname IN (
          'NavMenuItem_parentId_position_idx',
          'NavMenuItem_deletedAt_idx',
          'NavMenuItem_top_level_label_active_uniq',
          'NavMenuItem_parent_label_active_uniq'
        );
  v_conflicts := v_conflicts || v_piece;

  IF v_conflicts IS NOT NULL AND length(v_conflicts) > 0 THEN
    RAISE EXCEPTION
      'NavMenuItem pre-flight failed — pre-existing objects detected:%s'
      E'\n\nRefusing to create. Inspect the listed objects manually and'
      E'\neither remove/rename them or pick a different feature name.'
      E'\nNo CREATE statement has run. Transaction will roll back.',
      v_conflicts;
  END IF;
END
$$;

-- ----- create (only reached if pre-flight raised NO conflicts) -----------

CREATE TABLE "NavMenuItem" (
  "id"        TEXT NOT NULL,
  "parentId"  TEXT,
  "label"     TEXT NOT NULL,
  "href"      TEXT NOT NULL,
  "position"  INTEGER NOT NULL DEFAULT 0,
  "isActive"  BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),

  CONSTRAINT "NavMenuItem_pkey" PRIMARY KEY ("id"),

  CONSTRAINT "NavMenuItem_parentId_fkey"
    FOREIGN KEY ("parentId")
    REFERENCES "NavMenuItem"("id")
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

-- Lookup indexes (mirror @@index declarations in the Prisma model).
CREATE INDEX "NavMenuItem_parentId_position_idx"
  ON "NavMenuItem" ("parentId", "position");
CREATE INDEX "NavMenuItem_deletedAt_idx"
  ON "NavMenuItem" ("deletedAt");

-- Partial unique index #1 — TOP-LEVEL label uniqueness.
-- Enforces: at most one live top-level button per label.
-- Predicate narrows it to root rows only, so this never collides
-- with the sibling rule below.
CREATE UNIQUE INDEX "NavMenuItem_top_level_label_active_uniq"
  ON "NavMenuItem" ("label")
  WHERE "parentId" IS NULL AND "deletedAt" IS NULL;

-- Partial unique index #2 — SIBLING (parentId, label) uniqueness.
-- Enforces: at most one live sub-item per (parent, label).
-- Predicate narrows it to child rows only, so this never collides
-- with the top-level rule above. Soft-deleted rows are excluded so a
-- label can be reused after delete + re-create.
CREATE UNIQUE INDEX "NavMenuItem_parent_label_active_uniq"
  ON "NavMenuItem" ("parentId", "label")
  WHERE "parentId" IS NOT NULL AND "deletedAt" IS NULL;

COMMIT;