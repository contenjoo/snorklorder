import assert from "node:assert/strict";
import test from "node:test";
import {
  buildInvoiceEmail,
  invoiceLine,
  invoiceWhat,
  isOpenInvoiceRequest,
  mergeOpenInvoiceItems,
  shouldMarkInvoicedOnNumberEntry,
  allocateInvoiceAmounts,
  invoiceWeight,
  normalizeTermYears,
  termLabel,
  parseInvoiceAmountToCents,
  formatCentsAsAmount,
} from "../src/lib/account-email-template.ts";
import { checkInvoiceViewToken } from "../src/lib/invoice-token.ts";

const upgrade = (id, school, qty = 1) => ({
  requestId: id, schoolName: school, schoolNameEn: null,
  type: "upgrade", accountType: "teacher", quantity: qty, extensionDate: null,
});

test("청구 대기 판정은 needsInvoice·번호·상태·취소를 모두 본다", () => {
  const base = { needsInvoice: true, invoiceNumber: null, status: "sent", marketVoidState: "active" };

  assert.equal(isOpenInvoiceRequest(base), true);
  assert.equal(isOpenInvoiceRequest({ ...base, status: "processed" }), true);

  // 계정 정보 변경처럼 돈이 안 드는 건은 Cailie 목록에 뜨면 안 된다
  assert.equal(isOpenInvoiceRequest({ ...base, needsInvoice: false }), false);
  // 번호가 이미 있으면 끝난 것 (Stripe 자동 감지가 꺼진 동안 수동 선기입하는 경우)
  assert.equal(isOpenInvoiceRequest({ ...base, invoiceNumber: "#3D37-0120" }), false);
  // 아직 발송 전이거나 이미 청구가 끝난 상태
  assert.equal(isOpenInvoiceRequest({ ...base, status: "draft" }), false);
  assert.equal(isOpenInvoiceRequest({ ...base, status: "invoiced" }), false);
  assert.equal(isOpenInvoiceRequest({ ...base, status: "paid" }), false);
  // 취소 saga 진행/완료 건
  assert.equal(isOpenInvoiceRequest({ ...base, marketVoidState: "prepared" }), false);
  assert.equal(isOpenInvoiceRequest({ ...base, marketVoidState: "voided" }), false);
  // marketVoidState 가 아예 없는 구 행도 정상 판정되어야 한다
  assert.equal(isOpenInvoiceRequest({ needsInvoice: true, invoiceNumber: null, status: "sent" }), true);
});

test("병합은 중복을 없애고 새 건을 위로, 나머지는 오래된 순으로 세운다", () => {
  const { items, newIds } = mergeOpenInvoiceItems(
    [upgrade(194, "Bucheon Seonggok Middle School")],
    [upgrade(191, "Changmyeong"), upgrade(189, "Hakseong"), upgrade(194, "낡은 사본")],
  );

  assert.deepEqual(items.map((it) => it.requestId), [194, 189, 191]);
  assert.deepEqual([...newIds], [194]);
  // 같은 id 가 양쪽에 있으면 새 건 쪽 내용이 이긴다
  assert.equal(items[0].schoolName, "Bucheon Seonggok Middle School");
});

test("인보이스 메일은 남은 전체를 싣고 새 건만 NEW 로 표시한다", () => {
  const { items, newIds } = mergeOpenInvoiceItems(
    [upgrade(194, "Bucheon")],
    [upgrade(189, "Hakseong"), upgrade(190, "Yongsin", 5)],
  );
  const { subject, body } = buildInvoiceEmail(items, {
    newIds,
    viewUrl: "https://example.test/invoice?k=tok",
  });

  assert.equal(subject, "[Snorkl] Invoice Request — 3 open (1 new)");

  // 이 한 줄이 "이전 메일 뒤지지 마라"는 계약이다
  assert.match(body, /This list replaces my earlier emails/);

  const lines = body.split("\n");
  assert.ok(lines.some((l) => l === `NEW  ${invoiceLine(upgrade(194, "Bucheon"))}`));
  assert.ok(lines.some((l) => l === `     ${invoiceLine(upgrade(189, "Hakseong"))}`));
  // 오래된 건에 NEW 가 붙으면 안 된다
  assert.equal(lines.filter((l) => l.startsWith("NEW")).length, 1);

  assert.match(body, /You can check this list anytime here:/);
  assert.match(body, /https:\/\/example\.test\/invoice\?k=tok/);
  // 읽기 전용 페이지라 행동을 요구하는 문구가 있으면 안 된다
  assert.doesNotMatch(body, /mark anything/);
  assert.match(body, /Jon is handling the account processing separately/);
});

