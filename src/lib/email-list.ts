export function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * 콤마/세미콜론/줄바꿈으로 구분된 이메일 문자열 → 정규화된 유효 이메일 목록.
 * trim + 소문자화 + 형식 검증 + 중복 제거(입력 순서 유지).
 */
export function parseEmailList(raw: string): string[] {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(/[,;\n]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && isValidEmail(e))
    ),
  ];
}

/** 학교장터 접수는 구매 수량과 일치하는 고유 주소만 받는다. */
export function parseSchoolStoreEmails(value: unknown, quantity: number): string[] {
  if (typeof value !== "string" || value.length > 130000) throw new Error("이메일을 입력해 주세요.");
  const emails = value.split(/[,;\s]+/).map((email) => email.trim().toLowerCase()).filter(Boolean);
  if (emails.some((email) => email.length > 254 || !isValidEmail(email))) throw new Error("이메일 주소를 확인해 주세요.");
  if (new Set(emails).size !== emails.length) throw new Error("같은 이메일을 중복 입력하셨습니다.");
  if (emails.length !== quantity) throw new Error(`구매 수량에 맞게 이메일 ${quantity}개를 입력해 주세요.`);
  return emails;
}
