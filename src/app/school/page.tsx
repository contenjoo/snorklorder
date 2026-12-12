"use client";

import { useRouter } from "next/navigation";
import { Check, ChevronDown, Copy, Link2, LoaderCircle, Search, Trash2, UserPlus } from "lucide-react";
import { SnorklBrand } from "@/components/snorkl-brand";
import { STATUS_CHIP, STATUS_LABEL } from "@/lib/status";
import { useCallback, useEffect, useState } from "react";
import { UPGRADE_EMAIL_NOTICE, useRegistrationEmailConfirmation } from "@/components/registration-email-confirmation";
import { isValidEmail } from "@/lib/email-list";
import { schoolJoinUrl } from "@/lib/school-link";

type Teacher = {
  id: number;
  schoolId: number;
  name: string;
  email: string;
  subject: string | null;
  status: string;
  verificationStatus: string;
  emailVerifiedAt: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  rejectedReason: string | null;
  escalatedAt: string | null;
  createdAt: string;
};

type AccountRequest = {
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  emails: string | null;
  status: string;
  quantity: number | null;
  type: string | null;
  createdAt: string;
};

type Summary = {
  school: {
    id: number;
    name: string;
    nameEn: string | null;
    code: string;
    team: string | null;
    domain: string | null;
    allowedDomains: string | null;
  };
  teachers: Teacher[];
  counts: {
    total: number;
    unverified: number;
    emailVerified: number;
    approved: number;
    rejected: number;
    pending: number;
    sent: number;
    upgraded: number;
  };
  queue: Teacher[];
  accountRequests: AccountRequest[];
};