test("전부 새 건이면 제목에 (new) 를 덧붙이지 않는다", () => {
  const items = [upgrade(1, "A"), upgrade(2, "B")];
  const { subject } = buildInvoiceEmail(items);
  assert.equal(subject, "[Snorkl] Invoice Request — 2 open");
});

test("링크가 없으면 안내 줄을 통째로 뺀다", () => {
  const { body } = buildInvoiceEmail([upgrade(1, "A")], { viewUrl: null });
  assert.doesNotMatch(body, /check this list anytime/);
  assert.doesNotMatch(body, /ignore that line/);
});

test("남은 게 없으면 목록 대신 다 끝났다고 말한다", () => {
  const { subject, body } = buildInvoiceEmail([], { viewUrl: null });
  assert.equal(subject, "[Snorkl] Invoice Request — 0 open");
  assert.match(body, /you're all caught up/);
  assert.doesNotMatch(body, /This list replaces/);
});

test("청구 내용 문구는 유형별로 갈린다", () => {
  assert.equal(invoiceWhat(upgrade(1, "A")), "Upgrade, 1 teacher account, 1-year license");
  assert.equal(invoiceWhat(upgrade(1, "A", 5)), "Upgrade, 5 teacher accounts, 1-year license");
  assert.equal(
    invoiceWhat({ ...upgrade(1, "A"), accountType: "school" }),
    "School-wide upgrade, 1-year license",
  );
  assert.equal(
    invoiceWhat({ ...upgrade(1, "A"), type: "extension", extensionDate: "2027-08-28" }),
    "Extension through 2027-08-28, 1 teacher account, 1-year license",
  );
});

test("결제 기간은 6개월·1년·2년이며 청구 줄에 항상 밝힌다", () => {
  assert.equal(
    invoiceWhat({ ...upgrade(246, "Changdong"), type: "extension", extensionDate: "2028-09-17", termYears: 2 }),
    "Extension through 2028-09-17, 1 teacher account, 2-year license",
  );
  assert.equal(invoiceWhat({ ...upgrade(1, "A", 2), termYears: 2 }), "Upgrade, 2 teacher accounts, 2-year license");
  assert.equal(invoiceWhat({ ...upgrade(1, "A"), accountType: "school", termYears: 2 }), "School-wide upgrade, 2-year license");
  // 누락·이상값은 기존 기본값 1년
  assert.equal(normalizeTermYears(undefined), 1);
  assert.equal(normalizeTermYears(3), 1);
  assert.equal(normalizeTermYears("2"), 2);
  assert.equal(termLabel(0.5), "6-month license");
  assert.equal(normalizeTermYears("0.5"), 0.5);
  assert.equal(termLabel(null), "1-year license");
});

test("인보이스 배분 가중치는 계정 수 × 결제 연수다", () => {
  assert.equal(invoiceWeight({ quantity: 2, termYears: 2 }), 4);
  assert.equal(invoiceWeight({ quantity: null, termYears: null }), 1);
  // 학교 단위 1곳 = 교사 계정 10개 몫(정가 $1,000 vs $100)
  assert.equal(invoiceWeight({ quantity: 1, termYears: 1, accountType: "school" }), 10);
  // Invoice 1195: 교사 34(그중 5계정 1건) + 학교 1, 총 $3,520 → 교사 $80, 5계정 $400, 학교 $800
  const rows1195 = [
    ...Array.from({ length: 29 }, () => ({ quantity: 1, termYears: 1, accountType: "teacher" })),
    { quantity: 5, termYears: 1, accountType: "teacher" },
    { quantity: 1, termYears: 1, accountType: "school" },
  ];
  const alloc1195 = allocateInvoiceAmounts(352000, rows1195.map(invoiceWeight));
  assert.ok(alloc1195.slice(0, 29).every((cents) => cents === 8000));
  assert.equal(alloc1195[29], 40000);
  assert.equal(alloc1195[30], 80000);
  // 1계정 1년 + 1계정 2년 = $240 → $80 / $160
  assert.deepEqual(
    allocateInvoiceAmounts(24000, [{ quantity: 1, termYears: 1 }, { quantity: 1, termYears: 2 }].map(invoiceWeight)),
    [8000, 16000],
  );
});

test("확인 페이지 토큰은 미설정을 통과로 바꾸지 않는다", () => {
  // 환경변수를 빠뜨렸을 때 열리는 게 아니라 닫혀야 한다
  assert.equal(checkInvoiceViewToken("anything", undefined), "not_configured");
  assert.equal(checkInvoiceViewToken("anything", "   "), "not_configured");

  assert.equal(checkInvoiceViewToken("secret", "secret"), "ok");
  assert.equal(checkInvoiceViewToken("secret ", "secret"), "invalid");
  assert.equal(checkInvoiceViewToken("wrong", "secret"), "invalid");
  assert.equal(checkInvoiceViewToken("", "secret"), "invalid");
  assert.equal(checkInvoiceViewToken(null, "secret"), "invalid");
  // 접두사만 맞아도 통과하면 안 된다
  assert.equal(checkInvoiceViewToken("sec", "secret"), "invalid");
  assert.equal(checkInvoiceViewToken("secretsecret", "secret"), "invalid");
});

test("인보이스 번호를 새로 넣으면 상태도 invoiced 로 따라간다", () => {
  const base = { prevStatus: "processed", prevInvoiceNumber: null, nextInvoiceNumber: "1093", explicitStatus: undefined };

  assert.equal(shouldMarkInvoicedOnNumberEntry(base), true);
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, prevStatus: "sent" }), true);

  // 번호가 안 들어온 수정(다른 필드만 고치는 경우)은 상태를 건드리지 않는다
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, nextInvoiceNumber: null }), false);
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, nextInvoiceNumber: "   " }), false);
  // 이미 번호가 있던 건의 오타 수정 — 상태는 그대로
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, prevInvoiceNumber: "1092" }), false);
  // 호출자가 status 를 명시했으면 그 뜻이 이긴다
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, explicitStatus: "paid" }), false);
  // 아직 발송 전이거나 이미 끝난 건은 대상이 아니다
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, prevStatus: "draft" }), false);
  assert.equal(shouldMarkInvoicedOnNumberEntry({ ...base, prevStatus: "paid" }), false);
});

