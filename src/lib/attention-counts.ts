/**
 * 구매센터(market) "오늘 할 일" 화면에 넘기는 대기 건수 계약.
 *
 * 건수만 내보낸다. 학교명·이름·이메일·금액은 어떤 경우에도 싣지 않는다.
 * 각 값은 관리자 홈(/admin)과 학교 등록 요청 화면의 "처리 대기" 기준과 같다.
 */
export const ATTENTION_COUNT_KEYS = [
  /** 승인을 기다리는 교사 등록 */
  "teacherApprovals",
  /** 승인을 기다리는 학교 등록 요청 */
  "schoolRequests",
  /** 아직 본사에 보내지 않은 계정 요청 */
  "accountDrafts",
  /** 청구서를 받았고 결제 기록이 없는 건 (계정 + 도메인) */
  "paymentsDue",
] as const;

export type AttentionCounts = Record<(typeof ATTENTION_COUNT_KEYS)[number], number>;

/** 허용된 키만, 0 이상의 정수로 복사한다. 이상한 값은 0으로 속이지 않고 오류로 알린다. */
export function toAttentionCounts(raw: Record<string, unknown>): AttentionCounts {
  return Object.fromEntries(
    ATTENTION_COUNT_KEYS.map((key) => {
      const value = Number(raw[key] ?? Number.NaN);
      if (!Number.isInteger(value) || value < 0) throw new Error(`Invalid attention count: ${key}`);
      return [key, value];
    }),
  ) as AttentionCounts;
}
