"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  english?: boolean;
  loading: boolean;
  error: string;
  password: string;
  onChange: (value: string) => void;
  onLogin: () => void;
};

export function PasswordLogin({ english, loading, error, password, onChange, onLogin }: Props) {
  const [visible, setVisible] = useState(false);
  const label = english ? "Password" : "비밀번호";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!loading) onLogin();
      }}
      className="space-y-4"
    >
      <div>
        <Label htmlFor="password" className="mb-2 font-semibold">
          {label}
        </Label>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? "password-error" : undefined}
            className="h-12 rounded-xl pr-12 md:text-base"
          />
          <button
            type="button"
            aria-label={english ? "Show password" : "비밀번호 표시"}
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-lg text-slate-500 hover:text-primary"
          >
            {visible ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" id="password-error" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" disabled={loading} className="h-12 w-full rounded-xl text-base font-bold">
        {english ? (loading ? "Signing in…" : "Sign In") : loading ? "로그인 중…" : "로그인"}
      </Button>
    </form>
  );
}
