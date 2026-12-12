import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { moduleLoader } from "./processing-mail-loader.mjs";

const databaseUrl = process.env.HQ_NUDGE_TEST_DATABASE_URL;
const start = Date.parse("2026-11-18T18:00:00Z"); // Nov 19 in Seoul, Nov 18 in UTC.
const minute = 60_000;
const at = (minutes) => new Date(start + minutes * minute);
const sqlFile = (name) => readFileSync(new URL(`../drizzle/${name}`, import.meta.url), "utf8");

test("HQ dashboard nudge uses a durable daily SMTP claim", { skip: !databaseUrl }, async (t) => {
  const url = new URL(databaseUrl);
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  assert.equal(url.port, "55450");
  const schemaPrefix = `hq_nudge_test_${process.pid}_${Date.now()}`;
  const admin = new pg.Pool({ connectionString: databaseUrl });
  t.after(() => admin.end());

  const testEnv = {
    GMAIL_USER: "sender@example.test", GMAIL_APP_PASSWORD: "mock-smtp",
    EMAIL_TRANSPORT_MODE: "smtp", NEXT_PUBLIC_BASE_URL: "https://example.test",
  };
  for (const [key, value] of Object.entries(testEnv)) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }

  // Each test gets its own schema in the disposable local server.
  const setUp = async (subtest, suffix, sendMail) => {
    const schema = `${schemaPrefix}_${suffix}`;
    await admin.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema} -c timezone=UTC`,
    });
    subtest.after(async () => {
      await pool.end();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    });
    await pool.query(`
      CREATE TABLE teachers (
        status text, notified_at timestamp, verification_status text DEFAULT 'approved',
        email text, created_at timestamp DEFAULT now()
      );
      CREATE TABLE account_requests (
        id serial PRIMARY KEY, status text, processing_email_sent_at timestamp,
        market_void_state text DEFAULT 'active', archived_at timestamp,
        partner_lifecycle_state text DEFAULT 'active', channel text DEFAULT 'company',
        external_source text, market_request_id text, market_order_id text, order_number text,
        idempotency_key text, draft_only boolean DEFAULT false, notes text, emails text,
        old_email text, type text, account_type text, confirmed_at timestamp,
        extension_date text, created_at timestamp DEFAULT now()
      );
    `);
    await pool.query(sqlFile("0008_add_email_logs.sql"));
    const migration = sqlFile("0030_hq_daily_nudge_claim.sql");
    await pool.query(migration);
    await pool.query(migration);

    subtest.mock.timers.enable({ apis: ["Date"], now: start });
    const insertTeacher = (when) => pool.query("INSERT INTO teachers (status, notified_at) VALUES ('sent', $1)", [when.toISOString()]);
    const readLogs = async () => (await pool.query(
      "SELECT status, subject, dispatch_key FROM email_logs WHERE kind = 'hq_daily_nudge' ORDER BY id",
    )).rows;
    await insertTeacher(at(-1));
    const load = moduleLoader({
      "@/db": { db: drizzle(pool) },
      nodemailer: { createTransport: () => ({ sendMail }) },
    });
    const { runHqDailyNudge: run } = load("@/lib/hq-daily-nudge");
    const { sendTeacherUpgradedEmail } = load("@/lib/email");
    return { run, pool, insertTeacher, readLogs, sendTeacherUpgradedEmail };
  };

  await t.test("overlapping callers and a replay submit once for each Seoul date", async (subtest) => {
    const smtpEntered = Promise.withResolvers();
    const releaseSmtp = Promise.withResolvers();
    const subjects = [];
    const { run, insertTeacher, readLogs } = await setUp(subtest, "overlap", async (mail) => {
      subjects.push(mail.subject);
      if (subjects.length === 1) {
        smtpEntered.resolve();
        await releaseSmtp.promise;
      }
      return { accepted: [mail.to], rejected: [] };
    });

    const first = run();
    try {
      await Promise.race([smtpEntered.promise, first]);
      assert.equal(subjects.length, 1);
      const [claim] = await readLogs();
      assert.equal(claim.status, "sending");
      assert.match(claim.dispatch_key, /2026-11-19$/);

      // The second teacher arrives while the first notification is being sent.
      subtest.mock.timers.tick(minute);
      await insertTeacher(at(1));
      assert.equal((await run()).sent, false);
      assert.equal(subjects.length, 1);
    } finally {
      releaseSmtp.resolve();
      await first;
    }
    const result = await first;
    assert.equal(result.sent, true);
    assert.equal(result.newTeachers, 1);
    assert.match(subjects[0], /— 1 teacher upgrade$/);
    assert.equal((await run()).sent, false);
    assert.deepEqual((await readLogs()).map((row) => row.status), ["success"]);

    // One millisecond before and exactly at the next Seoul midnight.
    subtest.mock.timers.tick((21 * 60 - 1) * minute - 1);
    assert.equal((await run()).sent, false);
    subtest.mock.timers.tick(1);
    const next = await run();
    assert.equal(next.sent, true);
    assert.equal(next.newTeachers, 1);
    assert.equal(subjects.length, 2);
    const logs = await readLogs();
    assert.deepEqual(logs.map((row) => row.status), ["success", "success"]);
    assert.match(logs[1].dispatch_key, /2026-11-20$/);
  });

  await t.test("simultaneous invocations reserve the same key", async (subtest) => {
    let sends = 0;
    const { run, readLogs } = await setUp(subtest, "race", async () => { sends++; });
    const results = await Promise.all(Array.from({ length: 10 }, () => run()));
    assert.equal(results.filter(result => result.sent).length, 1);
    assert.equal(results.filter(result => result.reason === "already attempted today").length, 9);
    assert.equal(sends, 1);
    assert.equal((await readLogs()).length, 1);
  });

  await t.test("teacher notices keep transient retries and independent log entries", async (subtest) => {
    let sends = 0;
    const { pool, sendTeacherUpgradedEmail } = await setUp(subtest, "ordinary", async () => {
      if (++sends === 1) throw new Error("421 try again later");
    });
    for (const email of ["one@example.test", "two@example.test"]) {
      assert.equal((await sendTeacherUpgradedEmail({ email, schoolName: "Test" })).success, true);
    }
    assert.equal(sends, 3);
    const logs = await pool.query("SELECT status, dispatch_key FROM email_logs WHERE kind = 'teacher_upgraded'");
    assert.deepEqual(logs.rows, [
      { status: "success", dispatch_key: null }, { status: "success", dispatch_key: null },
    ]);
  });

  await t.test("missing mail configuration does not consume a day's claim", async (subtest) => {
    let sends = 0;
    const { run, readLogs } = await setUp(subtest, "configuration", async () => { sends++; });
    delete process.env.GMAIL_APP_PASSWORD;
    try {
      assert.equal((await run()).reason, "Gmail not configured");
      assert.equal(sends, 0);
      assert.deepEqual(await readLogs(), []);
    } finally {
      process.env.GMAIL_APP_PASSWORD = testEnv.GMAIL_APP_PASSWORD;
    }
    assert.equal((await run()).sent, true);
    assert.equal(sends, 1);
  });

  await t.test("crossing midnight during the claim cannot send with yesterday's key", async (subtest) => {
    let sends = 0;
    const { run, pool, readLogs } = await setUp(subtest, "midnight", async () => { sends++; });
    subtest.mock.timers.tick(21 * 60 * minute - 1);
    const query = pool.query.bind(pool);
    subtest.mock.method(pool, "query", async (config, ...args) => {
      const result = await query(config, ...args);
      if (config.text?.startsWith('insert into "email_logs"')) subtest.mock.timers.tick(1);
      return result;
    });
    assert.equal((await run()).reason, "date changed before dispatch");
    assert.equal(sends, 0);
    assert.equal((await run()).sent, true);
    assert.equal(sends, 1);
    assert.deepEqual((await readLogs()).map(row => row.status), ["skipped", "success"]);
  });

  await t.test("an ambiguous SMTP failure retains the claim and is never retried that day", async (subtest) => {
    let sends = 0;
    const { run, readLogs } = await setUp(subtest, "failure", async () => {
      sends++;
      if (sends === 1) throw Object.assign(new Error("SMTP connection reset after DATA"), { code: "ECONNRESET", command: "DATA" });
    });
    assert.equal((await run()).sent, false);
    assert.equal((await run()).sent, false);
    assert.equal(sends, 1);
    const logs = await readLogs();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].status, "failed");
    assert.match(logs[0].dispatch_key, /2026-11-19$/);
    subtest.mock.timers.tick(24 * 60 * minute);
    const next = await run();
    assert.equal(next.sent, true);
    assert.equal(next.newTeachers, 1);
    assert.equal(sends, 2);
  });

  await t.test("without a unique index no SMTP call is made", async (subtest) => {
    let sends = 0;
    const { run, pool, readLogs } = await setUp(subtest, "no_index", async () => { sends++; });
    await pool.query("DROP INDEX email_logs_dispatch_key_unique_idx");
    await assert.rejects(run, /Failed query: insert into "email_logs"/);
    assert.equal(sends, 0);
    assert.deepEqual(await readLogs(), []);
  });

  await t.test("a failed success write cannot reopen the claim", async (subtest) => {
    let sends = 0;
    const { run, pool, readLogs } = await setUp(subtest, "log_failure", async () => { sends++; });
    await pool.query("ALTER TABLE email_logs ADD CHECK (status <> 'success')");

    await assert.rejects(run, /Failed query: update "email_logs"/);
    assert.equal((await run()).sent, false);
    assert.equal(sends, 1);
    assert.deepEqual((await readLogs()).map((row) => row.status), ["sending"]);
  });

  await t.test("a same-day legacy success still blocks a digest with fresh work", async (subtest) => {
    let sends = 0;
    const { run, pool, readLogs } = await setUp(subtest, "legacy", async () => { sends++; });
    await pool.query(`
      INSERT INTO email_logs (to_email, subject, kind, status, created_at)
      VALUES ('jon@example.test', 'legacy digest', 'hq_daily_nudge', 'success', $1)
    `, [at(-2).toISOString()]);
    assert.equal((await run()).sent, false);
    assert.equal(sends, 0);
    assert.deepEqual(await readLogs(), [{ status: "success", subject: "legacy digest", dispatch_key: null }]);
  });

  await t.test("only posted requests contribute counts, history and academic term notes", async (subtest) => {
    const messages = [];
    const { run, pool, insertTeacher } = await setUp(subtest, "history", async mail => { messages.push(mail); });
    await insertTeacher(at(1));
    await pool.query(`
      INSERT INTO account_requests (status, emails, type, account_type, extension_date)
      VALUES ('processed', 'teacher@example.test', 'extension', 'school', '2027-05-08')
    `);
    await pool.query(`
      INSERT INTO account_requests (status, emails, processing_email_sent_at, notes, market_void_state, archived_at, partner_lifecycle_state)
      VALUES
        ('sent', 'teacher@example.test', $1, $3, 'active', NULL, 'active'),
        ('sent', 'future@example.test', $2, NULL, 'active', NULL, 'active'),
        ('sent', 'void@example.test', $1, NULL, 'voided', NULL, 'active'),
        ('sent', 'archive@example.test', $1, NULL, 'active', $1, 'active'),
        ('sent', 'cancel@example.test', $1, NULL, 'active', NULL, 'cancelled'),
        ('sent', 'audit@example.test', $1, '/ 주문번호: OLD-123 /', 'active', NULL, 'active')
    `, [at(-1).toISOString(), at(1).toISOString(), "private notes\n\nAcademic term alignment: Spring <A> & B"]);
    const result = await run();
    assert.equal(result.sent, true);
    assert.equal(result.newAccounts, 1);
    assert.equal(result.openAccounts, 1);
    assert.equal(result.newTeachers, 1);
    assert.equal(result.openTeachers, 1);
    const [mail] = messages;
    assert.match(mail.text, /teacher@example\.test — Previous school-wide extension through 2027-05-08\./);
    assert.match(mail.text, /Academic term alignment: Spring <A> & B/);
    assert.match(mail.html, /Spring &lt;A&gt; &amp; B/);
    assert.match(mail.text, /https:\/\/example\.test\/partner/);
    assert.doesNotMatch(mail.text + mail.html, /private notes/);
    subtest.mock.timers.tick(24 * 60 * minute);
    const next = await run();
    assert.equal(next.newTeachers, 1);
    assert.equal(next.newAccounts, 1);
    assert.equal(messages.length, 2);
  });

  await t.test("no work takes no claim and stale reminders still wait 20 hours", async (subtest) => {
    const subjects = [];
    const { run, pool, readLogs } = await setUp(subtest, "stale", async mail => { subjects.push(mail.subject); });
    await pool.query("UPDATE teachers SET notified_at = NULL");
    assert.equal((await run()).reason, "nothing new");
    assert.deepEqual(await readLogs(), []);
    await pool.query("UPDATE teachers SET notified_at = $1", [at(-72 * 60).toISOString()]);
    await pool.query(`
      INSERT INTO email_logs (to_email, subject, kind, status, created_at)
      VALUES ('jon@example.test', 'prior nudge', 'hq_daily_nudge', 'success', $1)
    `, [at(-6 * 60).toISOString()]);
    subtest.mock.timers.tick(14 * 60 * minute - 1);
    assert.equal((await run()).reason, "stale reminder sent recently");
    assert.equal(subjects.length, 0);
    subtest.mock.timers.tick(1);
    const result = await run();
    assert.equal(result.sent, true);
    assert.equal(result.newTeachers, 0);
    assert.equal(result.staleItems, 1);
    assert.match(subjects[0], /1 item waiting over 2 days/);
  });
});
