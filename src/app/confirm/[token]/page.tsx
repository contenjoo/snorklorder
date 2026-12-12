"use client";

import { useEffect, useState } from "react";
import { Check, CircleCheck, Copy, LoaderCircle } from "lucide-react";
import { ReviewPage, ReviewStatus } from "@/app/confirm/_components/review";
import { useParams } from "next/navigation";
import { SUBJECT_EN, copyEmails as copyEmailsTo } from "@/lib/ui-format";

interface Teacher {
  id: number;
  name: string;
  email: string;
  subject: string | null;
  status: string;
  schoolName: string;
  schoolNameEn: string | null;
  schoolTeam: string | null;
}

interface Stats {
  totalSchools: number;
  pending: number;
  sent: number;
  upgraded: number;
}

interface BatchData {
  batch: { id: number; status: string; createdAt: string; confirmedAt: string | null };
  teachers: Teacher[];
  newTeachers: Teacher[];
  confirmedIds: number[];
  stats: Stats;
}

export default function ConfirmPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<BatchData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmedCount, setConfirmedCount] = useState<number | null>(null);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    fetch(`/api/confirm/${token}`)
      .then((response) => response.json())
      .then((result) => {
        if (result.error) {
          setError(result.error);
          return;
        }

        setData(result);
        if (result.confirmedIds?.length) {
          setSelected(new Set(result.confirmedIds));
        }
        if (result.batch.status === "confirmed") {
          setConfirmedCount(new Set(result.confirmedIds).size);
        }
      })
      .catch(() => setError("Failed to load"))
      .finally(() => setLoading(false));
  }, [token]);

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const copyEmails = (emails: string[], label: string) => {
    copyEmailsTo(emails, label, setCopied);
  };

  const copyAllEmails = () => {
    if (!data) return;
    const all = [...data.teachers, ...(data.newTeachers || [])];
    const emails = all.map((t) => t.email);
    copyEmails(emails, `${emails.length} emails copied`);
  };

  const copySchoolEmails = (teachers: Teacher[]) => {
    const emails = teachers.map((t) => t.email);
    copyEmails(emails, `${emails.length} emails copied`);
  };

  const selectAll = () => {
    if (!data) return;
    const all = [...data.teachers, ...(data.newTeachers || [])];
    if (selected.size === all.length) {
      setSelected(new Set());
      return;
    }
    setSelected(new Set(all.map((teacher) => teacher.id)));
  };

  const handleSubmit = async () => {
    if (selected.size === 0 || submitting) return;
    setSubmitError("");
    setSubmitting(true);
    try {
      const response = await fetch(`/api/confirm/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmedTeacherIds: Array.from(selected) }),
      });
      const result = await response.json();
      if (response.ok && result.success && Number.isSafeInteger(result.count) && result.count >= 0) {
        setConfirmedCount(result.count);
      } else {
        setSubmitError(result.error || "Failed to confirm. Please try again.");
      }
    } catch {
      setSubmitError("Failed to confirm. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <ReviewPage><ReviewStatus /></ReviewPage>;
  if (error || !data) return (
    <ReviewPage>
      <ReviewStatus error={error === "Failed to load" ? "Failed to load" : "Invalid link"}>
        {error === "Failed to load" ? "Please check your connection and refresh the page." : "This confirmation link is invalid or has expired."}
      </ReviewStatus>
    </ReviewPage>
  );

  const batchTeacherIds = new Set(data.teachers.map((t) => t.id));
  const allTeachers = [...data.teachers, ...(data.newTeachers || [])];

  const bySchool = new Map<string, { nameEn: string | null; team: string | null; teachers: (Teacher & { isNew?: boolean })[] }>();
  for (const teacher of allTeachers) {
    const key = teacher.schoolName;
    if (!bySchool.has(key)) bySchool.set(key, { nameEn: teacher.schoolNameEn, team: teacher.schoolTeam, teachers: [] });
    bySchool.get(key)!.teachers.push({ ...teacher, isNew: !batchTeacherIds.has(teacher.id) });
  }

  if (confirmedCount !== null && confirmedCount !== selected.size) {
    return (
      <ReviewPage>
        <ReviewStatus error={`${confirmedCount} of ${selected.size} upgrades confirmed`}>
          <button className="min-h-11 font-semibold text-blue-700 underline" onClick={() => window.location.reload()}>
            Refresh batch status
          </button>
        </ReviewStatus>
      </ReviewPage>
    );
  }

  if (confirmedCount !== null) {
    return (
      <ReviewPage>
        <div role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
          <CircleCheck aria-hidden className="mx-auto mb-4 size-10 text-teal-700" />
          <h1 className="text-2xl font-bold">Upgrades confirmed</h1>
          <p className="mt-2">{confirmedCount} {confirmedCount === 1 ? "teacher" : "teachers"} marked as upgraded.</p>
          <p className="mt-2 text-sm text-slate-600">Thank you, Jon! You can close this page.</p>
        </div>
      </ReviewPage>
    );
  }

  const stats = data.stats;
  const summary = [
    { label: "Schools", count: stats.totalSchools, color: "text-ink" },
    { label: "Pending", count: stats.pending, color: "text-amber-700" },
    { label: "Sent", count: stats.sent, color: "text-blue-700" },
    { label: "Upgraded", count: stats.upgraded, color: "text-teal-700" },
  ];

  return (
    <ReviewPage size="batch">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Teacher upgrades</h1>
          <p className="text-sm text-slate-600">
            Sent on {new Date(data.batch.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}
          </p>
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Hi Jon! Select the teachers you&apos;ve upgraded, then confirm your selection.
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 min-[400px]:grid-cols-4 sm:gap-6">
          {summary.map(({ label, count, color }) => (
            <div key={label}>
              <dt className="text-xs font-medium text-slate-600 sm:text-sm">{label}</dt>
              <dd className={`mt-1 text-2xl font-bold tabular-nums ${color}`}>{count}</dd>
            </div>
          ))}
        </dl>
      </header>

      {allTeachers.length === 0 ? (
        <p className="py-10 text-center text-slate-600">There are no teachers in this batch.</p>
      ) : (
        <div className="my-2 flex flex-wrap items-center justify-between gap-x-3">
          <button
            onClick={selectAll}
            disabled={submitting}
            className="min-h-11 rounded-lg px-1 text-sm font-semibold text-blue-700 hover:underline"
          >
            {selected.size === allTeachers.length ? "Deselect All" : "Select All"}
          </button>
          <button
            onClick={copyAllEmails}
            className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-medium text-slate-700 hover:text-blue-700"
          >
            <Copy aria-hidden className="size-4" /> Copy All Emails
          </button>
        </div>
      )}

      {Array.from(bySchool.entries()).map(([schoolName, { nameEn, team, teachers: schoolTeachers }]) => (
        <section key={schoolName} className="mb-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-blue-700">{team?.includes("개별") ? "Teacher Upgrade" : "School Upgrade"}</p>
              <h2 className="mt-0.5 font-semibold">
                {nameEn || schoolName} <span className="text-slate-600">({schoolTeachers.length})</span>
              </h2>
              {nameEn && nameEn !== schoolName && <p lang="ko" className="text-sm text-slate-600">{schoolName}</p>}
            </div>
            <button
              onClick={() => copySchoolEmails(schoolTeachers)}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:border-blue-300 hover:text-blue-700 sm:px-3"
              aria-label={`Copy emails for ${nameEn || schoolName}`}
              title="Copy emails"
            >
              <Copy aria-hidden className="size-4" /><span className="hidden sm:inline">Copy emails</span>
            </button>
          </header>
          <div className="divide-y divide-slate-100">
            {schoolTeachers.map((teacher) => (
              <label
                key={teacher.id}
                className="flex cursor-pointer items-start gap-3 px-4 py-4 transition-colors hover:bg-slate-50 has-checked:bg-blue-50 sm:px-6"
              >
                <input
                  type="checkbox"
                  checked={selected.has(teacher.id)}
                  onChange={() => toggle(teacher.id)}
                  disabled={submitting}
                  className="mt-0.5 size-5 shrink-0 scroll-mb-36 accent-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{teacher.email}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
                    {teacher.name && teacher.name !== teacher.email.split("@")[0] && <span>{teacher.name}</span>}
                    {teacher.subject && <span>{SUBJECT_EN[teacher.subject] || teacher.subject}</span>}
                    {teacher.isNew && <span className="rounded bg-teal-50 px-1.5 py-0.5 text-xs font-semibold text-teal-800">New</span>}
                    <span className={`rounded-md px-2 py-0.5 text-xs font-semibold capitalize sm:ml-auto ${
                      teacher.status === "upgraded"
                        ? "bg-teal-50 text-teal-800"
                        : teacher.status === "sent"
                        ? "bg-blue-100 text-blue-800"
                        : "bg-amber-50 text-amber-800"
                    }`}>
                      {teacher.status}
                    </span>
                  </div>
                </div>
              </label>
            ))}
          </div>
        </section>
      ))}

      {allTeachers.length > 0 && (
        <div className="sticky bottom-0 z-10 -mx-4 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:bottom-4 sm:mx-0 sm:rounded-2xl sm:border sm:shadow-md">
          {submitError && <p role="alert" className="mb-2 text-sm font-medium text-rose-700">{submitError}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm font-semibold tabular-nums">{selected.size} / {allTeachers.length} selected</p>
            <button
              onClick={handleSubmit}
              disabled={selected.size === 0 || submitting}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600 sm:w-auto"
            >
              {submitting ? <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" /> : <Check aria-hidden className="size-5" />}
              {submitting ? "Confirming…" : `Confirm ${selected.size} Upgrade${selected.size !== 1 ? "s" : ""}`}
            </button>
          </div>
        </div>
      )}

      {copied && (
        <div role="status" className="pointer-events-none fixed top-6 left-1/2 z-50 flex w-max max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-medium text-white shadow-lg">
          <CircleCheck aria-hidden className="size-4" /> {copied}
        </div>
      )}
    </ReviewPage>
  );
}
