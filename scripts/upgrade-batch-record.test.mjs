import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { moduleLoader } from "./processing-mail-loader.mjs";

const databaseUrl = process.env.UPGRADE_BATCH_TEST_DATABASE_URL;

test("HQ dashboard completion records only teachers it actually upgraded", () => {
  const api = readFileSync(new URL("../src/app/api/partner/route.ts", import.meta.url), "utf8");
  assert.match(api, /await recordBatchUpgrades\(upgradedIds, confirmedAt\);/);
});

test("a failed batch record never blocks HQ completion", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  let calls = 0;
  const load = moduleLoader({ "@/db": { db: { execute: async () => { calls++; throw new Error("db down"); } } } });
  const { recordBatchUpgrades } = load("@/lib/upgrade-batch-record");
  await recordBatchUpgrades([], new Date());
  assert.equal(calls, 0);
  await recordBatchUpgrades([1], new Date());
  assert.equal(calls, 1);
  assert.equal(logged.mock.callCount(), 1);
});

// Uses a uniquely named schema in a disposable local server, so it needs no cleanup.
test("batch records against isolated PostgreSQL", { skip: !databaseUrl }, async (t) => {
  const url = new URL(databaseUrl);
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  assert.equal(url.port, "55450");
  const schema = `upgrade_batch_test_${process.pid}_${Date.now()}`;
  // A non-UTC session proves that the stored time does not depend on the session time zone.
  const pool = new pg.Pool({ connectionString: databaseUrl, options: `-c search_path=${schema} -c timezone=Asia/Seoul` });
  t.after(() => pool.end());
  await pool.query(`CREATE SCHEMA ${schema}`);
  await pool.query(`CREATE TABLE upgrade_batches (
    id serial PRIMARY KEY, teacher_ids text NOT NULL, confirmed_ids text,
    status text NOT NULL DEFAULT 'pending', confirmed_at timestamp)`);
  await pool.query(`INSERT INTO upgrade_batches (teacher_ids) VALUES
    ('[1,2,3]'), ('[7]'), ('[7,8]'), ('[11,12]'), ('[21,22]')`);
  const { recordBatchUpgrades } = moduleLoader({ "@/db": { db: drizzle(pool) } })("@/lib/upgrade-batch-record");
  const row = async (id) => (await pool.query(
    "SELECT status, confirmed_ids::jsonb AS ids, confirmed_at::text AS at FROM upgrade_batches WHERE id=$1", [id])).rows[0];

  // Partial completion, then the rest: ids accumulate and the first time is kept.
  await recordBatchUpgrades([2, 1], new Date("2026-12-01T03:00:00Z"));
  assert.deepEqual(await row(1), { status: "confirmed", ids: [1, 2], at: "2026-12-01 03:00:00" });
  await recordBatchUpgrades([3, 2], new Date("2026-12-02T03:00:00Z"));
  assert.deepEqual(await row(1), { status: "confirmed", ids: [1, 2, 3], at: "2026-12-01 03:00:00" });

  // A teacher posted twice counts only in the latest batch; id 1 must not match 11 or 21.
  await recordBatchUpgrades([7], new Date("2026-12-03T03:00:00Z"));
  assert.equal((await row(2)).status, "pending");
  assert.deepEqual((await row(3)).ids, [7]);
  assert.equal((await row(4)).status, "pending");

  // One request may span batches; ids without a batch are ignored.
  await recordBatchUpgrades([8, 11, 999], new Date("2026-12-04T03:00:00Z"));
  assert.deepEqual((await row(3)).ids, [7, 8]);
  assert.deepEqual((await row(4)).ids, [11]);

  // Concurrent completions of the same batch keep both teachers.
  await Promise.all([21, 22].map((id) => recordBatchUpgrades([id], new Date("2026-12-05T03:00:00Z"))));
  assert.deepEqual((await row(5)).ids, [21, 22]);
});
