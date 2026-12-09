import assert from "node:assert/strict";
import test from "node:test";
import { moduleLoader } from "./processing-mail-loader.mjs";

const { marketOrderEvidence } = moduleLoader()("@/lib/school-license");
const now = new Date("2026-12-09T06:00:00Z");
const baseOrder = {
  id: "o", nameKey: "정다운고등학교", status: "PAID", paidAt: "2026-01-01T00:00:00Z",
  renewalDate: "2099-01-01T00:00:00Z", cancelled: false,
  items: [{ name: "Snorkl", planName: "School", quantity: 1 }],
};
const school = { id: 1, name: "정다운 고등학교", team: null, billingId: null, manualTerm: false,
  aliases: ["정다운고등학교", "정다운고"], ownOrderIds: [], foreignOrderIds: [] };
function resolve({ schools = [school], orders = [], hq = [], fail = false } = {}) {
  let directories = 0;
  const load = moduleLoader({
    "@/db": { db: { execute: async () => ({ rows: directories++ ? hq : schools }) } },
    "@neondatabase/serverless": { neon: () => async () => {
      if (fail) throw new Error("Market unavailable");
      return orders;
    } },
  });
  return load("@/lib/school-license").resolveSchoolLicense("정다운고등학교");
}
test("market School identifies annual, regional, Korean and legacy item containers", () => {
  for (const item of [
    { name: "Snorkl", planName: "School Annual" }, { name: "Snorkl", planName: "학교" },
    { name: "Snorkl (학교플랜)" }, { name: "Snorkl 지역 공동구매", planName: "School" },
    { name: "Snorkl 지역 공동구매", planName: "" }, { name: "Snorkl 지역 공동구매", planName: "직접 입력" },
    { name: "Snorkl × Redmenta 패키지 (학교)", planName: "Pilot 학교 1년" },
    { productId: 8, planName: "School" },
  ]) {
    assert.equal(marketOrderEvidence({ ...baseOrder, items: JSON.stringify({ items: [item] }) }, now), "active");
  }
  for (const item of [
    { name: "Padlet", productId: 8, planName: "School" }, { name: "Snorkl", planName: "Teacher Team" },
    { name: "Snorkl 지역 공동구매", planName: "Teacher" }, { name: "Snorkl × BookCreator 패키지", planName: "특별 할인 패키지" },
    { name: "Snorkl", planName: "School", quantity: 0 }, { name: "Snorkl (학교)", planName: "Teacher" },
  ]) assert.equal(marketOrderEvidence({ ...baseOrder, items: [item] }, now), "none");
});
test("a valid payment, active order and remaining license period are required", () => {
  for (const changes of [{ cancelled: true }, { status: "DRAFT" }, { paidAt: null }, { paidAt: "2099-01-01" }, { renewalDate: now }]) {
    assert.equal(marketOrderEvidence({ ...baseOrder, ...changes }, now), "none");
  }
  assert.equal(marketOrderEvidence({ ...baseOrder, renewalDate: null }, now), "uncertain");
});
test("purchase requires a unique registered school and trusted evidence", async () => {
  const original = process.env.MARKET_DATABASE_URL;
  process.env.MARKET_DATABASE_URL = "fixture";
  try {
    const status = async opts => (await resolve(opts)).status;
    assert.equal(await status({ schools: [{ ...school, manualTerm: true }], fail: true }), "active");
    assert.equal(await status({ schools: [{ ...school, team: "취소", manualTerm: true }] }), "none");
    assert.equal(await status({ schools: [school, { ...school, id: 2 }], orders: [baseOrder] }), "ambiguous");
    assert.equal(await status({ schools: [], orders: [baseOrder] }), "uncertain");
    assert.equal(await status({}), "none");
    assert.equal(await status({ orders: [baseOrder] }), "active");
    const alternate = { ...baseOrder, nameKey: "다른등록명중학교" };
    assert.equal(await status({ orders: [alternate] }), "uncertain");
    assert.equal(await status({ schools: [{ ...school, ownOrderIds: ["o"] }], orders: [alternate] }), "active");
    assert.equal(await status({ schools: [{ ...school, foreignOrderIds: ["o"] }], orders: [baseOrder] }), "none");
    await assert.rejects(resolve({ fail: true }), /Market unavailable/);
  } finally {
    if (original === undefined) delete process.env.MARKET_DATABASE_URL;
    else process.env.MARKET_DATABASE_URL = original;
  }
});
test("HQ confirmation, explicit extensions and order cancellations reconcile", async () => {
  const original = process.env.MARKET_DATABASE_URL;
  process.env.MARKET_DATABASE_URL = "fixture";
  try {
    const upgrade = { type: "upgrade", current_term: true, started_ms: Date.parse("2025-03-01") };
    const extension = { type: "extension", extension_date: "2026-12-09", today: "2026-12-09" };
    const status = async (hq, orders = []) => (await resolve({ hq, orders })).status;
    assert.equal(await status([upgrade]), "active");
    assert.equal(await status([{ ...upgrade, current_term: null }]), "uncertain");
    assert.equal(await status([extension]), "active");
    assert.equal(await status([{ ...extension, extension_date: "2025-01-01" }]), "none");
    assert.equal(await status([{ ...extension, extension_date: "2026-02-30" }]), "uncertain");
    assert.equal(await status([upgrade], [{ ...baseOrder, renewalDate: "2025-04-01" }]), "none");
    assert.equal(await status([extension], [{ ...baseOrder, renewalDate: "2025-04-01" }]), "active");
    assert.equal(await status([{ ...extension, market_order_id: "o" }], [{ ...baseOrder, status: "CANCELLED", cancelled: true, paidAt: null }]), "none");
  } finally {
    if (original === undefined) delete process.env.MARKET_DATABASE_URL;
    else process.env.MARKET_DATABASE_URL = original;
  }
});
