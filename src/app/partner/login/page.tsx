"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordLogin } from "@/components/password-login";
import { AccessPanel } from "@/components/school-auth-shell";

export default function PartnerLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleLogin() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/partner/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Wrong password");
        return;
      }
      router.push("/partner");
    } catch {
      setError("Connection error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid flex-1 place-items-center">
      <AccessPanel title="Partner sign in" subtitle="Enter your password to open the partner dashboard.">
        <PasswordLogin
          english
          loading={loading}
          error={error}
          password={password}
          onChange={(value) => {
            setPassword(value);
            setError("");
          }}
          onLogin={handleLogin}
        />
      </AccessPanel>
    </div>
  );
}
