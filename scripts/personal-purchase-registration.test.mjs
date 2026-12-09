import assert from "node:assert/strict";
import test from "node:test";
import { getTableName } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { moduleLoader } from "./processing-mail-loader.mjs";

const active = { status: "active", school: { id: 5, name: "학교" } };
const purchase = {
  action: "create", registrationSource: "personal_purchase", schoolName: "학교",
  emails: "person@example.test", type: "upgrade", accountType: "teacher",
  teachers: [{ email: "person@example.test", name: "이름", subject: "과학" }],
};
function harness({ coverage = active, admin = false } = {}) {
  const rows = new Map(), drafts = [], verification = [];
  let checks = 0;
  const sql = new PgDialect();
  const db = {
    select: () => ({ from: () => ({ where: condition => {
      const [id, ...params] = sql.sqlToQuery(condition).params;
      return [...rows.values()].filter(item => item.schoolId === id && params.includes(item.email)
        && (!params.includes("prior_dispatch") || item.approvedBy === "prior_dispatch"));
    } }) }),
    insert: table => ({ values: values => {
      if (getTableName(table) === "account_requests") return { returning: () => {
        drafts.push(values);
        return [{ id: drafts.length }];
      } };
      assert.equal(getTableName(table), "teachers");
      return { onConflictDoNothing: () => ({ returning: () => {
        const inserted = [];
        for (const item of values) {
          if (rows.has(item.email)) continue;
          const teacher = { ...item, id: rows.size + 1 };
          rows.set(item.email, teacher);
          inserted.push(teacher);
        }
        return inserted;
      } }) };
    } }),
  };
  const load = moduleLoader({
    "@/db": { db }, "@/lib/auth": { checkAuth: () => admin },
    "@/lib/security": {
      normalizeText: (text, max) => text.trim().slice(0, max),
      isValidEmail: email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      checkRateLimit: () => ({ ok: true }),
      checkEmailSendLimit: (_req, address) => { verification.push(address); return { status: 429 }; },
    },
    "@/lib/school-license": { resolveSchoolLicense: () => {
      checks++;
      if (coverage instanceof Error) throw coverage;
      return coverage;
    } },
    "@/lib/account-request-school-name": { resolveAccountRequestSchoolNameEn: () => "School" },
    "@/lib/email": {}, "next/server": { NextResponse: Response },
  });
  const post = load("@/app/api/account-requests/route").POST;
  const submit = (body, headers = {}) => post(new Request("https://example.test/api/account-requests", {
    method: "POST", body: JSON.stringify(body), headers,
  }));
  return { submit, rows, drafts, verification, checks: () => checks };
}

test("a licensed school's personal and bulk registrations use the roster, including signed-in public visitors", async () => {
  for (const admin of [false, true]) {
    const h = harness({ admin });
    const response = await h.submit(purchase);
    const receipt = await response.json();
    assert.equal(response.status, 200);
    assert.equal(receipt.registrationMode, "school");
    assert.equal(receipt.schoolId, 5);
    assert.equal(receipt.registered, 1);
    assert.equal(receipt.duplicates, 0);
    const teacher = h.rows.get("person@example.test");
    assert.equal(teacher.name, "이름");
    assert.equal(teacher.subject, "과학");
    assert.equal(teacher.schoolId, 5);
    assert.equal(teacher.verificationStatus, "unverified");
    assert.equal(teacher.status, "pending");
    assert.deepEqual(h.verification, [teacher.email]);

    const next = { ...purchase, emails: "person@example.test,bulk@example.test", teachers: undefined };
    const bulk = await (await h.submit(next)).json();
    assert.equal(bulk.duplicates, 1);
    assert.equal(bulk.registered, 1);
    assert.equal(h.rows.get("bulk@example.test").name, "bulk");
    assert.equal(h.rows.size, 2);
    assert.equal(h.drafts.length, 0);
  }
});

test("concurrent retries preserve one member and an already dispatched account", async () => {
  const h = harness();
  const [a, b] = await Promise.all([h.submit(purchase), h.submit(purchase)]);
  const receipts = await Promise.all([a.json(), b.json()]);
  assert.deepEqual(receipts.map(r => r.registered).sort(), [0, 1]);
  assert.equal(h.rows.size, 1);
  assert.equal(h.verification.length, 1);
  Object.assign(h.rows.get("person@example.test"), { approvedBy: "prior_dispatch", verificationStatus: "approved", status: "sent" });
  const repeated = await (await h.submit(purchase)).json();
  assert.equal(repeated.results[0].mailStatus, "prior_dispatch");
  assert.equal(h.verification.length, 1);
  assert.equal(h.drafts.length, 0);
});

test("an earlier form version preserves a teacher's name and subject when posted by a signed-in admin", async () => {
  const h = harness({ admin: true });
  const response = await h.submit({ ...purchase, registrationSource: undefined, teachers: undefined,
    notes: "[INDIVIDUAL_PURCHASE]\nTeacher 1: Legacy Teacher <person@example.test> · 영어" });
  assert.equal((await response.json()).registrationMode, "school");
  assert.equal(h.rows.get("person@example.test").name, "Legacy Teacher");
  assert.equal(h.rows.get("person@example.test").subject, "영어");
  assert.equal(h.drafts.length, 0);
});

test("unlicensed public orders and explicit administrative orders retain their draft contract", async () => {
  const normal = harness({ coverage: { status: "none" } });
  assert.equal((await (await normal.submit(purchase)).json()).requestId, 1);
  assert.equal(normal.drafts[0].status, "draft");
  assert.equal(normal.drafts[0].needsInvoice, true);
  assert.equal(normal.rows.size, 0);
  const admin = harness({ admin: true });
  const res = await admin.submit({ ...purchase, registrationSource: undefined, applicantType: "school", channel: "company" });
  assert.equal((await res.json()).requestId, 1);
  assert.equal(admin.checks(), 0);
});

test("ambiguous schools, uncertain coverage and unavailable lookups do not produce billable drafts", async () => {
  for (const [coverage, expected] of [[{ status: "ambiguous" }, 409], [{ status: "uncertain" }, 409], [new Error("offline"), 503]]) {
    const h = harness({ coverage });
    const response = await h.submit(purchase);
    assert.equal(response.status, expected);
    assert.equal(h.rows.size + h.drafts.length, 0);
  }
});

test("mismatched teacher details cannot enroll another address or partially save a batch", async () => {
  const h = harness();
  const response = await h.submit({ ...purchase, emails: "person@example.test,extra@example.test" });
  assert.equal(response.status, 400);
  assert.equal(h.rows.size + h.drafts.length, 0);
});

test("a displayed school license must still match the independent lookup at submission", async () => {
  for (const coverage of [{ status: "none" }, { status: "ambiguous" }, { status: "uncertain" },
    { status: "active", school: { id: 6, name: "Other school" } }]) {
    const h = harness({ coverage });
    const response = await h.submit({ ...purchase, expectedSchoolLicenseId: 5 });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /다시 확인/);
    assert.equal(h.rows.size + h.drafts.length, 0);
  }
  const confirmed = harness();
  const accepted = await confirmed.submit({ ...purchase, expectedSchoolLicenseId: 5 });
  assert.equal((await accepted.json()).registrationMode, "school");
  assert.equal(confirmed.checks(), 1);

  const invalid = harness({ coverage: { status: "none" } });
  for (const expectedSchoolLicenseId of [null, 0, -1, "5", 1.5]) {
    assert.equal((await invalid.submit({ ...purchase, expectedSchoolLicenseId })).status, 400);
  }
  assert.equal(invalid.rows.size + invalid.drafts.length, 0);
});
