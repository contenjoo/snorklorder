"use client";

import { use, useEffect, useState } from "react";
import { ConfirmationAction, RequestDetail, ReviewPage, ReviewStatus } from "@/app/confirm/_components/review";

interface DomainRequest {
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  domain: string;
  team: string | null;
  status: string;
  confirmedAt: string | null;
}

export default function DomainConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [req, setReq] = useState<DomainRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch(`/api/domain-confirm/${token}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.error) setError(data.error);
        else setReq(data.request);
      })
      .catch(() => setError("Failed to load request"))
      .finally(() => setLoading(false));
  }, [token]);

  async function confirm() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/domain-confirm/${token}`, { method: "POST" });
      const data = await res.json();
      if (data.success) {
        setDone(true);
        if (req) setReq({ ...req, status: "done" });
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
        Please reopen the latest confirmation link to check the request.
      </ReviewStatus>
    </ReviewPage>
  );

  const alreadyDone = req.status === "done" || !!req.confirmedAt;
  const display = req.schoolNameEn || req.schoolName;

  return (
    <ReviewPage>
      <article className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <header>
          <p className="mb-1 text-sm font-medium text-blue-700">Paid domain request #{req.id}</p>
          <h1 className="text-2xl font-bold tracking-tight">@{req.domain}</h1>
        </header>

        <dl className="space-y-4 border-y border-slate-200 py-5">
          <RequestDetail label="School">
            {display}
            {req.schoolNameEn && req.schoolName !== req.schoolNameEn && (
              <span lang="ko" className="mt-1 block text-sm font-normal text-slate-600">{req.schoolName}</span>
            )}
          </RequestDetail>
          {req.team && <RequestDetail label="Team">{req.team}</RequestDetail>}
        </dl>

        <ConfirmationAction
          confirmed={done ? "Confirmed — Thank you!" : alreadyDone && "Already confirmed"}
          message="The domain confirmation has been recorded."
          onConfirm={confirm}
          submitting={submitting}
          label="Domain Enabled as Paid"
        />
      </article>
    </ReviewPage>
  );
}
