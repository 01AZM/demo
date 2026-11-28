import { Pool } from 'pg';

const connectionString =
  process.env.DIRECT_URL ||
  process.env.DATABASE_URL ||
  'postgresql://postgres.osrmngoqdsmgbqrluare:*Denimisia*@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres';

let pool: Pool | null = null;

export function getAdminPool(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    });
  }
  return pool;
}
