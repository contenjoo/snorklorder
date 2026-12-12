import type { ReactNode } from "react";
import { Check, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { SnorklBrand } from "@/components/snorkl-brand";
import { Button } from "@/components/ui/button";

const widths = { request: "max-w-xl", batch: "max-w-3xl", ledger: "max-w-4xl" };

export function ReviewPage({ children, size = "request" }: {
  children: ReactNode;
  size?: keyof typeof widths;
}) {
  return (
    <main lang="en" className="min-h-dvh bg-canvas px-4 py-6 text-ink [overflow-wrap:anywhere] sm:py-10">
      <div className={`mx-auto w-full ${widths[size]}`}>
        <header className="mb-5 flex items-center"><SnorklBrand /></header>
        {children}
      </div>
    </main>
  );
}

export function ReviewStatus({ error, children }: { error?: string; children?: ReactNode }) {
  return (
    <div role={error ? "alert" : "status"} className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-9">
      {error ? (
        <>
          <CircleAlert aria-hidden className="mx-auto mb-3 size-8 text-rose-600" />
          <h1 className="text-xl font-bold">{error}</h1>
          {children && <p className="mt-2 text-sm leading-6 text-slate-600">{children}</p>}
        </>
      ) : (
        <p className="flex items-center justify-center gap-2 text-slate-600">
          <LoaderCircle aria-hidden className="size-5 text-blue-600 motion-safe:animate-spin" />Loading…
        </p>
      )}
    </div>
  );
}

export function RequestDetail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="mb-1 text-sm text-slate-600">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

export function ConfirmationAction({ confirmed, message, onConfirm, submitting, label }: {
  confirmed: string | false;
  message: string;
  onConfirm: () => void;
  submitting: boolean;
  label: string;
}) {
  if (confirmed) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 text-teal-900">
        <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-teal-700" />
        <div>
          <p className="font-semibold">{confirmed}</p>
          <p className="mt-0.5 text-sm">{message}</p>
        </div>
      </div>
    );
  }
  return (
    <Button onClick={onConfirm} disabled={submitting}
      className="h-auto min-h-12 w-full gap-2 rounded-xl bg-blue-600 py-3 text-base font-semibold whitespace-normal hover:bg-blue-700">
      {submitting ? <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" /> : <Check aria-hidden className="size-5" />}
      {submitting ? "Submitting…" : label}
    </Button>
  );
}
