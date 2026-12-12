"use client";

import { useRouter } from "next/navigation";
import { CalendarDays, Check, ChevronDown, CircleCheck, ClipboardList, Copy, Globe, LoaderCircle, ReceiptText, X } from "lucide-react";
import { STATUS_CHIP } from "@/lib/status";
import { AccountHistoryNotice } from "@/components/account-history-notice";
import type { AccountHistory } from "@/lib/account-history";
import { useCallback, useEffect, useState, useMemo } from "react";
import { teamLabelEn as teamLabel, isGroupPurchaseTeam } from "@/lib/teams";
import { canConfirmUpgrades, isPartnerRole } from "@/lib/partner-roles";
import { SUBJECT_EN, daysSince, COPIED_TOAST_MS } from "@/lib/ui-format";
import { generateAccountEmail } from "@/lib/account-email-template";

interface Teacher {
  id: number;
  schoolId: number;
  name: string;
  email: string;
  subject: string | null;
  status: string;
  notifiedAt: string | null; // 본사 화면에 올린 시각. 신규 학교 청구로 묶인 교사는 null.
  createdAt: string;
}

// Jon 이 처리할 교사 = 관리자가 본사 화면에 올린(sent) 교사. 미승인 등록·신규 학교 청구 건은 제외.
const isActionable = (t: Teacher) => t.status === "sent" && !!t.notifiedAt;

interface School {
  id: number;
  name: string;
  nameEn: string | null;
  code: string;
  region: string | null;
  team: string | null;
  teachers: Teacher[];
  counts: { total: number; pending: number; sent: number; upgraded: number };
}

interface BillingAccount {
  history?: AccountHistory[];
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  type: string;
  applicantType?: string | null;
  accountType?: string | null;
  quantity?: number | null;
  oldEmail?: string | null;
  fromType?: string | null;
  extensionDate?: string | null;
  termYears?: number | null;
  notes?: string | null;
  confirmToken?: string | null; // 처리 대기(sent) 건 + 확정 권한(Jon·Cailie)일 때만
  emails: string;
  status: string; // sent | processed | invoiced
  needsInvoice: boolean;
  invoiceNumber: string | null;
  invoiceAmount: string | null;
  createdAt: string;
  updatedAt: string;
  billingCycleCode?: string | null;
  billingCycleStatus?: string | null;
  billingCyclePeriodEnd?: string | null;
  billingCycleSentAt?: string | null;
}

interface BillingDomain {
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  domain: string;
  team: string | null;
  status: string; // pending | done | invoiced
  invoiceNumber: string | null;
  invoiceAmount: string | null;
  createdAt: string;
  updatedAt: string;
}

type Tab = "action" | "schools" | "recent" | "billing";

/** Cailie 에게 청구 요청이 아직 나가지 않은 통합 청구 묶음 상태. */
const PRE_SEND_CYCLE_STATUSES = ["collecting", "ready"];

/** "Oct 16" — 묶음 마감·발송일은 KST 기준. */
function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Asia/Seoul" });
}

/** 갱신 후 경과 일수. 파싱 실패 시 0으로 표시. */
function daysAgo(iso: string): number {
  return daysSince(iso) ?? 0;
}

