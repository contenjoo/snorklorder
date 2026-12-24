"use client";

import { termLabel } from "@/lib/account-email-template";
import { Suspense, useEffect, useState } from "react";
import { CalendarDays, FileText, LockKeyhole } from "lucide-react";
import { ReviewPage, ReviewStatus } from "@/app/confirm/_components/review";
import { useSearchParams } from "next/navigation";

interface Item { requestId: number; schoolNameEn: string; requestType: string; accountType: string | null; quantity: number; extensionDate: string | null; termYears?: number; }
interface Cycle { id: number; code: string; status: string; periodStart: string; periodEnd: string; sentAt: string | null; invoiceNumber: string | null; paidAt: string | null; items: Item[]; }
interface Ledger { collecting: Cycle[]; awaiting: Cycle[]; issues: Cycle[]; recent: Cycle[]; }

const labels: Record<string, string> = {
  collecting: "Collecting", ready: "Ready for review", sending: "Sending", sent: "Waiting for invoice",
  send_unknown: "Delivery needs review", invoice_mismatch: "Invoice mismatch", payment_mismatch: "Payment mismatch",
  invoiced: "Invoiced", paid: "Paid", empty: "No requests",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Seoul" });
}

function what(item: Item) {
  const term = ` · ${termLabel(item.termYears)}`;
  if (item.requestType === "extension") return `Extend ${item.quantity} ${item.accountType || "account"}${item.quantity === 1 ? "" : "s"}${item.extensionDate ? ` to ${item.extensionDate}` : ""}${term}`;
  return `${item.requestType.replaceAll("_", " ")} · ${item.quantity} ${item.accountType || "account"}${item.quantity === 1 ? "" : "s"}${term}`;
}

const tones = {
  slate: "bg-slate-100 text-slate-700",
  amber: "bg-amber-50 text-amber-900",
  rose: "bg-rose-50 text-rose-800",
  green: "bg-teal-50 text-teal-800",
};

function CycleCard({ cycle, tone }: { cycle: Cycle; tone: keyof typeof tones }) {
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-4 sm:px-6">
        <h3 className="font-mono font-bold">{cycle.code}</h3>
        <span className={`rounded-md px-2 py-1 text-xs font-semibold ${tones[tone]}`}>{labels[cycle.status] || cycle.status}</span>
        <p className="flex items-center gap-1.5 text-sm text-slate-600 sm:ml-auto">
          <CalendarDays aria-hidden className="size-4 shrink-0" />
          {formatDate(cycle.periodStart)} – {formatDate(cycle.periodEnd)}
        </p>
      </header>
      {cycle.items.length === 0 ? (
        <p className="px-4 py-5 text-sm text-slate-600 sm:px-6">No requests in this cycle.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {cycle.items.map((item) => (
            <li key={item.requestId} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 px-4 py-3 text-sm sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:px-6">
              <span className="font-mono text-slate-600">#{item.requestId}</span>
              <div>
                <p className="font-semibold">{item.schoolNameEn}</p>
                <p className="mt-0.5 text-slate-600 first-letter:uppercase">{what(item)}</p>
              </div>
              <span className="hidden text-right font-medium text-slate-700 tabular-nums sm:block">Qty {item.quantity}</span>
            </li>
          ))}
        </ul>
      )}
      {(cycle.invoiceNumber || cycle.paidAt) && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-700 sm:px-6">
          {cycle.invoiceNumber && <><FileText aria-hidden className="size-4" />Invoice {cycle.invoiceNumber}</>}
          {cycle.paidAt && <span className="ml-auto font-medium text-teal-800">Paid {formatDate(cycle.paidAt)}</span>}
        </footer>
      )}
    </article>
  );
}

function Section({ title, cycles, tone, empty }: { title: string; cycles: Cycle[]; tone: keyof typeof tones; empty: string }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        {title} <span className="text-sm font-medium text-slate-600">({cycles.length})</span>
      </h2>
      {cycles.length ? cycles.map((cycle) => <CycleCard key={cycle.id} cycle={cycle} tone={tone} />) : (
        <p className="rounded-xl border border-dashed border-slate-300 px-4 py-4 text-sm text-slate-600">{empty}</p>
      )}
    </section>
  );
}

function InvoiceLedger() {
  const token = useSearchParams().get("k") ?? "";
  return <InvoiceDetails key={token} token={token} />;
}

function InvoiceDetails({ token }: { token: string }) {
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch(`/api/invoice?k=${encodeURIComponent(token)}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load the list.");
      if (!controller.signal.aborted) setLedger(data);
    }
    load().catch((reason) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Connection error. Please refresh.");
    });
    return () => controller.abort();
  }, [token]);
  if (error) return <ReviewStatus error={error}>Please use the link from the most recent invoice email.</ReviewStatus>;
  if (!ledger) return <ReviewStatus />;
  const waiting = ledger.awaiting.reduce((sum, cycle) => sum + cycle.items.length, 0);
  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Invoice cycles</h1>
          <p className="mt-2 text-sm text-slate-600">A read-only summary of the two billing cycles each month.</p>
        </div>
        <p className="flex items-center gap-3">
          <span className="text-4xl font-bold text-blue-700 tabular-nums">{waiting}</span>
          <span className="text-sm font-medium">{waiting === 1 ? "request" : "requests"} awaiting invoice</span>
        </p>
      </header>
      <Section title="Awaiting invoice" cycles={ledger.awaiting} tone="amber" empty="Nothing is waiting for an invoice." />
      {ledger.issues.length > 0 && <Section title="Needs review" cycles={ledger.issues} tone="rose" empty="No issues." />}
      <Section title="Current collection" cycles={ledger.collecting} tone="slate" empty="No active collection cycle." />
      <Section title="Recent cycles" cycles={ledger.recent} tone="green" empty="No completed cycles yet." />
      <footer className="flex gap-2 border-t border-slate-200 pt-4 text-sm leading-6 text-slate-600">
        <LockKeyhole aria-hidden className="mt-1 size-4 shrink-0" />
        This page shows school names and request summaries only. Teacher email addresses are private.
      </footer>
    </div>
  );
}

export default function InvoicePage() {
  return (
    <ReviewPage size="ledger">
      <Suspense fallback={<ReviewStatus />}><InvoiceLedger /></Suspense>
    </ReviewPage>
  );
}
