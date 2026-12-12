"use client";

import { SchoolAuthShell } from "@/components/school-auth-shell";
import Link from "next/link";
import { use, useState } from "react";
import { UPGRADE_EMAIL_NOTICE } from "@/components/registration-email-confirmation";

export default function Verify({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [message, setMessage] = useState("본인 이메일이 맞으면 아래 버튼을 눌러 이메일 인증을 완료해 주세요.");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function verify() {
    setBusy(true);
    try {
      const response = await fetch("/api/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json();
      if (response.ok) {
        setDone(true);
        setMessage(
          data.status === "approved"
            ? "이메일 인증과 등록 승인이 완료됐습니다."
            : "이메일 인증이 완료됐습니다. 관리자가 승인하면 프리미엄 업그레이드가 진행됩니다.",
        );
      } else {
        setMessage(data.error);
      }
    } catch {
      setMessage("연결에 실패했습니다. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SchoolAuthShell title={done ? "이메일 인증 완료" : "Snorkl 이메일 확인"}>
      <div className="space-y-3 text-[15px] leading-relaxed text-slate-700" role="status">
        <p>{message}</p>
        {done && <p className="rounded-xl bg-teal-50 p-4 text-sm text-teal-900">{UPGRADE_EMAIL_NOTICE}</p>}
      </div>
      {!done && (
        <button
          className="mt-6 min-h-12 w-full rounded-xl bg-primary px-4 font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          disabled={busy}
          onClick={verify}
        >
          {busy ? "확인 중…" : "내 이메일 확인"}
        </button>
      )}
      <Link
        className="mt-4 flex min-h-10 items-center justify-center text-sm font-semibold text-primary hover:underline"
        href="/"
      >
        등록 화면으로
      </Link>
    </SchoolAuthShell>
  );
}
