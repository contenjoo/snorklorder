"use client";

import { Search, UserRound, Download } from "lucide-react";

import { Suspense, useState, useMemo, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useSchoolData } from "@/lib/use-data";
import { compactSchoolName } from "@/lib/school-search";
import { schoolLevel, levelBadgeCls, type SchoolLevel } from "@/lib/school-level";
import { PageHeader, Spinner, StatDivider, EmptyState } from "@/components/admin/ui";
import { STATUS_DOT, STATUS_TEXT } from "@/lib/status";

interface Teacher {
  id: number;
  name: string;
  email: string;
  subject: string | null;
  status: string;
  createdAt: string;
  schoolId: number;
}

interface AccountRequest {
  id: number;
  type: string;
  schoolName: string;
  emails: string;
  status: string;
  notes: string | null;
  createdAt: string;
  externalSource: string | null;
  marketVoidState: string;
}

interface IndividualTeacher {
  email: string;
  schoolName: string;
  status: string;
  requestId: number;
}

// 라벨은 교사 문맥 유지, 색은 공용 팔레트(STATUS_DOT/TEXT) 사용
const statusLabel: Record<string, string> = {
  pending: "대기",
  sent: "발송",
  upgraded: "확정",
  individual: "개별",
  paid: "결제",
  draft: "임시",
  processed: "처리됨",
  invoiced: "청구됨",
};
const statusDot = STATUS_DOT;
const statusText = STATUS_TEXT;

export default function TeachersPage() {
  return <Suspense fallback={<Spinner />}><TeachersContent /></Suspense>;
}

