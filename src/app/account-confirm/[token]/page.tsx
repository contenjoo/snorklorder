"use client";

import { AccountHistoryNotice } from "@/components/account-history-notice";
import type { AccountHistory } from "@/lib/account-history";
import { use, useEffect, useState } from "react";
import { ConfirmationAction, RequestDetail, ReviewPage, ReviewStatus } from "@/app/confirm/_components/review";
import { isProcessingConfirmed } from "@/lib/account-processing";
import { confirmActionLabel, termLabel } from "@/lib/account-email-template";

interface AccountRequest {
  history?: AccountHistory[];
  id: number;
  applicantType: string;
  type: string;
  schoolName: string;
  schoolNameEn: string | null;
  emails: string;
  accountType: string | null;
  quantity: number | null;
  oldEmail: string | null;
  fromType: string | null;
  extensionDate: string | null;
  termYears: number | null;
  status: string;
  confirmedAt: string | null;
  channel: string;
  teacherName: string | null;
  subject: string | null;
}

const TYPE_LABELS: Record<string, string> = {
  upgrade: "Account Upgrade",
  email_change: "Email Change",
  type_change: "Account Type Change",
  extension: "Account Extension",
};

interface SiblingRequest {
  history?: AccountHistory[];
  id: number;
  type: string;
  applicantType: string;
  emails: string;
  accountType: string | null;
  quantity: number | null;
  status: string;
  createdAt: string;
  teacherName: string | null;
  subject: string | null;
}

