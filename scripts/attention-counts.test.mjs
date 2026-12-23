import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ATTENTION_COUNT_KEYS, toAttentionCounts } from "../src/lib/attention-counts.ts";

const valid = { teacherApprovals: 2, schoolRequests: 0, accountDrafts: "3", paymentsDue: 1 };

test("대기 건수는 허용된 키의 숫자만 내보낸다", () => {
  const counts = toAttentionCounts({ ...valid, contactEmail: "teacher@example.invalid" });
  assert.deepEqual(counts, { teacherApprovals: 2, schoolRequests: 0, accountDrafts: 3, paymentsDue: 1 });
  assert.deepEqual(Object.keys(counts), [...ATTENTION_COUNT_KEYS]);
});

test("값이 없거나 숫자가 아니면 0으로 속이지 않고 실패한다", () => {
  for (const bad of [undefined, null, "abc", -1, 1.5]) {
    assert.throws(() => toAttentionCounts({ ...valid, paymentsDue: bad }), /paymentsDue/);
  }
});

test("건수 라우트는 API 키 전용·읽기 전용이다", async () => {
  const route = await readFile(new URL("../src/app/api/attention/route.ts", import.meta.url), "utf8");
  assert.match(route, /authorizeMarketStatusRequest/);
  assert.match(route, /INTEGRATION_API_KEY/);
  assert.doesNotMatch(route, /checkAuth/);
  assert.doesNotMatch(route, /\.insert\(|\.update\(|\.delete\(/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
  // 개인·금액 컬럼은 조회조차 하지 않는다
  assert.doesNotMatch(route, /\.(emails|email|name|contactEmail|contactName|schoolName|invoiceAmount|paymentLink)\b/);
  // 취소·보관된 요청은 관리자 홈과 같게 제외한다
  assert.match(route, /isNull\(accountRequests\.archivedAt\)/);
  assert.match(route, /notInArray\(accountRequests\.marketVoidState, \["prepared", "voided"\]\)/);
});

test("Proxy는 건수 경로를 정확한 경로와 GET으로만 통과시킨다", async () => {
  const proxy = await readFile(new URL("../src/proxy.ts", import.meta.url), "utf8");
  assert.match(proxy, /pathname === "\/api\/attention" && request\.method === "GET"/);
});
