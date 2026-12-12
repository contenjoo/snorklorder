"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordLogin } from "@/components/password-login";
import { SchoolAuthShell } from "@/components/school-auth-shell";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleLogin() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      if (!res.ok) {
        setError(
          res.status === 401
            ? "비밀번호를 확인해 주세요."
            : res.status === 429
              ? "로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요."
              : "로그인할 수 없습니다. 잠시 후 다시 시도해 주세요.",
        );
        return;
      }
      router.push("/admin");
    } catch {
      setError("연결하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <SchoolAuthShell title="주문 관리자 로그인" subtitle="오늘배움 주문 관리용 비밀번호를 입력해 주세요.">
      <PasswordLogin
        loading={loading}
        error={error}
        password={password}
        onChange={(value) => {
          setPassword(value);
          setError("");
        }}
        onLogin={handleLogin}
      />
    </SchoolAuthShell>
  );
}
