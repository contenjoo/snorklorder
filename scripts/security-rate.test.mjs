import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

const run = promisify(execFile);
const worker = fileURLToPath(new URL('./security-rate-worker.mjs', import.meta.url));
const connectionString = process.env.SECURITY_TEST_DATABASE_URL;

test('independent Node processes share the same IP limit despite different UA', {
  skip: !connectionString,
}, async (t) => {
  if (connectionString !== 'postgresql://contenjoo@127.0.0.1:55439/postgres') {
    throw new Error('Local test database required');
  }
  // The workers need a shared table, independent of other suites and prior runs.
  const migration = readFileSync(new URL('../drizzle/0019_security_boundaries.sql', import.meta.url), 'utf8');
  const [tableSql] = migration.match(/CREATE TABLE IF NOT EXISTS security_rate_limits\s*\([^;]+;/i) ?? [];
  assert.ok(tableSql, 'Missing rate limit table in migration 0019');
  const schema = `rate_test_${process.pid}_${Date.now()}`;
  const options = `-c search_path=${schema}`;
  const db = new pg.Client({ connectionString, options });
  await db.connect();
  t.after(() => db.end());
  await db.query(`CREATE SCHEMA ${schema}`);
  try {
    await db.query(tableSql);
    const env = { ...process.env, PGOPTIONS: options };
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      run(process.execPath, [worker, 'process-test', 'ua-' + i], { env })
    ));
    const replies = results.map(r => JSON.parse(r.stdout));
    assert.ok(replies.every(r => r.retryAfter > 0), 'Rate limiter was unavailable');
    assert.equal(replies.filter(r => r.ok).length, 3);
    assert.deepEqual((await db.query('SELECT count FROM security_rate_limits')).rows, [{ count: 6 }]);
  } finally {
    await db.query(`DROP SCHEMA ${schema} CASCADE`);
  }
});
