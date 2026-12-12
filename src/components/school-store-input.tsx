"use client";
import { useState } from "react";
import { UPGRADE_EMAIL_NOTICE, useRegistrationEmailConfirmation } from "@/components/registration-email-confirmation";
import { SchoolAuthShell } from "@/components/school-auth-shell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { parseSchoolStoreEmails } from "@/lib/email-list";

export default function SchoolStoreInput({
  token,
  schoolName,
  quantity,
  accountType,
  requestType,
}: {
  token: string;
  schoolName: string;
  quantity: number;
  accountType: string;
  requestType: string;
}) {
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<"submitted" | "alreadySubmitted" | null>(null);
  const [error, setError] = useState("");
  const { confirmEmails, confirmationDialog } = useRegistrationEmailConfirmation();
  const teacherUpgrade = accountType === "teacher" && requestType === "upgrade";
  const completionNotice = teacherUpgrade
    ? UPGRADE_EMAIL_NOTICE
    : "이 링크는 한 번만 제출할 수 있습니다. 제출 후 이메일을 수정하려면 학교장터 구매 담당자에게 알려 주세요.";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    let addresses: string[];
    try {
      addresses = parseSchoolStoreEmails(emails, quantity);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "이메일을 확인해 주세요.");
      return;
    }
    if (!(await confirmEmails(addresses, { actionLabel: "확인하고 제출하기", completionNotice }))) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/school-store-links/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails: addresses.join("\n") }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || "접수하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        return;
      }
      setEmails("");
      setResult(data.alreadySubmitted ? "alreadySubmitted" : "submitted");
    } catch {
      setError("연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <SchoolAuthShell title={schoolName} subtitle="학교장터 구매 · Snorkl 계정 등록">
      {confirmationDialog}
      {result ? (
        <div className="mt-6 rounded-xl bg-emerald-50 p-5" role="status">
          <h2 className="font-bold">
            {result === "alreadySubmitted" ? "이미 접수된 링크입니다" : "이메일 접수가 완료되었습니다"}
          </h2>
          <p className="mt-2 text-sm">
            담당자가 접수된 계정과 구매 내역을 확인한 뒤{" "}
            {requestType === "extension" ? "이용 기간 연장을" : "업그레이드를"} 요청합니다. 수정이 필요하면 학교장터
            구매 담당자에게 알려 주세요.
          </p>
          {teacherUpgrade && <p className="mt-2 text-sm">{UPGRADE_EMAIL_NOTICE}</p>}
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-5">
          <p className="text-sm leading-relaxed text-slate-600">
            {accountType === "school"
              ? "학교 이용권을 연결할 대표 계정"
              : `${accountType === "student" ? "학생" : "선생님"} ${quantity}명의 계정`}{" "}
            이메일을 입력해 주세요. Snorkl에서 Google로 로그인할 때 사용하는 주소를 입력해 주세요.
          </p>
          <div>
            <label htmlFor="snorkl-emails" className="text-sm font-semibold">
              Snorkl 가입 이메일 {quantity}개
            </label>
            <Textarea
              id="snorkl-emails"
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              required
              disabled={busy}
              maxLength={130000}
              rows={Math.min(10, Math.max(3, quantity))}
              placeholder="teacher@example.com"
              className="mt-2 rounded-xl p-3 leading-6"
            />
            <p className="mt-2 text-sm text-slate-600">
              한 줄에 하나씩, 전체 이메일을 입력한 뒤 제출해 주세요. 이 링크로 한 번 접수할 수 있습니다.
            </p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-base font-bold">
            {busy ? "접수 중…" : "이메일 제출하기"}
          </Button>
          <p className="text-sm text-slate-600">
            입력한 이메일은 Snorkl 계정 {requestType === "extension" ? "연장" : "업그레이드"} 처리와 완료 안내에
            사용됩니다.
          </p>
        </form>
      )}
    </SchoolAuthShell>
  );
}