function TeachersContent() {
  const searchParams = useSearchParams();
  const { schools, refresh: load } = useSchoolData();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterLevel, setFilterLevel] = useState<"all" | SchoolLevel>(() => {
    const level = searchParams.get("level");
    return level === "초" || level === "중" || level === "고" ? level : "all";
  });
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<"school" | "individual">("school");
  const [expandedSchool, setExpandedSchool] = useState<number | null>(null);
  const [accountRequests, setAccountRequests] = useState<AccountRequest[]>([]);

  useEffect(() => {
    fetch("/api/account-requests")
      .then((r) => r.json())
      .then((data) => setAccountRequests(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  const schoolQuery = compactSchoolName(search);
  const individualTeachers = useMemo(() => {
    const result: IndividualTeacher[] = [];
    for (const r of accountRequests) {
      if (r.externalSource === "market" && ["prepared", "voided"].includes(r.marketVoidState)) continue;
      const emails = r.emails.split(/[,;\n]+/).map((e) => e.trim()).filter((e) => e && e.includes("@"));
      for (const email of emails) {
        result.push({ email, schoolName: r.schoolName, status: r.status, requestId: r.id });
      }
    }
    return result;
  }, [accountRequests]);

  const individualBySchool = useMemo(() => {
    const grouped = new Map<string, IndividualTeacher[]>();
    let filtered = individualTeachers;
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter((t) => t.email.toLowerCase().includes(q) || compactSchoolName(t.schoolName).includes(schoolQuery));
    }
    for (const t of filtered) {
      if (!grouped.has(t.schoolName)) grouped.set(t.schoolName, []);
      grouped.get(t.schoolName)!.push(t);
    }
    return Array.from(grouped.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [individualTeachers, search, schoolQuery]);

  const filteredSchools = useMemo(() => {
    return schools
      .filter((s) => filterLevel === "all" || schoolLevel(s.name, s.nameEn) === filterLevel)
      .map((s) => {
        let teachers = s.teachers;
        if (filterStatus !== "all") teachers = teachers.filter((t) => t.status === filterStatus);
        if (search) {
          const q = search.toLowerCase();
          const schoolMatches = compactSchoolName(s.name).includes(schoolQuery) || compactSchoolName(s.nameEn).includes(schoolQuery);
          teachers = teachers.filter((t) =>
            t.name.toLowerCase().includes(q) || t.email.toLowerCase().includes(q) || schoolMatches ||
            (t.subject ?? "").toLowerCase().includes(q)
          );
        }
        return { ...s, teachers };
      })
      .filter((s) => s.teachers.length > 0)
      .sort((a, b) => b.teachers.length - a.teachers.length);
  }, [schools, search, schoolQuery, filterStatus, filterLevel]);

  // Stats
  const allTeachers = schools.flatMap(s => s.teachers);
  const totalCount = allTeachers.length;
  const indivCount = individualTeachers.length;
  const statusCounts = useMemo(() => {
    const c: Record<string, number> = {};
    allTeachers.forEach(t => { c[t.status] = (c[t.status] || 0) + 1; });
    return c;
  }, [allTeachers]);
  const levelCounts = useMemo(() => {
    const c: Record<SchoolLevel, number> = { 초: 0, 중: 0, 고: 0 };
    schools.forEach(s => { const lv = schoolLevel(s.name, s.nameEn); if (lv) c[lv] += s.teachers.length; });
    return c;
  }, [schools]);

  // Actions
  function toggleTeacher(id: number) {
    setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  function toggleSchool(school: { teachers: Teacher[] }) {
    const ids = school.teachers.map(t => t.id);
    const all = ids.every(id => selected.has(id));
    setSelected(prev => {
      const next = new Set(prev);
      ids.forEach(id => { if (all) next.delete(id); else next.add(id); });
      return next;
    });
  }
  async function sendSelected() {
    if (selected.size === 0) return;
    setSending(true); setMessage("");
    try {
      const res = await fetch("/api/send-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ teacherIds: Array.from(selected) }) });
      const data = await res.json();
      setMessage(data.success ? `${selected.size}명 Jon 화면에 등록` : "발송 실패");
      if (data.success) { setSelected(new Set()); load(); }
    } catch { setMessage("오류"); } finally { setSending(false); }
  }
  async function markStatus(status: string) {
    if (selected.size === 0) return;
    await fetch("/api/teachers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: Array.from(selected), status }) });
    setSelected(new Set()); load();
  }
  function downloadCSV() {
    const rows: string[] = [];
    for (const s of filteredSchools) for (const t of s.teachers) rows.push([s.name, s.nameEn || "", schoolLevel(s.name, s.nameEn) || "", s.team || "", "단체", t.email, t.subject || "", t.status].join(","));
    for (const t of individualTeachers) rows.push([t.schoolName, "", schoolLevel(t.schoolName) || "", "", "개별", t.email, "", t.status].join(","));
    const csv = ["학교,영문명,급,팀,유형,이메일,과목,상태", ...rows].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `snorkl-교사-${new Date().toISOString().split("T")[0]}.csv`; a.click();
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <PageHeader
        title="교사 관리"
        actions={
          <button onClick={downloadCSV} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white px-3 h-10 rounded-lg border hover:bg-slate-50 transition-colors whitespace-nowrap">
            <Download aria-hidden className="size-4" /> CSV 다운로드
          </button>
        }
      >
        <span><strong className="text-slate-900 text-sm">{totalCount + indivCount}</strong> 명</span>
        <StatDivider />
        <span className="text-emerald-600 font-medium">{statusCounts.upgraded || 0} 확정</span>
        {(statusCounts.pending || 0) > 0 && (
          <>
            <StatDivider />
            <span className="text-amber-600 font-medium">{statusCounts.pending} 대기</span>
          </>
        )}
        {indivCount > 0 && (
          <>
            <StatDivider />
            <span className="text-violet-600 font-medium">{indivCount} 개별</span>
          </>
        )}
        <span className="text-slate-200 hidden sm:inline">|</span>
        <span className="hidden sm:inline whitespace-nowrap">초 {levelCounts.초} · 중 {levelCounts.중} · 고 {levelCounts.고}</span>
      </PageHeader>

      <section aria-label="교사 검색 및 필터" className="space-y-3 rounded-2xl border bg-white p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-xl bg-slate-100 p-0.5 max-sm:w-full" role="group" aria-label="구매 구분">
            <button onClick={() => setTab("school")} aria-pressed={tab === "school"}
              className="min-h-9 flex-1 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-slate-600 aria-pressed:bg-ink aria-pressed:text-white">
              단체 {totalCount}
            </button>
            <button onClick={() => setTab("individual")} aria-pressed={tab === "individual"}
              className="min-h-9 flex-1 whitespace-nowrap rounded-lg px-4 text-[13px] font-semibold text-slate-600 aria-pressed:bg-ink aria-pressed:text-white">
              개별 {indivCount}
            </button>
          </div>
          <div className="relative min-w-0 flex-1 basis-56">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" />
            <input aria-label="이름, 이메일, 학교 검색" placeholder="이름, 이메일, 학교 검색"
              value={search} onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-lg border border-input bg-white pr-3 pl-9 text-sm focus-visible:ring-2 focus-visible:ring-blue-300" />
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1.5 border-t pt-3">
          <div role="group" aria-label="처리 상태" className="flex flex-wrap items-center gap-0.5">
            {[["all", "전체"], ["pending", "대기"], ["upgraded", "확정"], ["sent", "발송"], ["individual", "개별"]].map(([val, label]) => (
              <button key={val} onClick={() => setFilterStatus(val)} aria-pressed={filterStatus === val}
                className="min-h-9 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 aria-pressed:bg-blue-50 aria-pressed:text-blue-700">
                {label}
              </button>
            ))}
          </div>

          {tab === "school" && (
            <div role="group" aria-label="학교급" className="flex items-center gap-0.5">
              {(["all", "초", "중", "고"] as const).map((val) => (
                <button key={val} onClick={() => setFilterLevel(val)} aria-pressed={filterLevel === val}
                  className="min-h-9 min-w-9 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 aria-pressed:bg-blue-50 aria-pressed:text-blue-700">
                  {val === "all" ? "전 급" : val}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Selection bar */}
      {selected.size > 0 && (
        <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 bg-blue-600 text-white rounded-xl sticky top-16 z-10 shadow-lg flex-wrap">
          <span className="font-bold">{selected.size}</span>
          <span className="text-blue-200 text-xs">명 선택</span>
          <div className="h-4 w-px bg-blue-400 hidden sm:block" />
          <button onClick={sendSelected} disabled={sending}
            className="bg-white text-blue-700 px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-blue-50 disabled:opacity-50 transition-colors">
            {sending ? "발송중..." : "Jon 발송"}
          </button>
          <button onClick={() => markStatus("upgraded")}
            className="bg-emerald-500 text-white px-2.5 py-1 rounded-lg text-xs font-semibold hover:bg-emerald-600 transition-colors">
            확정 처리
          </button>
          <button onClick={() => markStatus("sent")} className="text-blue-200 hover:text-white text-xs px-1.5 py-1 hidden sm:inline">발송 처리</button>
          <button onClick={() => markStatus("pending")} className="text-blue-200 hover:text-white text-xs px-1.5 py-1 hidden sm:inline">대기 처리</button>
          <button onClick={() => setSelected(new Set())} className="ml-auto text-blue-200 hover:text-white text-xs">취소</button>
          {message && <span className="text-xs text-green-300 w-full sm:w-auto">{message}</span>}
        </div>
      )}

      {/* School teachers (grouped) */}
      {tab === "school" && (
        <div className="space-y-2">
          {filteredSchools.map((school) => {
            const allChecked = school.teachers.every(t => selected.has(t.id));
            const someChecked = school.teachers.some(t => selected.has(t.id));
            const pendingC = school.teachers.filter(t => t.status === "pending" || t.status === "sent").length;
            const conf = school.teachers.filter(t => t.status === "upgraded" || t.status === "individual").length;
            const isOpen = expandedSchool === school.id;

            return (
              <div key={school.id} className={`bg-white rounded-xl border overflow-hidden transition-all ${isOpen ? "ring-1 ring-blue-200" : ""}`}>
                {/* School header */}
                <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-1.5 hover:bg-slate-50/80 transition-colors">
                  <input type="checkbox" aria-label={`${school.name} 교사 전체 선택`} checked={allChecked}
                    ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    onChange={(e) => { e.stopPropagation(); toggleSchool(school); }}
                    onClick={(e) => e.stopPropagation()}
                    className="size-4 rounded shrink-0 accent-blue-600" />

                  <button type="button" aria-expanded={isOpen}
                    onClick={() => setExpandedSchool(isOpen ? null : school.id)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-left">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${pendingC > 0 ? "bg-amber-400" : "bg-emerald-400"}`} />

                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-ink [overflow-wrap:anywhere]">{school.name}</span>
                        {(() => { const lv = schoolLevel(school.name, school.nameEn); return lv ? (
                          <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded whitespace-nowrap ${levelBadgeCls[lv]}`}>{lv}</span>
                        ) : null; })()}
                        {school.nameEn && <span className="text-xs text-slate-500 hidden sm:inline truncate">{school.nameEn}</span>}
                        {school.team && !school.team.includes("개별") && (
                          <span className="text-[11px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded whitespace-nowrap">{school.team}</span>
                        )}
                        {pendingC > 0 && (
                          <span className="text-[11px] font-medium text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded whitespace-nowrap">{pendingC}명 대기</span>
                        )}
                      </span>
                    </span>

                    <span className="flex items-center gap-2 shrink-0">
                      {school.teachers.length > 0 && (
                        <span className="w-10 h-1 rounded-full bg-slate-100 overflow-hidden hidden sm:block">
                          {conf > 0 && <span className="block h-full rounded-full bg-teal-500" style={{ width: `${(conf / school.teachers.length) * 100}%` }} />}
                        </span>
                      )}
                      <span className="text-sm font-semibold text-slate-700 tabular-nums">{school.teachers.length}</span>
                    </span>

                    <svg className={`w-4 h-4 text-slate-500 transition-transform shrink-0 ${isOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                </div>

                {/* Teacher rows */}
                {isOpen && (
                  <div className="border-t divide-y divide-slate-50">
                    {school.teachers.map((t) => (
                      <label key={t.id}
                        className={`flex items-center gap-2 sm:gap-3 px-3 sm:px-4 pl-6 sm:pl-8 min-h-11 py-2 cursor-pointer transition-colors ${selected.has(t.id) ? "bg-blue-50/60" : "hover:bg-slate-50/60"}`}>
                        <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggleTeacher(t.id)} className="size-4 rounded shrink-0 accent-blue-600" />
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot[t.status] || "bg-slate-300"}`} />
                        <span className="text-xs text-slate-600 w-12 sm:w-16 truncate shrink-0">{t.name}</span>
                        <span className="text-xs text-slate-600 [overflow-wrap:anywhere] flex-1 min-w-0">{t.email}</span>
                        {t.subject && <span className="text-[11px] text-slate-500 hidden sm:inline shrink-0">{t.subject}</span>}
                        <span className={`text-[11px] font-semibold shrink-0 ${statusText[t.status] || "text-slate-500"}`}>
                          {statusLabel[t.status] || t.status}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {filteredSchools.length === 0 && (
            <EmptyState icon={Search} title="검색 결과 없음"
              hint={search ? "다른 검색어를 시도해보세요" : "필터를 바꿔보세요"} />
          )}
        </div>
      )}

      {/* Individual teachers */}
      {tab === "individual" && (
        <div className="space-y-2">
          {individualBySchool.length > 0 ? (
            individualBySchool.map(([schoolName, teachers]) => (
              <div key={schoolName} className="bg-white rounded-xl border overflow-hidden">
                <div className="flex items-center gap-2 px-3 sm:px-4 py-2.5 bg-violet-50/40">
                  <span className="w-2 h-2 rounded-full bg-violet-400 shrink-0" />
                  <span className="text-sm font-medium text-slate-900 truncate">{schoolName}</span>
                  <span className="text-xs text-violet-500 font-medium shrink-0">{teachers.length}명</span>
                </div>
                <div className="divide-y divide-slate-50">
                  {teachers.map((t) => (
                    <div key={`${t.requestId}-${t.email}`}
                      className="flex items-center gap-2 px-3 sm:px-4 pl-6 sm:pl-8 py-2 text-xs">
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot[t.status] || "bg-slate-300"}`} />
                      <span className="text-slate-600 [overflow-wrap:anywhere] flex-1 min-w-0">{t.email}</span>
                      <span className={`font-medium shrink-0 ${statusText[t.status] || "text-slate-500"}`}>
                        {statusLabel[t.status] || t.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <EmptyState icon={UserRound} title="개별 구매 교사 없음" hint="개별 구매 계정 요청이 생기면 여기에 표시됩니다." />
          )}
        </div>
      )}
    </div>
  );
}