test("번호가 기록되면 청구 대기 목록에서 빠진다", () => {
  // 관리자 화면에서 번호를 넣는 것만으로 Cailie 페이지 상단 목록이 줄어야 한다
  const before = { needsInvoice: true, invoiceNumber: null, status: "processed", marketVoidState: "active" };
  assert.equal(isOpenInvoiceRequest(before), true);

  const after = { ...before, invoiceNumber: "1093", status: "invoiced" };
  assert.equal(isOpenInvoiceRequest(after), false);
});

test("인보이스 총액은 계정 수에 비례해 나뉘고 합계가 정확히 맞는다", () => {
  // inv 1098: #195(1계정) + #196(1계정), $160 → 각 $80
  assert.deepEqual(allocateInvoiceAmounts(16000, [1, 1]), [8000, 8000]);
  // inv 1090: #189(1계정) + #190(5계정), $480 → $80 / $400
  assert.deepEqual(allocateInvoiceAmounts(48000, [1, 5]), [8000, 40000]);
  // inv 1091: #191(2계정) + #192(1계정), $240 → $160 / $80
  assert.deepEqual(allocateInvoiceAmounts(24000, [2, 1]), [16000, 8000]);
});

test("나눠떨어지지 않아도 합계는 총액과 1센트도 어긋나지 않는다", () => {
  for (const [total, weights] of [
    [10000, [1, 1, 1]],   // $100 / 3
    [16667, [2, 3, 5]],
    [1, [1, 1]],          // 1센트를 둘로
    [99999, [7, 11, 13]],
  ]) {
    const parts = allocateInvoiceAmounts(total, weights);
    assert.equal(parts.reduce((a, b) => a + b, 0), total,
      `합계 불일치: total=${total} weights=${weights} parts=${parts}`);
    assert.equal(parts.length, weights.length);
  }
});

test("가중치가 비어 있거나 이상해도 터지지 않는다", () => {
  assert.deepEqual(allocateInvoiceAmounts(16000, []), []);
  // 수량이 없거나 0인 건은 1계정으로 취급
  assert.deepEqual(allocateInvoiceAmounts(16000, [0, 0]), [8000, 8000]);
  assert.equal(allocateInvoiceAmounts(16000, [NaN, 1]).reduce((a, b) => a + b, 0), 16000);
});

test("금액 문자열 파싱은 통화기호·쉼표를 견딘다", () => {
  assert.equal(parseInvoiceAmountToCents("$160.00"), 16000);
  assert.equal(parseInvoiceAmountToCents("160"), 16000);
  assert.equal(parseInvoiceAmountToCents("$1,160.50"), 116050);
  assert.equal(parseInvoiceAmountToCents(" 80.5 "), 8050);
  assert.equal(parseInvoiceAmountToCents(""), null);
  assert.equal(parseInvoiceAmountToCents("abc"), null);
  assert.equal(formatCentsAsAmount(8000), "$80.00");
  assert.equal(formatCentsAsAmount(116050), "$1160.50");
});
