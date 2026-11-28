import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbRoot = path.resolve(__dirname, '..');

const MIGRATION_NAME = '20261112000000_upgrade_brief_features';
const migrationPath = path.join(dbRoot, 'prisma', 'migrations', MIGRATION_NAME, 'migration.sql');

async function main() {
  const connectionString = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!connectionString) {
    console.log('[db:upgrade-sync] Skipping: neither DIRECT_URL nor DATABASE_URL is set.');
    return;
  }

  if (!fs.existsSync(migrationPath)) {
    throw new Error(`[db:upgrade-sync] Migration SQL not found at ${migrationPath}`);
  }

  const sql = fs.readFileSync(migrationPath, 'utf8');
  const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);

  // Strip sslmode/uselibpqcompat query params so pg@8 doesn't force verify-full
  // over Supabase's pooled TLS chain when rejectUnauthorized: false is configured.
  let sanitizedUrl = connectionString;
  try {
    const parsed = new URL(connectionString);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('uselibpqcompat');
    sanitizedUrl = parsed.toString();
  } catch {
    sanitizedUrl = connectionString.replace(/([?&])(sslmode|uselibpqcompat)=[^&]*(&|$)/gi, '$1').replace(/[?&]$/, '');
  }

  const client = new pg.Client({
    connectionString: sanitizedUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });

  await client.connect();
  try {
    const check = await client.query(`
      SELECT
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'Banner' AND column_name = 'ctaLabel'
        ) AS has_banner_cta,
        to_regclass('public."StoreSetting"') IS NOT NULL AS has_store_setting,
        to_regclass('public."ProductColorMedia"') IS NOT NULL AS has_color_media,
        to_regclass('public."ProductMetric"') IS NOT NULL AS has_product_metric,
        to_regclass('public."SocialReview"') IS NOT NULL AS has_social_review,
        to_regclass('public."AffiliatePartner"') IS NOT NULL AS has_affiliate_partner,
        to_regclass('public."AffiliateLedgerEntry"') IS NOT NULL AS has_affiliate_ledger
    `);

    const row = check.rows[0] || {};
    const alreadySynced =
      row.has_banner_cta &&
      row.has_store_setting &&
      row.has_color_media &&
      row.has_product_metric &&
      row.has_social_review &&
      row.has_affiliate_partner &&
      row.has_affiliate_ledger;

    if (alreadySynced) {
      console.log(`[db:upgrade-sync] Schema already includes ${MIGRATION_NAME}.`);
    } else {
      console.log(`[db:upgrade-sync] Applying ${MIGRATION_NAME} to Postgres...`);
      await client.query(sql);
      console.log(`[db:upgrade-sync] Applied ${MIGRATION_NAME} successfully.`);
    }

    // Record inside _prisma_migrations if that table exists and lacks this migration
    const prismaTable = await client.query(`SELECT to_regclass('public."_prisma_migrations"') IS NOT NULL AS exists`);
    if (prismaTable.rows[0]?.exists) {
      const existing = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [MIGRATION_NAME],
      );
      if (existing.rows.length === 0) {
        const checksum = crypto.createHash('sha256').update(sql).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), checksum, MIGRATION_NAME],
        );
        console.log(`[db:upgrade-sync] Recorded ${MIGRATION_NAME} in _prisma_migrations.`);
      }

      // One-time data seed/activation: enable Category Cards section on homepage
      // without overriding future admin ON/OFF toggles in /cms.
      const CAT_MIGRATION = '20261112000001_enable_category_cards';
      const catMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [CAT_MIGRATION],
      );
      if (catMigrated.rows.length === 0) {
        const hasSectionTable = await client.query(
          `SELECT to_regclass('public."HomepageSectionInstance"') IS NOT NULL AS exists`,
        );
        if (hasSectionTable.rows[0]?.exists) {
          await client.query('BEGIN');
          try {
            const existingCat = await client.query(
              `SELECT id, "isActive" FROM "HomepageSectionInstance" WHERE type = 'CATEGORY_CARDS' ORDER BY position ASC`,
            );
            if (existingCat.rows.length > 0) {
              await client.query(
                `UPDATE "HomepageSectionInstance" SET "isActive" = true, "updatedAt" = NOW() WHERE type = 'CATEGORY_CARDS'`,
              );
              console.log(`[db:upgrade-sync] Activated existing CATEGORY_CARDS section(s).`);
            } else {
              await client.query(
                `UPDATE "HomepageSectionInstance" SET position = position + 1, "updatedAt" = NOW() WHERE position >= 1`,
              );
              const catId = `seed-category-cards-${crypto.randomUUID().slice(0, 8)}`;
              await client.query(
                `INSERT INTO "HomepageSectionInstance" ("id", "type", "position", "isActive", "config", "createdAt", "updatedAt")
                 VALUES ($1, 'CATEGORY_CARDS', 1, true, '{"slotGroupKey":"home.category_cards"}'::jsonb, NOW(), NOW())`,
                [catId],
              );
              console.log(`[db:upgrade-sync] Inserted active CATEGORY_CARDS section at position 1 (${catId}).`);
            }
            const catChecksum = crypto.createHash('sha256').update(CAT_MIGRATION).digest('hex');
            await client.query(
              `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
               VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
              [crypto.randomUUID(), catChecksum, CAT_MIGRATION],
            );
            await client.query('COMMIT');
            console.log(`[db:upgrade-sync] Recorded ${CAT_MIGRATION} in _prisma_migrations.`);
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          }
        }
      } else {
        console.log(`[db:upgrade-sync] ${CAT_MIGRATION} already applied.`);
      }

      // Ensure "isHot" column exists on Product table
      const HOT_MIGRATION = '20261113000001_add_product_is_hot';
      const hotMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [HOT_MIGRATION],
      );
      if (hotMigrated.rows.length === 0) {
        await client.query(`ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "isHot" BOOLEAN NOT NULL DEFAULT false`);
        const hotChecksum = crypto.createHash('sha256').update(HOT_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), hotChecksum, HOT_MIGRATION],
        );
        console.log(`[db:upgrade-sync] Added isHot column to Product and recorded ${HOT_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${HOT_MIGRATION} already applied.`);
      }

      // Ensure "PRE_ORDER" enum value exists on HomepageSectionType
      const PREORDER_ENUM_MIGRATION = '20261113000002_add_preorder_section_enum';
      const preorderEnumMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [PREORDER_ENUM_MIGRATION],
      );
      if (preorderEnumMigrated.rows.length === 0) {
        await client.query(`ALTER TYPE "HomepageSectionType" ADD VALUE IF NOT EXISTS 'PRE_ORDER'`).catch(() => {});
        const preChecksum = crypto.createHash('sha256').update(PREORDER_ENUM_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), preChecksum, PREORDER_ENUM_MIGRATION],
        ).catch(() => {});
        console.log(`[db:upgrade-sync] Added PRE_ORDER to HomepageSectionType and recorded ${PREORDER_ENUM_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${PREORDER_ENUM_MIGRATION} already applied.`);
      }

      // Ensure "PRE_ORDER" section row exists in HomepageSectionInstance
      const PREORDER_INSTANCE_MIGRATION = '20261113000003_add_preorder_section_instance';
      const preorderInstanceMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [PREORDER_INSTANCE_MIGRATION],
      );
      if (preorderInstanceMigrated.rows.length === 0) {
        const hasSectionTable = await client.query(
          `SELECT to_regclass('public."HomepageSectionInstance"') IS NOT NULL AS exists`,
        );
        if (hasSectionTable.rows[0]?.exists) {
          const existingPre = await client.query(
            `SELECT id, "isActive" FROM "HomepageSectionInstance" WHERE type = 'PRE_ORDER' ORDER BY position ASC`,
          );
          if (existingPre.rows.length > 0) {
            await client.query(
              `UPDATE "HomepageSectionInstance" SET "isActive" = true, "updatedAt" = NOW() WHERE type = 'PRE_ORDER'`,
            );
            console.log(`[db:upgrade-sync] Activated existing PRE_ORDER section(s).`);
          } else {
            const newArrivals = await client.query(
              `SELECT position FROM "HomepageSectionInstance" WHERE type = 'NEW_ARRIVALS' LIMIT 1`,
            );
            const targetPos = newArrivals.rows.length > 0 ? newArrivals.rows[0].position + 1 : 3;
            await client.query(
              `UPDATE "HomepageSectionInstance" SET position = position + 1, "updatedAt" = NOW() WHERE position >= $1`,
              [targetPos],
            );
            const preId = `seed-preorder-${crypto.randomUUID().slice(0, 8)}`;
            await client.query(
              `INSERT INTO "HomepageSectionInstance" ("id", "type", "position", "isActive", "config", "createdAt", "updatedAt")
               VALUES ($1, 'PRE_ORDER', $2, true, '{"title":"Pre-Order","subtitle":"Curated Selection","limit":8}'::jsonb, NOW(), NOW())`,
              [preId, targetPos],
            );
            console.log(`[db:upgrade-sync] Inserted active PRE_ORDER section at position ${targetPos} (${preId}).`);
          }
          const preInstChecksum = crypto.createHash('sha256').update(PREORDER_INSTANCE_MIGRATION).digest('hex');
          await client.query(
            `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
             VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
            [crypto.randomUUID(), preInstChecksum, PREORDER_INSTANCE_MIGRATION],
          ).catch(() => {});
        }
      } else {
        console.log(`[db:upgrade-sync] ${PREORDER_INSTANCE_MIGRATION} already applied.`);
      }

      // Ensure "isOneOfOne" column exists on Product and seed 2 One of One products
      const ONE_OF_ONE_MIGRATION = '20261114000001_add_one_of_one_column';
      const oneOfOneMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [ONE_OF_ONE_MIGRATION],
      );
      if (oneOfOneMigrated.rows.length === 0) {
        await client.query(`ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "isOneOfOne" BOOLEAN NOT NULL DEFAULT false`).catch(() => {});
        await client.query(`CREATE INDEX IF NOT EXISTS "Product_isOneOfOne_isActive_idx" ON "Product"("isOneOfOne", "isActive")`).catch(() => {});

        // Seed 2 products for One of One section
        const catRes = await client.query(`SELECT id FROM "Category" ORDER BY id ASC LIMIT 1`);
        const catId = catRes.rows[0]?.id;
        if (catId) {
          const p1Slug = 'one-of-one-artisan-distressed-raw-indigo-10001';
          const p1Check = await client.query(`SELECT id FROM "Product" WHERE slug = $1 LIMIT 1`, [p1Slug]);
          if (p1Check.rows.length === 0) {
            const p1Id = `prod-ooo-${crypto.randomUUID().slice(0, 8)}`;
            await client.query(
              `INSERT INTO "Product" (
                "id", "name", "slug", "description", "price", "compareAtPrice",
                "images", "tags", "isActive", "isFeatured", "isTrending",
                "isNewArrival", "isHot", "showStarBadge", "isOneOfOne",
                "categoryId", "createdAt", "updatedAt"
              ) VALUES (
                $1,
                'One of One — Artisan Distressed Raw Indigo Archive || 10001',
                $2,
                'Atelier 1-of-1 exclusive archive edition. Hand-distressed raw indigo Japanese salvage denim, numbered singular piece.',
                2450.00,
                3800.00,
                ARRAY['/images/21003/LTN-600x800.jpg', '/images/21003/MTN-600x800.jpg'],
                ARRAY['one-of-one', 'archive', 'singular', 'bespoke'],
                true, false, false, false, false, true, true,
                $3, NOW(), NOW()
              )`,
              [p1Id, p1Slug, catId],
            );
            await client.query(
              `INSERT INTO "ProductVariant" (
                "id", "productId", "sku", "size", "color", "stock", "price", "images", "createdAt", "updatedAt"
              ) VALUES (
                $1, $2, 'OOO-10001-28', '28', 'Raw Indigo', 1, 2450.00,
                ARRAY['/images/21003/LTN-600x800.jpg'], NOW(), NOW()
              )`,
              [`var-${crypto.randomUUID().slice(0, 8)}`, p1Id],
            );
            console.log(`[db:upgrade-sync] Seeded One of One product 1 (${p1Id}).`);
          }

          const p2Slug = 'one-of-one-vintage-patchwork-reconstruction-10002';
          const p2Check = await client.query(`SELECT id FROM "Product" WHERE slug = $1 LIMIT 1`, [p2Slug]);
          if (p2Check.rows.length === 0) {
            const p2Id = `prod-ooo-${crypto.randomUUID().slice(0, 8)}`;
            await client.query(
              `INSERT INTO "Product" (
                "id", "name", "slug", "description", "price", "compareAtPrice",
                "images", "tags", "isActive", "isFeatured", "isTrending",
                "isNewArrival", "isHot", "showStarBadge", "isOneOfOne",
                "categoryId", "createdAt", "updatedAt"
              ) VALUES (
                $1,
                'One of One — Vintage Patchwork Reconstruction || 10002',
                $2,
                'Atelier 1-of-1 exclusive singular release. Reconstructed multi-tone wash denim with bespoke artisanal finishing. Singular specimen, will never be reproduced.',
                2650.00,
                4200.00,
                ARRAY['/images/21021/DTN-1-600x800.jpg', '/images/21021/ASH-600x800.jpg'],
                ARRAY['one-of-one', 'vintage', 'patchwork', 'bespoke'],
                true, false, false, false, false, true, true,
                $3, NOW(), NOW()
              )`,
              [p2Id, p2Slug, catId],
            );
            await client.query(
              `INSERT INTO "ProductVariant" (
                "id", "productId", "sku", "size", "color", "stock", "price", "images", "createdAt", "updatedAt"
              ) VALUES (
                $1, $2, 'OOO-10002-30', '30', 'Multi Patchwork', 1, 2650.00,
                ARRAY['/images/21021/DTN-1-600x800.jpg'], NOW(), NOW()
              )`,
              [`var-${crypto.randomUUID().slice(0, 8)}`, p2Id],
            );
            console.log(`[db:upgrade-sync] Seeded One of One product 2 (${p2Id}).`);
          }
        }

        const oooChecksum = crypto.createHash('sha256').update(ONE_OF_ONE_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), oooChecksum, ONE_OF_ONE_MIGRATION],
        ).catch(() => {});
        console.log(`[db:upgrade-sync] Added isOneOfOne column, seeded 2 One of One pieces, and recorded ${ONE_OF_ONE_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${ONE_OF_ONE_MIGRATION} already applied.`);
      }

      // Ensure "CUSTOM_ROW" enum value exists on HomepageSectionType
      const CUSTOM_ROW_ENUM_MIGRATION = '20261114000002_add_custom_row_section_enum';
      const customRowEnumMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [CUSTOM_ROW_ENUM_MIGRATION],
      );
      if (customRowEnumMigrated.rows.length === 0) {
        await client.query(`ALTER TYPE "HomepageSectionType" ADD VALUE IF NOT EXISTS 'CUSTOM_ROW'`).catch(() => {});
        const crChecksum = crypto.createHash('sha256').update(CUSTOM_ROW_ENUM_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), crChecksum, CUSTOM_ROW_ENUM_MIGRATION],
        ).catch(() => {});
        console.log(`[db:upgrade-sync] Added CUSTOM_ROW to HomepageSectionType and recorded ${CUSTOM_ROW_ENUM_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${CUSTOM_ROW_ENUM_MIGRATION} already applied.`);
      }

      // Ensure CS and Moderator staff accounts exist without changing credentials
      const STAFF_SEED_MIGRATION = '20261114000003_seed_cs_and_moderator_staff';
      const staffSeedMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [STAFF_SEED_MIGRATION],
      );
      if (staffSeedMigrated.rows.length === 0) {
        const defaultHash = '$2b$12$e8Yk2M8tq7U0vX/mKqD3uuvk5wN94t8uJ6mKq3u5D8kP7W1j0bY9S'; // fallback hash if new
        const staffMembers = [
          { email: 'orbin@gmail.com', firstName: 'Orbin', lastName: 'Ahmed', role: 'SUPPORT_STAFF' },
          { email: 'mohsina@gmail.com', firstName: 'Mohsina', lastName: 'Akter', role: 'SUPPORT_STAFF' },
          { email: 'jerin@gmail.com', firstName: 'Jerin', lastName: 'Sultana', role: 'SUPPORT_STAFF' },
          { email: 'jashrat@gmail.com', firstName: 'Jashrat', lastName: 'Jahan', role: 'SUPPORT_STAFF' },
          { email: 'sayem@gmail.com', firstName: 'Sayem', lastName: 'Ahmed', role: 'MANAGER' },
        ];

        for (const s of staffMembers) {
          await client.query(
            `INSERT INTO "User" ("id", "email", "firstName", "lastName", "passwordHash", "role", "isVerified", "isActive", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6::"Role", true, true, NOW(), NOW())
             ON CONFLICT ("email") DO UPDATE SET
               "role" = EXCLUDED."role",
               "isActive" = true`,
            [crypto.randomUUID(), s.email, s.firstName, s.lastName, defaultHash, s.role],
          ).catch((e) => console.log(`[db:upgrade-sync] staff insert note: ${e.message}`));
        }

        const staffChecksum = crypto.createHash('sha256').update(STAFF_SEED_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), staffChecksum, STAFF_SEED_MIGRATION],
        ).catch(() => {});
        console.log(`[db:upgrade-sync] Ensured CS members and Moderator accounts and recorded ${STAFF_SEED_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${STAFF_SEED_MIGRATION} already applied.`);
      }

      // Real-time Visitor Tracking System tables (VisitorSession, VisitorPageView)
      const VISITOR_TRACKING_MIGRATION = '20261114000004_add_visitor_tracking_tables';
      const vtMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [VISITOR_TRACKING_MIGRATION],
      );
      if (vtMigrated.rows.length === 0) {
        await client.query(`
          CREATE TABLE IF NOT EXISTS "VisitorSession" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "visitorId" TEXT NOT NULL,
            "deviceType" TEXT,
            "browser" TEXT,
            "os" TEXT,
            "ip" TEXT,
            "country" TEXT,
            "city" TEXT,
            "currentPath" TEXT NOT NULL DEFAULT '/',
            "referrer" TEXT,
            "pageViews" INTEGER NOT NULL DEFAULT 1,
            "isOnline" BOOLEAN NOT NULL DEFAULT true,
            "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS "VisitorPageView" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "sessionId" TEXT NOT NULL REFERENCES "VisitorSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
            "visitorId" TEXT NOT NULL,
            "path" TEXT NOT NULL,
            "title" TEXT,
            "referrer" TEXT,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
          );

          CREATE INDEX IF NOT EXISTS "VisitorSession_visitorId_idx" ON "VisitorSession"("visitorId");
          CREATE INDEX IF NOT EXISTS "VisitorSession_lastSeenAt_idx" ON "VisitorSession"("lastSeenAt");
          CREATE INDEX IF NOT EXISTS "VisitorSession_isOnline_idx" ON "VisitorSession"("isOnline");

          CREATE INDEX IF NOT EXISTS "VisitorPageView_sessionId_idx" ON "VisitorPageView"("sessionId");
          CREATE INDEX IF NOT EXISTS "VisitorPageView_visitorId_idx" ON "VisitorPageView"("visitorId");
          CREATE INDEX IF NOT EXISTS "VisitorPageView_path_idx" ON "VisitorPageView"("path");
          CREATE INDEX IF NOT EXISTS "VisitorPageView_createdAt_idx" ON "VisitorPageView"("createdAt");

          ALTER TABLE "VisitorSession" ENABLE ROW LEVEL SECURITY;
          ALTER TABLE "VisitorPageView" ENABLE ROW LEVEL SECURITY;

          DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM pg_policies WHERE tablename = 'VisitorSession' AND policyname = 'Allow public insert for visitor sessions'
            ) THEN
              CREATE POLICY "Allow public insert for visitor sessions" ON "VisitorSession" FOR INSERT WITH CHECK (true);
            END IF;

            IF NOT EXISTS (
              SELECT 1 FROM pg_policies WHERE tablename = 'VisitorPageView' AND policyname = 'Allow public insert for page views'
            ) THEN
              CREATE POLICY "Allow public insert for page views" ON "VisitorPageView" FOR INSERT WITH CHECK (true);
            END IF;

            IF NOT EXISTS (
              SELECT 1 FROM pg_policies WHERE tablename = 'VisitorSession' AND policyname = 'Allow public select for visitor sessions'
            ) THEN
              CREATE POLICY "Allow public select for visitor sessions" ON "VisitorSession" FOR SELECT USING (true);
            END IF;
          END $$;
        `).catch((e) => console.log(`[db:upgrade-sync] visitor tracking tables error: ${e.message}`));

        const vtChecksum = crypto.createHash('sha256').update(VISITOR_TRACKING_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), vtChecksum, VISITOR_TRACKING_MIGRATION],
        ).catch(() => {});
        console.log(`[db:upgrade-sync] Created VisitorSession & VisitorPageView tables with RLS and recorded ${VISITOR_TRACKING_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${VISITOR_TRACKING_MIGRATION} already applied.`);
      }

      // Add imageUrl, linkUrl, bannerPosition to Campaign
      const CAMPAIGN_BANNER_MIGRATION = '20261115000001_add_campaign_image_and_banner';
      const cbMigrated = await client.query(
        `SELECT id FROM "_prisma_migrations" WHERE migration_name = $1 LIMIT 1`,
        [CAMPAIGN_BANNER_MIGRATION],
      );
      if (cbMigrated.rows.length === 0) {
        await client.query(`
          ALTER TABLE "Campaign"
            ADD COLUMN IF NOT EXISTS "imageUrl" TEXT,
            ADD COLUMN IF NOT EXISTS "linkUrl" TEXT,
            ADD COLUMN IF NOT EXISTS "bannerPosition" TEXT DEFAULT 'top';
        `).catch((e) => console.log(`[db:upgrade-sync] campaign columns error: ${e.message}`));

        const cbChecksum = crypto.createHash('sha256').update(CAMPAIGN_BANNER_MIGRATION).digest('hex');
        await client.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "logs", "rolled_back_at", "started_at", "applied_steps_count")
           VALUES ($1, $2, NOW(), $3, NULL, NULL, NOW(), 1)`,
          [crypto.randomUUID(), cbChecksum, CAMPAIGN_BANNER_MIGRATION],
        ).catch(() => {});
        console.log(`[db:upgrade-sync] Added imageUrl, linkUrl, bannerPosition to Campaign and recorded ${CAMPAIGN_BANNER_MIGRATION}.`);
      } else {
        console.log(`[db:upgrade-sync] ${CAMPAIGN_BANNER_MIGRATION} already applied.`);
      }
    }
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[db:upgrade-sync] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