function fmtDate(s: string | null) {
  if (!s) return "-";
  const d = new Date(s);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

const requestTypeLabels: Record<string, string> = {
  upgrade: "업그레이드", extension: "기간 연장", email_change: "이메일 변경", type_change: "유형 변경",
};

const schoolLabels: Record<string, string> = {
  ...STATUS_LABEL,
  email_verified: "승인 대기",
  unverified: "인증 대기",
  pending: "처리 대기",
  upgraded: "업그레이드 완료",
};

function StatusBadge({ value }: { value: string }) {
  const color = value === "email_verified" ? "bg-amber-50 text-amber-800"
    : STATUS_CHIP[value] ?? "bg-slate-100 text-slate-700";
  return (
    <span className={`inline-block rounded-md px-2 py-1 text-xs font-semibold ${color}`}>
      {schoolLabels[value] ?? value}
    </span>
  );
}

const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs";
const field = "w-full rounded-lg border border-slate-300 bg-white text-base text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 sm:text-sm";
const empty = "px-4 py-8 text-center text-sm text-slate-600";
const heading = "text-lg font-bold tracking-tight text-ink";

export default function SchoolDashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [addInput, setAddInput] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addMsg, setAddMsg] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [search, setSearch] = useState("");
  const { confirmEmails, confirmationDialog } = useRegistrationEmailConfirmation();

  const load = useCallback((signal?: AbortSignal) => {
    return fetch("/api/school/summary", { signal })
      .then(async (res) => {
        if (signal?.aborted) return;
        if (res.status === 401) {
          router.replace("/school/login");
          return;
        }
        if (!res.ok) throw new Error("School summary unavailable");
        const json = (await res.json()) as Summary;
        if (signal?.aborted) return;
        if (!json?.school || !json.counts || !Array.isArray(json.queue) || !Array.isArray(json.teachers) || !Array.isArray(json.accountRequests)) {
          throw new Error("Invalid school summary");
        }
        setData(json);
        setLoadError(false);
        setLoading(false);
      })
      .catch(() => {
        if (signal?.aborted) return;
        setLoadError(true);
        setLoading(false);
      });
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const addTeachers = useCallback(async () => {
    const emails = [...new Set(addInput.split(/[\n,;]+/)
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean))];
    const invalid = emails.findIndex((email) => email.length > 254 || !isValidEmail(email));
    if (invalid !== -1) {
      setAddMsg(`이메일 형식을 확인해 주세요. 잘못된 주소는 ${emails[invalid].slice(0, 45)}${emails[invalid].length > 45 ? "…" : ""}입니다.`);
      return;
    }
    if (!emails.length || emails.length > 200) {
      setAddMsg("유효한 이메일을 1개에서 200개까지 입력해 주세요.");
      return;
    }
    if (!(await confirmEmails(emails))) return;
    setActionError("");
    setAddBusy(true);
    setAddMsg(null);
    try {
      const res = await fetch("/api/school/teachers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emails }),
      });
      if (res.status === 401) {
        router.replace("/school/login");
        return;
      }
      if (!res.ok) {
        let msg = "추가에 실패했습니다";
        try {
          const err = (await res.json()) as { error?: string };
          if (err?.error) msg = err.error;
        } catch {
          /* ignore parse error */
        }
        setAddMsg(msg);
        return;
      }
      const json = (await res.json()) as {
        success: boolean;
        added: number;
        duplicates: number;
      };
      if (!json?.success || !Number.isInteger(json.added) || !Number.isInteger(json.duplicates)) {
        throw new Error("Invalid add result");
      }
      setAddInput("");
      setAddMsg(
        `${json.added}명 추가됨${
          json.duplicates ? `, ${json.duplicates}명 중복 제외` : ""
        }`
      );
      await load();
    } catch {
      setAddMsg("추가 결과를 확인하지 못했습니다. 다시 등록하기 전에 최신 교사 목록을 확인해 주세요.");
      await load();
    } finally {
      setAddBusy(false);
    }
  }, [addInput, confirmEmails, load, router]);

  async function updateTeacher(id: number, action: "approve" | "reject" | "delete", reason?: string) {
    const label = { approve: "승인", reject: "거절", delete: "삭제" }[action];
    setActionError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/school/teachers/${id}`, action === "delete"
        ? { method: "DELETE" }
        : {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(action === "reject" ? { action, reason } : { action }),
          });
      if (res.status === 401) {
        router.replace("/school/login");
        return;
      }
      if (res.status === 404 || res.status === 409) {
        setActionError(`교사 정보가 변경되어 ${label}할 수 없습니다. 최신 목록을 확인해 주세요.`);
      } else if (!res.ok) {
        setActionError(`${label}하지 못했습니다. 잠시 후 다시 시도해 주세요.`);
        return;
      } else if ((await res.json())?.ok !== true) {
        throw new Error("Invalid update result");
      }
      await load();
    } catch {
      setActionError(`${label} 결과를 확인하지 못했습니다. 최신 목록을 확인해 주세요.`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function act(id: number, action: "approve" | "reject") {
    const reason = action === "reject" ? window.prompt("거절 사유 (선택)") : undefined;
    if (reason === null) return;
    return updateTeacher(id, action, reason);
  }

  function removeTeacher(t: Teacher) {
    const message =
      t.status === "upgraded"
        ? "이미 업그레이드된 계정입니다. 목록에서 삭제해도 Snorkl 계정은 유지됩니다. 삭제할까요?"
        : "삭제할까요?";
    if (!window.confirm(message)) return;
    return updateTeacher(t.id, "delete");
  }

  if (loading) {
    return (
      <div role="status" className="flex min-h-screen items-center justify-center gap-2 bg-canvas text-slate-600">
        <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" /> 학교 정보를 불러오는 중입니다.
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <main className="grid min-h-dvh place-items-center bg-canvas px-4">
        <div role="alert" className={`${panel} p-6 text-center`}>
          <h1 className="font-bold">학교 정보를 불러오지 못했습니다.</h1>
          {data && <p className="mt-2 text-sm text-slate-600">변경한 내용은 목록을 다시 불러온 뒤 확인해 주세요.</p>}
          <button type="button" onClick={() => { setLoading(true); void load(); }}
            className="mt-4 min-h-11 rounded-lg bg-primary px-5 font-semibold text-white">다시 불러오기</button>
        </div>
      </main>
    );
  }

  const { school, counts, queue, teachers, accountRequests } = data;
  const query = search.trim().toLowerCase();
  const filteredTeachers = query
    ? teachers.filter(
        (t) =>
          t.name.toLowerCase().includes(query) ||
          t.email.toLowerCase().includes(query) ||
          (t.subject ?? "").toLowerCase().includes(query)
      )
    : teachers;
  const cards = [
    { label: "전체 교사", value: counts.total, accent: "text-ink" },
    { label: "인증 대기", value: counts.unverified, accent: "text-slate-700" },
    { label: "승인 대기", value: counts.emailVerified, accent: "text-amber-700" },
    { label: "승인", value: counts.approved, accent: "text-teal-700" },
    { label: "거절", value: counts.rejected, accent: "text-slate-700" },
    { label: "업그레이드", value: counts.upgraded, accent: "text-blue-700" },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink break-keep [overflow-wrap:anywhere]">
      {confirmationDialog}
      {actionError && (
        <div role="alert" className="fixed right-4 bottom-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-xl border border-red-200 bg-red-50 py-1 pr-1 pl-4 text-sm font-medium text-red-800 shadow-lg">
          {actionError}
          <button onClick={() => setActionError("")} className="min-h-11 shrink-0 rounded-lg px-3 font-semibold">닫기</button>
        </div>
      )}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center gap-4 px-4 sm:min-h-[76px] sm:px-6">
          <SnorklBrand />
          <span className="border-l border-slate-200 pl-4 text-sm font-semibold text-slate-600">학교 관리자</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{school.name}</h1>
            {school.nameEn && <p className="mt-1 text-sm text-slate-600" lang="en">{school.nameEn}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {school.team && <span className="mr-1 font-semibold">{school.team}</span>}
            <span>학교 코드</span>
            <code className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-ink">{school.code}</code>
          </div>
        </div>

        <dl aria-label="교사 등록 현황" className={`${panel} grid grid-cols-3 gap-y-4 py-4 text-center sm:grid-cols-6 sm:py-5`}>
          {cards.map((c) => (
            <div key={c.label} className="border-slate-200 max-sm:[&:not(:nth-child(3n+1))]:border-l sm:not-first:border-l">
              <dt className="text-xs font-medium text-slate-600 sm:text-sm">{c.label}</dt>
              <dd className={`mt-1 text-2xl font-bold tabular-nums sm:text-3xl ${c.accent}`}>{c.value}</dd>
            </div>
          ))}
        </dl>

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr]">
          <section className={panel} aria-labelledby="pending-title">
            <h2 id="pending-title" className={`${heading} flex items-center gap-2 border-b border-slate-100 px-4 py-4 sm:px-5`}>
              승인 대기
              <span className={`rounded-md px-2 py-0.5 text-sm tabular-nums ${queue.length ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{queue.length}명</span>
            </h2>
            {queue.length === 0 ? (
              <p className={empty}>승인을 기다리는 교사가 없습니다.</p>
            ) : (
              <ul className="max-h-[min(28rem,70dvh)] divide-y divide-slate-100 overflow-y-auto">
                {queue.map((t) => (
                  <li key={t.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{t.email}</p>
                      <p className="mt-1 text-sm text-slate-600">{[t.name, t.subject, fmtDate(t.createdAt) + " 등록"].filter(Boolean).join(" · ")}</p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        disabled={busy || addBusy}
                        onClick={() => act(t.id, "approve")}
                        aria-label={`${t.email} 승인`}
                        className="min-h-11 flex-1 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:min-h-10"
                      >
                        승인
                      </button>
                      <button
                        disabled={busy || addBusy}
                        onClick={() => act(t.id, "reject")}
                        aria-label={`${t.email} 거절`}
                        className="min-h-11 flex-1 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 sm:min-h-10"
                      >
                        거절
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <aside aria-label="교사 등록" className="min-w-0 space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <section className={`${panel} p-4 sm:p-5`}>
              <h2 className={`${heading} flex items-center gap-2`}>
                <Link2 className="size-5 text-blue-600" aria-hidden="true" /> 교사 등록 링크
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">이 링크를 공유하면 선생님이 학교 코드를 입력하지 않고 등록할 수 있습니다.</p>
              <div className="mt-3 flex flex-col gap-3">
                <code className="select-all rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{schoolJoinUrl(school.code)}</code>
                <button
                  type="button"
                  onClick={async () => {
                    setCopyError(false);
                    try {
                      await navigator.clipboard.writeText(schoolJoinUrl(school.code));
                      setLinkCopied(true);
                      setTimeout(() => setLinkCopied(false), 2000);
                    } catch {
                      setLinkCopied(false);
                      setCopyError(true);
                    }
                  }}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-white hover:bg-blue-700"
                  aria-live="polite"
                >
                  {linkCopied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
                  {linkCopied ? "복사됨" : "링크 복사"}
                </button>
                {copyError && <p role="alert" className="text-sm text-red-700">위 링크를 선택해 직접 복사해 주세요.</p>}
              </div>
            </section>

            <details className={`${panel} group`}>
              <summary className={`${heading} flex cursor-pointer list-none items-center gap-2 rounded-2xl p-4 hover:bg-slate-50 sm:p-5 [&::-webkit-details-marker]:hidden`}>
                <UserPlus aria-hidden="true" className="size-5 text-blue-600" /> 교사 일괄 추가
                <ChevronDown className="ml-auto size-5 text-slate-500 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="px-4 pb-4 sm:px-5 sm:pb-5">
                <p id="add-info" className="mb-4 text-sm leading-relaxed text-slate-600">
                  관리자가 직접 추가한 교사는 바로 승인됩니다. 이메일은 줄바꿈이나 쉼표로 구분해 주세요.
                </p>
                <label htmlFor="teacher-emails" className="text-sm font-semibold">교사 이메일 <span className="font-normal text-slate-600">(최대 200명)</span></label>
                <textarea
                  id="teacher-emails"
                  aria-describedby="add-info"
                  value={addInput}
                  disabled={addBusy}
                  onChange={(e) => { setAddInput(e.target.value); setAddMsg(null); }}
                  placeholder="teacher@school.kr"
                  rows={4}
                  className={`${field} mt-1.5 p-3`}
                />
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{UPGRADE_EMAIL_NOTICE}</p>
                <button
                  onClick={addTeachers}
                  disabled={busy || addBusy || addInput.trim().length === 0}
                  className="mt-4 min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {addBusy ? "추가 중..." : "이메일 확인 후 추가"}
                </button>
                {addMsg && <p role="status" className="mt-3 text-sm font-medium text-slate-700">{addMsg}</p>}
              </div>
            </details>
          </aside>

          <div className="min-w-0 space-y-5">
            <section className={panel} aria-labelledby="teachers-title">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:px-5">
                <h2 id="teachers-title" className={`${heading} flex items-center gap-2`}>
                  전체 교사
                  <span aria-live="polite" className="text-sm font-medium text-slate-600">{query ? `${filteredTeachers.length}건 일치` : `${teachers.length}명`}</span>
                </h2>
                <label className="relative w-full sm:w-60">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label="이름·이메일·과목 검색"
                    placeholder="이름·이메일·과목 검색"
                    className={`${field} min-h-11 pr-3 pl-9 sm:min-h-10`}
                  />
                </label>
              </div>
              {teachers.length === 0 ? (
                <p className={empty}>등록된 교사가 없습니다.</p>
              ) : filteredTeachers.length === 0 ? (
                <p className={empty}>검색 결과가 없습니다.</p>
              ) : (
                <ul className="max-h-[min(32rem,70dvh)] divide-y divide-slate-100 overflow-y-auto">
                  {filteredTeachers.map((t) => (
                    <li key={t.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[1fr_auto_auto] sm:px-5">
                      <div className="min-w-0 text-sm">
                        <p className="font-semibold">{t.email}</p>
                        <p className="mt-1 text-slate-600">{[t.name, t.subject].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-sm:col-span-2">
                        <span><span className="sr-only">인증 상태 </span><StatusBadge value={t.verificationStatus} /></span>
                        <span><span className="sr-only">처리 상태 </span><StatusBadge value={t.status} /></span>
                      </div>
                      <button
                        disabled={busy || addBusy}
                        onClick={() => removeTeacher(t)}
                        title="삭제"
                        aria-label={`${t.email} 삭제`}
                        className="grid size-11 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 max-sm:col-start-2 max-sm:row-start-1"
                      >
                        <Trash2 aria-hidden="true" className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={panel}>
              <h2 className={`${heading} border-b border-slate-100 px-4 py-4 sm:px-5`}>공동구매 정산 현황</h2>
              {accountRequests.length === 0 ? (
                <p className={empty}>공동구매 내역이 없습니다.</p>
              ) : (
                <table className="w-full table-fixed text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      <th scope="col" className="w-[30%] py-3 pl-4 font-medium sm:pl-5">상태</th>
                      <th scope="col" className="w-[15%] py-3 font-medium">수량</th>
                      <th scope="col" className="py-3 font-medium">유형</th>
                      <th scope="col" className="w-[30%] py-3 pr-4 text-right font-medium sm:pr-5">생성일</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {accountRequests.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pl-4 sm:pl-5"><StatusBadge value={r.status} /></td>
                        <td className="py-3 tabular-nums">{r.quantity ?? "-"}</td>
                        <td className="py-3">{r.type ? requestTypeLabels[r.type] ?? r.type : "-"}</td>
                        <td className="py-3 pr-4 text-right tabular-nums sm:pr-5">{fmtDate(r.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