export default function AccountConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [req, setReq] = useState<AccountRequest | null>(null);
  const [siblings, setSiblings] = useState<SiblingRequest[]>([]);
  const [includeSiblings, setIncludeSiblings] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch(`/api/account-confirm/${token}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) setError(data.error);
        else {
          setReq(data.request);
          setSiblings(data.siblings || []);
          setIncludeSiblings(new Set());
        }
      })
      .catch(() => setError("Failed to load request"))
      .finally(() => setLoading(false));
  }, [token]);

  async function confirm() {
    if (!req || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/account-confirm/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alsoConfirmIds: Array.from(includeSiblings) }),
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.processedIds)) {
        const processed = new Set(data.processedIds);
        const requested = [req.id, ...includeSiblings];
        const missing = requested.filter((id) => !processed.has(id));
        if (missing.length) {
          setError(`${requested.length - missing.length} of ${requested.length} confirmed. Check the status of ${missing.map((id) => "#" + id).join(", ")}.`);
          return;
        }
        setDone(true);
        setReq({ ...req, confirmedAt: new Date().toISOString() });
      } else {
        setError(data.error || "Failed to confirm");
      }
    } catch {
      setError("Network error");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <ReviewPage><ReviewStatus /></ReviewPage>;
  if (error || !req) return (
    <ReviewPage>
      <ReviewStatus error={error || "Request unavailable"}>
        {req ? (
          <button className="min-h-11 font-semibold text-blue-700 underline" onClick={() => window.location.reload()}>
            Refresh request status
          </button>
        ) : "Please reopen the latest confirmation link to check the request."}
      </ReviewStatus>
    </ReviewPage>
  );

  const alreadyConfirmed = isProcessingConfirmed(req);
  const emails = req.emails.split(/[,;\n]+/).map((e) => e.trim()).filter(Boolean);
  const displayName = req.schoolNameEn || req.schoolName;
  const schoolRenewal = req.type === "extension" && req.accountType === "school";

  return (
    <ReviewPage>
      <article className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <header>
          <p className="mb-1 text-sm font-medium text-blue-700">
            {req.applicantType === "individual" ? "Individual" : "School"} request #{req.id}
          </p>
          <h1 className="text-2xl font-bold tracking-tight">{displayName}</h1>
          {req.schoolNameEn && req.schoolName !== req.schoolNameEn && (
            <p lang="ko" className="mt-1 text-sm text-slate-600">{req.schoolName}</p>
          )}
        </header>

        <dl className="grid gap-4 border-y border-slate-200 py-5 text-[15px] sm:grid-cols-2">
          <RequestDetail label="Request">
            {schoolRenewal ? "School-wide Extension" : TYPE_LABELS[req.type] || req.type}
          </RequestDetail>
          {(req.type === "upgrade" || req.type === "extension") && (
            <>
              <RequestDetail label="Account type">
                {req.accountType === "school" ? "School-wide license" : req.accountType}
              </RequestDetail>
              <RequestDetail label="Quantity">{req.quantity || 1}</RequestDetail>
            </>
          )}
          {req.type === "extension" && (
            <RequestDetail label="License term">{termLabel(req.termYears)}</RequestDetail>
          )}
          {req.type === "extension" && req.extensionDate && (
            <RequestDetail label="Extend until">{req.extensionDate}</RequestDetail>
          )}
          {req.type === "email_change" && req.oldEmail && (
            <RequestDetail label="Old email">{req.oldEmail}</RequestDetail>
          )}
        </dl>

        <section>
          <h2 id="email-heading" className="mb-2 font-semibold">
            {schoolRenewal ? "School identification accounts" : req.type === "email_change" ? "New email" : "Email addresses"} ({emails.length})
          </h2>
          <ul
            aria-labelledby="email-heading"
            tabIndex={emails.length > 4 ? 0 : undefined}
            className="max-h-52 divide-y divide-slate-200 overflow-y-auto rounded-xl bg-slate-50 px-4 text-[15px]"
          >
            {emails.map((e, i) => <li key={i} className="py-2.5">{e}</li>)}
          </ul>
          <AccountHistoryNotice items={req.history} language="en" />
          {schoolRenewal && (
            <p className="mt-2 text-sm leading-6 text-slate-600">Use these accounts to identify the existing license. Renew it for the whole school, including all current teachers.</p>
          )}
        </section>

        {req.channel === "partner" && (
          <section className="rounded-xl bg-blue-50 p-4 text-sm leading-6 text-blue-950">
            <h2 className="font-semibold">Sales partner request</h2>
            <p>Teacher: {req.teacherName || "—"}</p>
            <p>Subject: {req.subject || "—"}</p>
          </section>
        )}

        {siblings.length > 0 && !done && !alreadyConfirmed && (
          <fieldset disabled={submitting} className="min-w-0">
            <legend className="font-semibold">{siblings.length} other pending request{siblings.length === 1 ? "" : "s"} for {displayName}</legend>
            <p className="mt-1 mb-3 text-sm leading-6 text-slate-600">Select only requests whose accounts have all been processed. Billing status is preserved.</p>
            <div className="space-y-2">
              {siblings.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm hover:border-blue-300 has-checked:border-blue-500 has-checked:bg-blue-50">
                  <input
                    type="checkbox"
                    checked={includeSiblings.has(s.id)}
                    onChange={() => {
                      setIncludeSiblings((prev) => {
                        const next = new Set(prev);
                        if (next.has(s.id)) next.delete(s.id); else next.add(s.id);
                        return next;
                      });
                    }}
                    className="mt-0.5 size-5 shrink-0 accent-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-semibold">#{s.id} · {TYPE_LABELS[s.type] || s.type} · {s.applicantType === "individual" ? "Individual" : "School"} · {s.status}</p>
                    <p className="text-slate-700">{s.emails}</p>
                    <AccountHistoryNotice items={s.history} language="en" />
                    {req.channel === "partner" && <p className="text-slate-600">{s.teacherName || "—"} · {s.subject || "—"}</p>}
                  </div>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <ConfirmationAction
          confirmed={done ? "Confirmed — Thank you!" : alreadyConfirmed && `Already confirmed (${req.status})`}
          message="The admin dashboard has been updated."
          onConfirm={confirm}
          submitting={submitting}
          label={includeSiblings.size ? `Mark ${includeSiblings.size + 1} Requests as Done` : confirmActionLabel(req.type)}
        />
      </article>
    </ReviewPage>
  );
}