function TeacherStatus({ status }: { status: string }) {
  return (
    <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${STATUS_CHIP[status] ?? "bg-slate-100 text-slate-700"}`}>
      {status === "upgraded" ? "done" : status}
    </span>
  );
}

const actionButton = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50 sm:min-h-10";
const copyButton = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:min-h-10";
const emptyState = "rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-600";
const billingRow = "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm";
const billingTag = "inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700";

class SessionExpired extends Error {}

async function readDashboard(url: string) {
  const response = await fetch(url);
  if (response.status === 401) throw new SessionExpired();
  if (!response.ok) throw new Error("Dashboard unavailable");
  return response.json();
}

async function readAccounts(): Promise<{ schools: School[]; accountRequests: BillingAccount[]; domainRequests: BillingDomain[] }> {
  const data = await readDashboard("/api/partner");
  // 구버전 응답은 학교 배열만 포함한다.
  if (Array.isArray(data)) return { schools: data, accountRequests: [], domainRequests: [] };
  if (!Array.isArray(data?.schools) || !Array.isArray(data.accountRequests) || !Array.isArray(data.domainRequests)) {
    throw new Error("Invalid dashboard data");
  }
  return data;
}

export default function PartnerDashboard() {
  const router = useRouter();
  const [schools, setSchools] = useState<School[]>([]);
  const [billingAccounts, setBillingAccounts] = useState<BillingAccount[]>([]);
  const [billingDomains, setBillingDomains] = useState<BillingDomain[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [role, setRole] = useState<"jon" | "jeff" | "cailie" | null>(null);
  const [tab, setTab] = useState<Tab>("action");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [upgrading, setUpgrading] = useState(false);
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(false);
  const [expandedTeams, setExpandedTeams] = useState<Set<string>>(new Set());
  const [expandedSchools, setExpandedSchools] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState("");
  const [doneBusy, setDoneBusy] = useState<number | null>(null);

  const handleLoadError = useCallback((error: unknown) => {
    if (error instanceof SessionExpired) router.replace("/partner/login");
    else setLoadError(true);
  }, [router]);

  useEffect(() => {
    Promise.all([readDashboard("/api/partner/auth"), readAccounts()]).then(([auth, data]) => {
      if (!isPartnerRole(auth?.role)) throw new Error("Missing role");
      setRole(auth.role);
      setSchools(data.schools);
      setBillingAccounts(data.accountRequests);
      setBillingDomains(data.domainRequests);
    }).catch(handleLoadError).finally(() => setLoading(false));
  }, [handleLoadError]);

  const isJon = canConfirmUpgrades(role); // 업그레이드 확정 권한 (Jon·Cailie 동일)

  const stats = useMemo(() => {
    const all = schools.flatMap((s) => s.teachers);
    return {
      schools: schools.filter((s) => s.counts.total > 0).length,
      teachers: all.length,
      pending: all.filter((t) => t.status === "pending").length,
      sent: all.filter((t) => t.status === "sent").length,
      upgraded: all.filter((t) => t.status === "upgraded").length,
      individual: all.filter((t) => t.status === "individual").length,
    };
  }, [schools]);

  const needAction = schools.reduce((n, s) => n + s.teachers.filter(isActionable).length, 0);

  // Group schools by team for action view
  const actionByTeam = useMemo(() => {
    const teamMap = new Map<string, { teamKey: string; label: string; isGroup: boolean; schools: School[] }>();

    for (const s of schools) {
      const actionTeachers = s.teachers.filter(isActionable);
      if (actionTeachers.length === 0) continue;

      const isGroup = isGroupPurchaseTeam(s.team);
      const key = isGroup ? (s.team || "Unassigned") : "__individual__";

      if (!teamMap.has(key)) {
        teamMap.set(key, {
          teamKey: key,
          label: isGroup ? teamLabel(s.team) : "Individual Schools",
          isGroup,
          schools: [],
        });
      }
      teamMap.get(key)!.schools.push(s);
    }

    // Sort: group purchase teams first (alphabetical), then individual
    return Array.from(teamMap.values()).sort((a, b) => {
      if (a.isGroup && !b.isGroup) return -1;
      if (!a.isGroup && b.isGroup) return 1;
      return a.label.localeCompare(b.label);
    });
  }, [schools]);

  // Group ALL schools by team for schools tab
  const schoolsByTeam = useMemo(() => {
    const teamMap = new Map<string, { label: string; isGroup: boolean; schools: School[]; totalTeachers: number; upgradedTeachers: number }>();

    for (const s of schools) {
      if (s.counts.total === 0) continue;
      const isGroup = isGroupPurchaseTeam(s.team);
      const key = isGroup ? (s.team || "Unassigned") : (s.team || "Unassigned");

      if (!teamMap.has(key)) {
        teamMap.set(key, { label: teamLabel(s.team), isGroup, schools: [], totalTeachers: 0, upgradedTeachers: 0 });
      }
      const group = teamMap.get(key)!;
      group.schools.push(s);
      group.totalTeachers += s.counts.total;
      group.upgradedTeachers += s.counts.upgraded;
    }

    // Sort schools within each group by teacher count desc
    for (const group of teamMap.values()) {
      group.schools.sort((a, b) => b.counts.total - a.counts.total);
    }

    return Array.from(teamMap.entries()).sort(([, a], [, b]) => {
      if (a.isGroup && !b.isGroup) return -1;
      if (!a.isGroup && b.isGroup) return 1;
      return a.label.localeCompare(b.label);
    });
  }, [schools]);

  const recentTeachers = useMemo(
    () => schools
      .flatMap((s) => s.teachers.map((t) => ({ ...t, schoolName: s.nameEn || s.name, team: s.team })))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 30),
    [schools]
  );

  // Billing: Jon이 직접 해야 할 일 분류 (early return 위에 위치 — hooks 순서 안정)
  const jonTodo = useMemo(() => {
    const acctProcess = billingAccounts.filter((r) => r.status === "sent");
    // 청구 대기 판정은 Cailie 에게 나가는 인보이스 메일·확인 페이지와 같은 조건이어야 한다.
    // (1) needsInvoice=false 인 계정 정보 변경 건은 애초에 청구 대상이 아니고,
    // (2) 인보이스 메일은 발송 즉시(sent) 나가므로 processed 를 기다리면 화면이 메일보다 늦다.
    const awaitingInvoice = billingAccounts.filter(
      (r) => r.needsInvoice && !r.invoiceNumber && (r.status === "sent" || r.status === "processed")
    );
    // 마감 전 묶음에 들어간 건은 아직 누구의 할 일도 아니다 — 배지·경과일에서 뺀다.
    const inNextBatch = (r: BillingAccount) => Boolean(r.billingCycleStatus && PRE_SEND_CYCLE_STATUSES.includes(r.billingCycleStatus));
    const acctInvoice = awaitingInvoice.filter((r) => !inNextBatch(r));
    const acctNextBatch = awaitingInvoice.filter(inNextBatch);
    const nextBatches = Object.values(acctNextBatch.reduce<Record<string, { code: string; periodEnd: string | null; rows: BillingAccount[] }>>((acc, r) => {
      const code = r.billingCycleCode || "-";
      acc[code] ??= { code, periodEnd: r.billingCyclePeriodEnd ?? null, rows: [] };
      acc[code].rows.push(r);
      return acc;
    }, {})).sort((a, b) => a.code.localeCompare(b.code));
    const domProcess = billingDomains.filter((r) => r.status === "pending");
    const domInvoice = billingDomains.filter((r) => r.status === "done" && !r.invoiceNumber);
    return { acctProcess, acctInvoice, nextBatches, domProcess, domInvoice, total: acctProcess.length + acctInvoice.length + domProcess.length + domInvoice.length };
  }, [billingAccounts, billingDomains]);

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectTeamAction(teamSchools: School[]) {
    const ids = teamSchools.flatMap(s => s.teachers.filter(isActionable).map(t => t.id));
    const allSelected = ids.every(id => selected.has(id));
    setSelected(prev => {
      const next = new Set(prev);
      ids.forEach(id => { if (allSelected) next.delete(id); else next.add(id); });
      return next;
    });
  }

  function selectAllAction() {
    const allIds = actionByTeam.flatMap(g => g.schools.flatMap(s => s.teachers.filter(isActionable).map(t => t.id)));
    if (allIds.every(id => selected.has(id))) {
      setSelected(new Set());
    } else {
      setSelected(new Set(allIds));
    }
  }

  async function copyEmails(emails: string[], label: string) {
    setMsg("");
    setCopied("");
    try {
      await navigator.clipboard.writeText(emails.join("\n"));
      setCopied(label);
      setTimeout(() => setCopied(""), COPIED_TOAST_MS);
    } catch {
      setSaved(false);
      setMsg("Could not copy emails. Allow clipboard access or copy them manually.");
    }
  }

  function toggleTeam(key: string) {
    setExpandedTeams(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSchool(id: number) {
    setExpandedSchools((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function reloadDashboard() {
    try {
      const fresh = await readAccounts();
      setSchools(fresh.schools);
      setBillingAccounts(fresh.accountRequests);
      setBillingDomains(fresh.domainRequests);
      const remaining = new Set(fresh.schools.flatMap((s) => s.teachers.filter(isActionable).map((t) => t.id)));
      setSelected((prev) => new Set([...prev].filter((id) => remaining.has(id))));
    } catch (error) {
      // 저장한 요청을 다시 제출하지 않도록 조회만 다시 시도한다.
      handleLoadError(error);
    }
  }

  // 계정 요청 완료 처리 — 이메일 확인 링크와 같은 API 를 쓴다(교사 완료 메일·청구 반영 동일).
  async function markAccountDone(r: BillingAccount) {
    if (!r.confirmToken || doneBusy !== null || upgrading) return;
    if (!confirm(`Mark #${r.id} (${r.schoolNameEn || r.schoolName}) as done?`)) return;
    setDoneBusy(r.id);
    setMsg("");
    setSaved(false);
    try {
      const res = await fetch(`/api/account-confirm/${r.confirmToken}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setMsg("Failed: " + (data?.error || "Could not confirm this request."));
        return;
      }
      if (Array.isArray(data.processedIds) && data.processedIds.includes(r.id)) {
        setSaved(true);
        setMsg(`#${r.id} marked as done`);
      } else {
        setMsg(`No change confirmed for #${r.id}. Check the latest request status.`);
      }
      await reloadDashboard();
    } catch {
      setMsg(`Could not verify #${r.id}. Check the latest request status before trying again.`);
      await reloadDashboard();
    } finally {
      setDoneBusy(null);
    }
  }

  async function confirmUpgrades() {
    if (selected.size === 0 || upgrading || doneBusy !== null) return;
    setUpgrading(true);
    setMsg("");
    setSaved(false);
    try {
      const res = await fetch("/api/partner", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selected) }),
      });
      if (res.status === 401) {
        router.replace("/partner/login");
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setMsg("Failed: " + (data?.error || "Could not confirm upgrades."));
        return;
      }
      if (!Number.isInteger(data.upgraded)) throw new Error("Invalid upgrade result");
      setSaved(data.upgraded === selected.size);
      setMsg(data.upgraded === selected.size
        ? `${data.upgraded} teacher(s) marked as upgraded`
        : `${data.upgraded} of ${selected.size} upgrades confirmed. Check the latest teacher list.`);
      setSelected(new Set());
      await reloadDashboard();
    } catch {
      setMsg("Could not verify the upgrades. Check the latest teacher list before trying again.");
      await reloadDashboard();
    } finally {
      setUpgrading(false);
    }
  }

  if (loading) {
    return (
      <div lang="en" role="status" className="flex items-center justify-center gap-2 py-20 text-slate-600">
        <LoaderCircle className="size-5 motion-safe:animate-spin" aria-hidden="true" /> Loading dashboard...
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className={emptyState}>
        <h1 className="text-lg font-bold text-ink">Could not load school accounts.</h1>
        {msg && <p className="mt-2">{msg} Reload the dashboard to check the latest status.</p>}
        <button type="button" onClick={() => window.location.reload()}
          className="mt-4 min-h-11 rounded-lg bg-primary px-5 font-semibold text-white">Try again</button>
      </div>
    );
  }

  const greeting = role === "cailie" ? "Hi Cailie" : role === "jon" ? "Hi Jon" : "Hi Jeff";
  const confirmedTotal = stats.upgraded + stats.individual;
  const confirmRate = stats.teachers > 0 ? Math.round((confirmedTotal / stats.teachers) * 100) : 0;

  const tabs: { key: Tab; label: string; badge?: number }[] = isJon
    ? [
        { key: "action", label: "Action Needed", badge: needAction || undefined },
        { key: "billing", label: "Billing", badge: jonTodo.total || undefined },
        { key: "schools", label: "All Schools" },
        { key: "recent", label: "Recent" },
      ]
    : [
        { key: "action", label: "Overview" },
        { key: "billing", label: "Billing" },
        { key: "schools", label: "All Schools" },
        { key: "recent", label: "Recent" },
      ];

  const summary = [
    { label: "Schools", value: stats.schools, style: "text-ink" },
    { label: "Teachers", value: stats.teachers, style: "text-ink" },
    { label: "Upgraded or individual", value: `${confirmRate}%`, style: "text-teal-700" },
    { label: "Ready for upgrade", value: needAction, style: needAction ? "text-amber-700" : "text-slate-700" },
  ];

  return (
    <div lang="en" className="space-y-5 pb-10 text-ink [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">School accounts</h1>
        <p className="text-sm text-slate-600">{greeting}</p>
      </div>
      <dl className="grid grid-cols-2 gap-y-4 rounded-2xl border border-slate-200 bg-white py-4 shadow-xs sm:grid-cols-4 sm:py-5">
        {summary.map((item) => (
          <div key={item.label} className="flex flex-col justify-between border-slate-200 px-4 even:border-l sm:not-first:border-l md:px-6">
            <dt className="text-sm font-medium text-slate-600">{item.label}</dt>
            <dd className={`mt-1 text-2xl font-bold tabular-nums sm:text-3xl ${item.style}`}>{item.value}</dd>
          </div>
        ))}
      </dl>

      {needAction > 0 && !isJon && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>{needAction} ready for upgrade</strong> · {stats.pending} pending, {stats.sent} sent for processing.
        </p>
      )}

      <nav aria-label="Dashboard sections" className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 sm:grid-cols-4">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold transition-colors ${
              tab === t.key ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.label}
            {t.badge && (
              <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums ${tab === t.key ? "bg-white text-blue-700" : "bg-amber-100 text-amber-900"}`}>
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      {msg && (
        <div role={saved ? "status" : "alert"} className={`fixed right-4 bottom-4 z-50 flex max-w-[calc(100vw-2rem)] items-center justify-between gap-3 rounded-xl border pl-4 pr-1 text-sm font-medium shadow-lg ${
          saved
            ? "border-teal-200 bg-teal-50 text-teal-800" : "border-red-200 bg-red-50 text-red-800"
        }`}>
          {msg}
          <button aria-label="Dismiss message" onClick={() => setMsg("")} className="grid size-11 shrink-0 place-items-center">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}

      {tab === "action" && isJon && (
        <div className="space-y-5">
          {actionByTeam.length === 0 ? (
            <div className={emptyState}>
              <CircleCheck aria-hidden="true" className="mx-auto mb-3 size-8 text-teal-700" />
              <h2 className="text-lg font-bold text-ink">No upgrades to confirm</h2>
              {jonTodo.total > 0 && (
                <button onClick={() => setTab("billing")} className={`${actionButton} mt-2`}>
                  Review billing ({jonTodo.total})
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">
                  Teacher upgrades <span aria-live="polite" className="ml-2 text-sm font-normal text-slate-600">{selected.size} selected</span>
                </h2>
                <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
                  <button onClick={selectAllAction} disabled={upgrading} className={actionButton}>
                    {actionByTeam.flatMap(g => g.schools.flatMap(s => s.teachers.filter(isActionable))).every(t => selected.has(t.id))
                      ? "Deselect All" : "Select All"}
                  </button>
                  <button onClick={() => {
                    const emails = actionByTeam.flatMap(g => g.schools.flatMap(s => s.teachers.filter(isActionable).map(t => t.email)));
                    copyEmails(emails, `${emails.length} emails copied`);
                  }} className={copyButton}>
                    <Copy className="size-4" aria-hidden="true" /> Copy All Emails
                  </button>
                </div>
              </div>

              {actionByTeam.map((group) => {
                const teamTeachers = group.schools.flatMap(s => s.teachers.filter(isActionable));
                const allTeamSelected = teamTeachers.every(t => selected.has(t.id));

                return (
                  <section key={group.teamKey} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-200 px-4 py-2.5">
                      <div>
                        <h3 className="font-bold">{group.label}</h3>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {group.schools.length} school{group.schools.length > 1 ? "s" : ""} · {teamTeachers.length} teacher{teamTeachers.length > 1 ? "s" : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <button onClick={() => selectTeamAction(group.schools)} disabled={upgrading} className={actionButton}>
                          {allTeamSelected ? "Deselect" : "Select"} team
                        </button>
                        <button onClick={() => {
                          const emails = teamTeachers.map(t => t.email);
                          copyEmails(emails, `${group.label}: ${emails.length} copied`);
                        }} className={copyButton} aria-label={`Copy emails for ${group.label}`}>
                          <Copy className="size-4" aria-hidden="true" /> Copy team
                        </button>
                      </div>
                    </div>
                    {group.schools.map((school) => {
                      const needTeachers = school.teachers.filter(isActionable);
                      return (
                        <div key={school.id}>
                          <div className="flex flex-wrap items-center justify-between gap-x-2 bg-slate-50 px-4">
                            <h4 className="min-w-36 flex-1 py-2 text-sm font-semibold">
                              {school.nameEn || school.name}
                              {school.nameEn && <span className="ml-2 hidden text-xs font-normal text-slate-600 sm:inline" lang="ko">{school.name}</span>}
                              <span className="ml-2 font-normal text-slate-600">({needTeachers.length})</span>
                            </h4>
                            <button onClick={() => {
                              const emails = needTeachers.map(t => t.email);
                              copyEmails(emails, `${school.nameEn || school.name}: ${emails.length} copied`);
                            }} className={copyButton} aria-label={`Copy emails for ${school.nameEn || school.name}`}>
                              <Copy className="size-4" aria-hidden="true" /> Copy
                            </button>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {needTeachers.map((t) => (
                              <label key={t.id} className={`flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 transition-colors ${selected.has(t.id) ? "bg-blue-50" : "hover:bg-slate-50"}`}>
                                <input type="checkbox" disabled={upgrading} checked={selected.has(t.id)} onChange={() => toggle(t.id)}
                                  className="size-4 shrink-0 accent-blue-600" />
                                <span className="min-w-0 flex-1 text-sm text-slate-800">{t.email}</span>
                                {t.subject && <span className="hidden max-w-36 text-xs text-slate-600 sm:inline">{SUBJECT_EN[t.subject] || t.subject}</span>}
                                <TeacherStatus status={t.status} />
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </section>
                );
              })}

              {selected.size > 0 && (
                <div className="sticky bottom-4 flex justify-end">
                  <button onClick={confirmUpgrades} disabled={upgrading || doneBusy !== null}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 font-bold text-white shadow-lg hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 sm:w-auto">
                    <Check aria-hidden="true" className="size-5" />
                    {upgrading ? "Upgrading..." : `Mark ${selected.size} as Upgraded`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===== Overview Tab (Jeff): team breakdown ===== */}
      {tab === "action" && !isJon && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {!schoolsByTeam.length && <p className={`${emptyState} sm:col-span-2`}>No schools with registered teachers yet.</p>}
          {schoolsByTeam.map(([key, data]) => {
            const pct = data.totalTeachers > 0 ? Math.round((data.upgradedTeachers / data.totalTeachers) * 100) : 0;
            return (
              <div key={key} className={`bg-white rounded-xl border p-4 ${data.isGroup ? "border-l-2 border-l-blue-400" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{data.label}</span>
                    {data.isGroup && <span className="text-xs font-medium text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">Group</span>}
                  </div>
                  <span className="text-xs text-slate-600">{data.schools.length} school{data.schools.length > 1 ? "s" : ""}</span>
                </div>
                {data.isGroup && (
                  <div className="text-xs leading-relaxed text-slate-600 mb-2">
                    {data.schools.map(s => s.nameEn || s.name).join(", ")}
                  </div>
                )}
                <div className="flex items-center gap-2 mb-2">
                  <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-teal-600 rounded-full transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-xs font-medium text-slate-600 w-10 text-right">{pct}%</span>
                </div>
                <div className="flex flex-wrap gap-3 text-sm">
                  <span className="text-slate-600"><b>{data.totalTeachers}</b> total</span>
                  <span className="text-teal-700"><b>{data.upgradedTeachers}</b> done</span>
                  {data.totalTeachers - data.upgradedTeachers > 0 && (
                    <span className="text-amber-800"><b>{data.totalTeachers - data.upgradedTeachers}</b> pending</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ===== All Schools Tab: Grouped by Team ===== */}
      {tab === "schools" && (
        <div className="space-y-4">
          {!schoolsByTeam.length && <p className={emptyState}>No schools with registered teachers yet.</p>}
          {schoolsByTeam.map(([key, group]) => {
            const pct = group.totalTeachers > 0 ? Math.round((group.upgradedTeachers / group.totalTeachers) * 100) : 0;
            const isTeamOpen = expandedTeams.has(key);

            return (
              <div key={key} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                <button onClick={() => toggleTeam(key)} aria-expanded={isTeamOpen}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50">
                  <span>
                    <span className="font-bold">{group.label}</span>
                    {group.isGroup && <span className="ml-2 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-700">Group Purchase</span>}
                    <span className="mt-1 block text-xs text-slate-600">{group.schools.length} school{group.schools.length > 1 ? "s" : ""} · {group.totalTeachers} teachers</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-slate-100 sm:block">
                      <span className="block h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="text-sm text-slate-600">{pct}%<span className="sr-only"> upgraded</span></span>
                    <ChevronDown aria-hidden="true" className={`size-5 text-slate-500 transition-transform ${isTeamOpen ? "rotate-180" : ""}`} />
                  </span>
                </button>

                {isTeamOpen && group.schools.map((school) => {
                  const expanded = expandedSchools.has(school.id);
                  return (
                    <div key={school.id} className="border-t border-slate-100">
                      <button onClick={() => toggleSchool(school.id)} aria-expanded={expanded}
                        className="flex w-full items-center gap-3 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100">
                        <span className="flex flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <span className="text-sm font-semibold">
                            {school.nameEn || school.name}
                            {school.nameEn && <span lang="ko" className="ml-2 hidden text-xs font-normal text-slate-600 sm:inline">{school.name}</span>}
                          </span>
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:shrink-0">
                            <span className="font-medium text-slate-700">{school.counts.total} total</span>
                            {school.counts.pending > 0 && <span className="text-amber-800">{school.counts.pending} pending</span>}
                            {school.counts.sent > 0 && <span className="text-blue-700">{school.counts.sent} sent</span>}
                            <span className="text-teal-700">{school.counts.upgraded} done</span>
                          </span>
                        </span>
                        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-slate-500 transition-transform ${expanded ? "rotate-180" : ""}`} />
                      </button>
                      {expanded && (
                        <ul className="divide-y divide-slate-100">
                          {school.teachers.map((t) => (
                            <li key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                              <span className="min-w-0 flex-1 text-slate-800">{t.email}</span>
                              {t.subject && <span className="hidden max-w-36 text-xs text-slate-600 sm:inline">{SUBJECT_EN[t.subject] || t.subject}</span>}
                              <TeacherStatus status={t.status} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* ===== Billing Tab ===== */}
      {tab === "billing" && (
        <div className="space-y-4">
          {jonTodo.total === 0 && jonTodo.nextBatches.length === 0 ? (
            <div className={emptyState}>
              <CircleCheck aria-hidden="true" className="mx-auto mb-3 size-8 text-teal-700" />
              <h2 className="text-lg font-bold text-ink">No pending billing requests</h2>
            </div>
          ) : (
            <>
              {(jonTodo.acctProcess.length > 0 || jonTodo.domProcess.length > 0) && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-100 flex items-center gap-2">
                    <ClipboardList aria-hidden="true" className="size-5 text-amber-800" />
                    <h2 className="font-bold text-amber-900">To process</h2>
                    <span className="text-xs text-amber-800">{jonTodo.acctProcess.length + jonTodo.domProcess.length}</span>
                  </div>
                  <div className="divide-y">
                    {jonTodo.acctProcess.map((r) => {
                      const request = generateAccountEmail(r);
                      // 메일 인사·서명을 뺀 요청 본문 — 무엇을 해야 하는지(이메일 목록·Note 포함).
                      const detail = request.body.replace(/^Hi Jon,\s*/, "").replace(/\n*Please let me know[\s\S]*$/, "").replace(/\n*Thank you\.[\s\S]*$/, "").replace(/\n*Thanks,[\s\S]*$/, "").trim();
                      return (
                        <div key={`a${r.id}`} className="px-4 py-3 text-sm">
                          <div className="flex items-center gap-2">
                            <span className={billingTag}>#{r.id}</span>
                            <span className="text-ink font-semibold min-w-0 flex-1">{request.subject}</span>
                            <span className={`text-xs shrink-0 ${daysAgo(r.updatedAt) >= 3 ? "text-red-600 font-bold" : "text-slate-600"}`}>{daysAgo(r.updatedAt)}d</span>
                          </div>
                          <pre className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere] font-sans text-sm leading-relaxed text-slate-700 bg-slate-50 rounded-lg px-3 py-2">{detail}</pre>
                          <AccountHistoryNotice items={r.history} language="en" />
                          {isJon && r.confirmToken && (
                            <div className="mt-2 flex justify-end">
                              <button
                                type="button"
                                onClick={() => markAccountDone(r)}
                                disabled={upgrading || doneBusy !== null}
                                className="min-h-11 text-sm font-semibold bg-primary text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                              >
                                {doneBusy === r.id ? "Saving..." : "Mark as done"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {jonTodo.domProcess.map((r) => (
                      <div key={`d${r.id}`} className={billingRow}>
                        <span className={billingTag}><Globe className="size-3.5" aria-hidden="true" />Domain</span>
                        <span className="font-medium text-blue-700">@{r.domain}</span>
                        <span className="text-slate-700 min-w-28 flex-1">{r.schoolNameEn || r.schoolName}</span>
                        <span className={`text-xs shrink-0 ${daysAgo(r.updatedAt) >= 3 ? "text-red-600 font-bold" : "text-slate-600"}`}>{daysAgo(r.updatedAt)}d</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {(jonTodo.acctInvoice.length > 0 || jonTodo.domInvoice.length > 0) && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="px-4 py-2.5 bg-orange-50 border-b border-orange-100 flex items-center gap-2">
                    <ReceiptText aria-hidden="true" className="size-5 text-orange-800" />
                    <h2 className="font-bold text-orange-900">Invoice requested</h2>
                    <span className="text-xs text-orange-800">{jonTodo.acctInvoice.length + jonTodo.domInvoice.length}</span>
                  </div>
                  <div className="divide-y">
                    {jonTodo.acctInvoice.map((r) => (
                      <div key={`ai${r.id}`} className={billingRow}>
                        <span className={billingTag}>Account</span>
                        <span className="text-slate-900 min-w-28 flex-1">{r.schoolNameEn || r.schoolName}</span>
                        <span className="text-xs text-orange-800 max-sm:order-last max-sm:w-full">
                          {r.billingCycleCode ? `Batch ${r.billingCycleCode} · requested ${shortDate(r.billingCycleSentAt)}` : "upgraded, awaiting invoice"}
                        </span>
                        {(() => {
                          // 청구 메일이 나간 묶음은 발송일부터 센다.
                          const age = daysAgo(r.billingCycleSentAt || r.updatedAt);
                          return <span className={`text-xs shrink-0 ${age >= 5 ? "text-red-600 font-bold" : "text-slate-600"}`}>{age}d</span>;
                        })()}
                      </div>
                    ))}
                    {jonTodo.domInvoice.map((r) => (
                      <div key={`di${r.id}`} className={billingRow}>
                        <span className={billingTag}><Globe className="size-3.5" aria-hidden="true" />Domain</span>
                        <span className="font-medium text-blue-700">@{r.domain}</span>
                        <span className="text-slate-700 min-w-28 flex-1">{r.schoolNameEn || r.schoolName}</span>
                        <span className={`text-xs shrink-0 ${daysAgo(r.updatedAt) >= 5 ? "text-red-600 font-bold" : "text-slate-600"}`}>{daysAgo(r.updatedAt)}d</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {jonTodo.nextBatches.map((batch) => (
                <div key={batch.code} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                  <div className="px-4 py-2.5 border-b border-gray-200 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <CalendarDays aria-hidden="true" className="size-5 text-slate-600" />
                    <h2 className="font-bold">Next invoice batch</h2>
                    <span className="text-xs text-slate-600">{batch.rows.length}</span>
                    <span className="ml-auto text-xs text-slate-600">
                      {batch.code}{batch.periodEnd ? ` · closes ${shortDate(batch.periodEnd)}` : ""}
                    </span>
                  </div>
                  <div className="divide-y divide-gray-200">
                    {batch.rows.map((r) => (
                      <div key={`nb${r.id}`} className={billingRow}>
                        <span className={billingTag}>Account</span>
                        <span className="text-slate-700 min-w-28 flex-1">{r.schoolNameEn || r.schoolName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {isJon && jonTodo.acctProcess.length > 0 && (
                <p className="px-4 text-center text-sm text-slate-600">
                  Use “Mark as done” after processing each account request.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {tab === "recent" && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {recentTeachers.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-600">No recent registrations.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentTeachers.map((t) => (
                <li key={t.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-sm md:grid-cols-[1.5fr_1fr_6rem_4rem]">
                  <span className="min-w-0 font-medium">{t.email}</span>
                  <span className="text-xs text-slate-600 max-md:col-start-1 max-md:row-start-2">{t.schoolName} · {teamLabel(t.team)}</span>
                  <span className="text-right"><TeacherStatus status={t.status} /></span>
                  <time className="text-right text-xs text-slate-600" dateTime={t.createdAt}>
                    {new Date(t.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {copied && (
        <div role="status" className="fixed bottom-4 left-1/2 z-50 flex w-max max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-xl bg-slate-800 px-5 py-3 text-sm font-medium text-white shadow-lg">
          <Check className="size-4 shrink-0" aria-hidden="true" />{copied}
        </div>
      )}
    </div>
  );
}
