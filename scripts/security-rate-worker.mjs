// Test-only worker: executes the real limiter SQL against an isolated local PostgreSQL.
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { moduleLoader } from './processing-mail-loader.mjs';

const connectionString = process.env.SECURITY_TEST_DATABASE_URL;
if (connectionString !== 'postgresql://contenjoo@127.0.0.1:55439/postgres') {
  throw new Error('Local test database required');
}
const pool = new pg.Pool({ connectionString });
try {
  process.env.VERCEL = '1';
  const { checkRateLimit } = moduleLoader({ '@/db': { db: drizzle(pool) } })('@/lib/security');
  const result = await checkRateLimit({
    request: new Request('http://localhost/', {
      headers: { 'user-agent': process.argv[3], 'x-vercel-forwarded-for': '192.0.2.1' },
    }),
    key: process.argv[2], limit: 3, windowMs: 60000,
  });
  console.log(JSON.stringify(result));
} finally {
  await pool.end();
}
