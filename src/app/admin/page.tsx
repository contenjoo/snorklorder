"use client";

import Link from "next/link";
import { ArrowUpRight, ChartColumn, CheckCheck, ChevronDown, CircleAlert, Mail, Plus } from "lucide-react";
import { PageHeader, Spinner } from "@/components/admin/ui";
import { useState } from "react";
import { useAdminQuery } from "@/components/admin/use-admin-query";
import { useRegistrationEmailConfirmation } from "@/components/registration-email-confirmation";
import { TEAM_COLORS } from "@/lib/teams";
import { daysSince, dDayInfo } from "@/lib/ui-format";

interface DashboardTeacher {
  id: number;
  schoolId: number;
  name: string;
  email: string;
  status: string;
  createdAt: string;
  notifiedAt?: string | null;
  schoolName: string;
  schoolNameEn: string | null;
  schoolTeam: string | null;
}

interface SchoolSummary {
  id: number;
  name: string;
  nameEn: string | null;
  region: string | null;
  team: string | null;
  teacherCount: number;
  pendingCount: number;
  sentCount: number;
  upgradedCount: number;
  individualCount: number;
  confirmedCount: number;
}

interface TeamGroup {
  team: string;
  schools: SchoolSummary[];
  schoolCount: number;
  teacherCount: number;
  confirmedCount: number;
}

interface RegionSummary {
  region: string;
  schools: number;
  teachers: number;
}

interface RecentBatch {
  id: number;
  confirmedAt: string | null;
  count: number;
  schools: { name: string; nameEn: string | null; team: string | null; count: number }[];
}

interface FailedEmail {
  id: number;
  toEmail: string;
  subject: string;
  kind: string;
  errorMessage: string | null;
  createdAt: string;
}

interface OpenAccountRequest {
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  type: string;
  applicantType: string;
  emails: string;
  status: string; // draft | sent | processed | invoiced
  invoiceNumber: string | null;
  invoiceAmount: string | null;
  invoiceDueDate: string | null;
  paymentLink: string | null;
  paymentDate: string | null;
  needsInvoice?: boolean;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  billingCycleCode?: string | null;
  billingCycleStatus?: string | null;
  billingCyclePeriodEnd?: string | null;
  billingCycleSentAt?: string | null;
}

interface OpenDomainRequest {
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  domain: string;
  team: string | null;
  status: string; // pending | done | invoiced
  invoiceNumber: string | null;
  invoiceAmount: string | null;
  invoiceDueDate: string | null;
  paymentLink: string | null;
  paymentDate: string | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

interface ActivityItem {
  id: string;
  type: "email" | "confirm";
  at: string;
  status?: string;
  kind?: string;
  toEmail?: string;
  subject?: string;
  schoolName?: string;
  schoolNameEn?: string | null;
}

/** "10/16 09:00" (KST). 마감은 항상 KST 09:00 경계다. */
function formatCycleDeadline(iso: string | null): string {
  if (!iso) return "마감일 미정";
  const kst = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  return `${kst.getUTCMonth() + 1}/${kst.getUTCDate()} ${String(kst.getUTCHours()).padStart(2, "0")}:00`;
}

function parseAmount(s?: string | null): number {
  if (!s) return 0;
  const n = Number(String(s).replace(/[^\d.]/g, ""));
  return isNaN(n) ? 0 : n;
}

type Bucket = "JON_PROCESS" | "JON_INVOICE" | "BATCH_WAIT" | "ME_PAY" | "JON_CONFIRM" | "NONE";

/** 마감 전 통합 청구 묶음 — 아직 Cailie 에게 청구 메일이 나가지 않았다. */
const PRE_SEND_CYCLE_STATUSES = ["collecting", "ready"];

function classifyAccount(r: OpenAccountRequest): Bucket {
  if (r.status === "draft" || r.status === "sent") return "JON_PROCESS";
  if (r.status === "processed" && r.needsInvoice === false) return "NONE";
  if (r.status === "processed" && !r.invoiceNumber && r.billingCycleStatus && PRE_SEND_CYCLE_STATUSES.includes(r.billingCycleStatus)) return "BATCH_WAIT";
  if (r.status === "processed" && !r.invoiceNumber) return "JON_INVOICE";
  if (r.status === "invoiced" && !r.paymentDate) return "ME_PAY";
  return "JON_CONFIRM";
}

function classifyDomain(r: OpenDomainRequest): Bucket {
  if (r.status === "pending") return "JON_PROCESS";
  if (r.status === "done" && !r.invoiceNumber) return "JON_INVOICE";
  if (r.status === "invoiced" && !r.paymentDate) return "ME_PAY";
  return "JON_CONFIRM";
}

interface ApprovalQueueTeacher {
  id: number;
  schoolId: number;
  name: string;
  email: string;
  subject: string | null;
  verificationStatus: string;
  emailVerifiedAt: string | null;
  escalatedAt: string | null;
  createdAt: string;
  schoolName: string;
  schoolNameEn: string | null;
  schoolTeam: string | null;
  schoolBillingAccountRequestId: number | null;
}

interface DashboardData {
  stats: {
    totalSchools: number;
    totalTeachers: number;
    pending: number;
    sent: number;
    upgraded: number;
    individual: number;
    confirmed: number;
  };
  pipeline: { awaitingApproval: number; readyForJon: number; sentToJon: number };
  teamGroups: TeamGroup[];
  approvalQueue: ApprovalQueueTeacher[];
  upgradeNeeded: Array<SchoolSummary & { needTeachers: DashboardTeacher[] }>;
  recentTeachers: DashboardTeacher[];
  recentBatches: RecentBatch[];
  recentFailedEmails: FailedEmail[];
  openAccountRequests: OpenAccountRequest[];
  openDomainRequests: OpenDomainRequest[];
  regions: RegionSummary[];
  monthlyUpgrades: { teachers: number; schools: number };
  activity: ActivityItem[];
  billingStatusCounts: Record<string, number>;
  billingCycleStatusCounts: Record<string, number>;
}

const teamColorMap = TEAM_COLORS;

const REQ_TYPE_CHIP: Record<string, string> = {
  upgrade: "업그레이드",
  email_change: "이메일 변경",
  type_change: "타입 변경",
  extension: "연장",
};

const EMAIL_KIND_LABEL: Record<string, string> = {
  batch_notification: "Jon 발송",
  teacher_upgraded: "완료 안내",
  account_email: "계정 요청 메일",
  account_confirm: "confirm 안내",
  stale_reminder: "리마인드",
  daily_digest: "다이제스트",
  school_code: "학교 코드",
  admin_request: "관리자 알림",
  hq_daily_nudge: "Jon 하루 알림",
};

const PIPE_STAGES = [
  { value: "draft", label: "작성" },
  { value: "sent", label: "발송됨" },
  { value: "processed", label: "처리완료" },
  { value: "invoiced", label: "인보이스" },
  { value: "paid", label: "결제완료" },
];

// 활동 피드 시간: 오늘=HH:MM, 어제, 그 외 M/D
function feedTime(iso: string, loadedAt: number): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const now = new Date(loadedAt);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d >= startToday) return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  const startYesterday = new Date(startToday);
  startYesterday.setDate(startYesterday.getDate() - 1);
  if (d >= startYesterday) return "어제";
  return d.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
}

function ageText(days: number): string {
  return days <= 0 ? "오늘" : `${days}일째`;
}

function SummaryLink({ href, label, value, children, priority = false }: {
  href: string;
  label: string;
  value: string | number;
  children: React.ReactNode;
  priority?: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={() => {
        if (href.startsWith("#")) {
          const panel = document.getElementById("dashboard-tasks") as HTMLDetailsElement | null;
          if (panel) panel.open = true;
        }
      }}
      className={`group min-w-0 p-3.5 transition-colors sm:p-5 ${priority ? "bg-blue-600 text-white hover:bg-blue-700" : "bg-white hover:bg-blue-50"}`}
    >
      <span className={`flex items-center justify-between gap-1 text-[13px] font-semibold max-[360px]:text-xs ${priority ? "text-white" : "text-slate-600"}`}>
        {label}
        <ArrowUpRight aria-hidden className="size-4 shrink-0 opacity-70 group-hover:opacity-100 max-[360px]:hidden" />
      </span>
      <strong className="mt-2 block text-2xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-3xl">{value}</strong>
      <span className={`mt-1 block text-xs leading-relaxed break-keep ${priority ? "text-blue-50" : "text-slate-600"}`}>{children}</span>
    </Link>
  );
}

export default function AdminDashboard() {
  const { confirmEmails, confirmationDialog } = useRegistrationEmailConfirmation();
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [expandedTeam, setExpandedTeam] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [approvalSelected, setApprovalSelected] = useState<Set<number>>(new Set());
  const [approving, setApproving] = useState(false);
  // 결제 필요(신규 학교)로 체크한 학교 — 승인 시 학교 계정·청구 요청을 학교당 최초 1회 만든다.
  const [paymentRequiredSchools, setPaymentRequiredSchools] = useState<Set<number>>(new Set());

  function toggleId(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function toggleSchool(ids: number[], allSelected: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  }

  const { data, loading, loadedAt, refresh: load } = useAdminQuery<DashboardData>(
    "/api/admin/summary", "대시보드를 불러오지 못했습니다.", setMessage,
  );

  if (loading) return <Spinner />;
  if (!data) {
    return (
      <div role="alert" className="rounded-2xl border bg-white p-8 text-center">
        <CircleAlert className="mx-auto mb-3 size-7 text-rose-600" aria-hidden />
        <p className="font-semibold">{message}</p>
        <button type="button" onClick={() => { setMessage(""); void load(); }} className="mt-4 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
          다시 시도
        </button>
      </div>
    );
  }

  const { stats, pipeline, teamGroups, approvalQueue, upgradeNeeded, recentTeachers, recentBatches, recentFailedEmails, openAccountRequests, openDomainRequests, regions, monthlyUpgrades, activity, billingStatusCounts, billingCycleStatusCounts = {} } = data;
  const billingCycleIssueCount = ["send_unknown", "invoice_mismatch", "payment_mismatch"]
    .reduce((sum, status) => sum + (billingCycleStatusCounts[status] || 0), 0);

  // Billing pipeline 분류 (account + domain 통합) — 기존 classify 로직 재사용
  type BillingItem = {
    id: string; source: "account" | "domain"; rawId: number;
    schoolName: string; schoolNameEn: string | null; team: string | null;
    reqType: string; applicantType: string; emailCount: number;
    amount: number; amountText: string;
    paymentLink: string | null; invoiceNumber: string | null; invoiceDueDate: string | null;
    status: string; bucket: Bucket;
    updatedAt: string; ageDays: number;
    cycleCode: string | null; cyclePeriodEnd: string | null;
  };
  const items: BillingItem[] = [];
  for (const r of (openAccountRequests || [])) {
    items.push({
      id: `a-${r.id}`, source: "account", rawId: r.id, schoolName: r.schoolName, schoolNameEn: r.schoolNameEn, team: null,
      reqType: r.type, applicantType: r.applicantType || "school",
      emailCount: r.emails.split(/[,;\n]+/).filter((e) => e.trim() && e.includes("@")).length,
      amount: parseAmount(r.invoiceAmount), amountText: r.invoiceAmount || "",
      paymentLink: r.paymentLink, invoiceNumber: r.invoiceNumber, invoiceDueDate: r.invoiceDueDate,
      status: r.status, bucket: classifyAccount(r),
      // 청구 메일이 나간 묶음은 발송 시점부터 Cailie 대기일을 센다.
      updatedAt: r.updatedAt, ageDays: daysSince(r.billingCycleSentAt || r.updatedAt) ?? 0,
      cycleCode: r.billingCycleCode ?? null, cyclePeriodEnd: r.billingCyclePeriodEnd ?? null,
    });
  }
  for (const r of (openDomainRequests || [])) {
    items.push({
      id: `d-${r.id}`, source: "domain", rawId: r.id, schoolName: r.schoolName, schoolNameEn: r.schoolNameEn, team: r.team,
      reqType: "domain", applicantType: "school", emailCount: 0,
      amount: parseAmount(r.invoiceAmount), amountText: r.invoiceAmount || "",
      paymentLink: r.paymentLink, invoiceNumber: r.invoiceNumber, invoiceDueDate: r.invoiceDueDate,
      status: r.status, bucket: classifyDomain(r),
      updatedAt: r.updatedAt, ageDays: daysSince(r.updatedAt) ?? 0,
      cycleCode: null, cyclePeriodEnd: null,
    });
  }
  const buckets = {
    JON_PROCESS: items.filter((i) => i.bucket === "JON_PROCESS"),
    JON_INVOICE: items.filter((i) => i.bucket === "JON_INVOICE"),
    BATCH_WAIT: items.filter((i) => i.bucket === "BATCH_WAIT"),
    ME_PAY: items.filter((i) => i.bucket === "ME_PAY"),
    JON_CONFIRM: items.filter((i) => i.bucket === "JON_CONFIRM"),
  };

  // 오늘 할 일 그룹: 내 차례 → Jon 차례 → 승인 대기
  const myDrafts = buckets.JON_PROCESS.filter((i) => i.source === "account" && i.status === "draft")
    .sort((a, b) => b.ageDays - a.ageDays);
  const mePay = [...buckets.ME_PAY].sort((a, b) => {
    const da = dDayInfo(a.invoiceDueDate)?.diff ?? Infinity;
    const db_ = dDayInfo(b.invoiceDueDate)?.diff ?? Infinity;
    return da - db_;
  });
  const jonWaiting = buckets.JON_PROCESS.filter((i) => !(i.source === "account" && i.status === "draft"))
    .sort((a, b) => b.ageDays - a.ageDays);
  const jonInvoice = [...buckets.JON_INVOICE].sort((a, b) => b.ageDays - a.ageDays);
  const jonConfirm = [...buckets.JON_CONFIRM].sort((a, b) => b.ageDays - a.ageDays);

  const myTurnCount = myDrafts.length + mePay.length;
  // 계정 상태 하나로 표현할 수 없는 합계에는 도메인과 계정을 함께 보여 주는 할 일 목록을 연결한다.
  const paymentsHref = mePay.some((item) => item.source === "domain") ? "#payment-tasks" : "/admin/accounts?filter=invoiced";
  const myTurnHref = mePay.length === 0 ? "/admin/accounts?filter=draft" : myDrafts.length === 0 ? paymentsHref : "#my-tasks";
  const hqHref = jonWaiting.some((item) => item.source === "domain") || jonInvoice.some((item) => item.source === "domain") || (jonWaiting.length > 0 && jonInvoice.length > 0)
    ? "#hq-tasks"
    : jonInvoice.length > 0 ? "/admin/accounts?filter=processed" : "/admin/accounts?filter=sent";
  const jonTurnItems = [...jonWaiting, ...jonInvoice, ...jonConfirm];
  // 마감 전 묶음은 누구의 할 일도 아니다 — 개수와 마감 시각만 알려준다.
  const batchWaitCycles = Object.values(buckets.BATCH_WAIT.reduce<Record<string, { code: string; periodEnd: string | null; count: number }>>((acc, i) => {
    const code = i.cycleCode || "-";
    acc[code] ??= { code, periodEnd: i.cyclePeriodEnd, count: 0 };
    acc[code].count++;
    return acc;
  }, {})).sort((a, b) => a.code.localeCompare(b.code));
  const todoCount = myTurnCount + jonTurnItems.length + approvalQueue.length;
  // 승인 대기를 학교별로 묶는다 — 결제 필요(신규 학교)는 학교 단위 판단.
  const approvalSchools = [...approvalQueue.reduce((acc, t) => {
    acc.set(t.schoolId, { teachers: [...(acc.get(t.schoolId)?.teachers ?? []), t] });
    return acc;
  }, new Map<number, { teachers: ApprovalQueueTeacher[] }>()).values()];

  // KPI 계산
  const outstanding = buckets.ME_PAY.reduce((s, i) => s + i.amount, 0);
  const dueDiffs = buckets.ME_PAY
    .map((i) => dDayInfo(i.invoiceDueDate)?.diff)
    .filter((d): d is number => d !== undefined);
  const nearestDue = dueDiffs.length > 0 ? Math.min(...dueDiffs) : null;
  const nearestDueLabel = nearestDue === null ? null : nearestDue < 0 ? `D+${-nearestDue}` : `D-${nearestDue}`;

  // Jon 발송 대기/발송됨 = 검증 승인(approved)된 교사만 (목록과 카운트 일치)
  const needUpgrade = pipeline.readyForJon + pipeline.sentToJon;
  const upgradeRate = stats.totalTeachers > 0 ? Math.round((stats.confirmed / stats.totalTeachers) * 100) : 0;
  const maxRegionTeachers = Math.max(1, ...regions.map((region) => region.teachers));

  const allPendingIds = upgradeNeeded.flatMap((school) =>
    school.needTeachers.filter((teacher) => teacher.status === "pending").map((teacher) => teacher.id)
  );
  const targetIds = selectedIds.size > 0
    ? allPendingIds.filter((id) => selectedIds.has(id))
    : allPendingIds;

  function toggleApproval(id: number) {
    setApprovalSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function togglePaymentRequired(schoolId: number) {
    setPaymentRequiredSchools((prev) => {
      const next = new Set(prev);
      if (next.has(schoolId)) next.delete(schoolId); else next.add(schoolId);
      return next;
    });
  }

  async function reviewHqTeacher(ids: number[], action: "approve" | "reject") {
    if (ids.length === 0) return;
    let reason: string | undefined;
    if (action === "reject") {
      const input = prompt(`거절 사유 (선택) — ${ids.length}명`);
      if (input === null) return;
      reason = input || undefined;
    }
    const paidTeachers = action === "approve"
      ? approvalQueue.filter((t) => ids.includes(t.id) && paymentRequiredSchools.has(t.schoolId) && !t.schoolBillingAccountRequestId)
      : [];
    const paymentRequiredIds = paidTeachers.map((t) => t.id);
    if (paymentRequiredIds.length > 0) {
      const schoolNames = [...new Set(paidTeachers.map((t) => t.schoolName))].join(", ");
      const confirmed = await confirmEmails(paidTeachers.map((t) => t.email), {
        actionLabel: "승인하고 청구 요청 만들기",
        cancelLabel: "돌아가기",
        completionNotice: `${schoolNames}의 학교 계정 청구 초안을 만듭니다. 교사 ${paidTeachers.length}명의 계정은 이 요청으로 Jon에게 전달되며, 신규 학교 안내와 함께 통합 청구에 포함됩니다.`,
      });
      if (!confirmed) return;
    }
    setApproving(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/verify-teacher", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, action, reason, paymentRequiredIds }) });
      if (res.ok) {
        const d = await res.json().catch(() => ({}));
        const created: { schoolName: string; accountRequestId: number }[] = d.created ?? [];
        setMessage(`${ids.length}명 ${action === "approve" ? "승인" : "거절"} 완료${created.length > 0 ? ` · 학교 청구 요청 ${created.map((c) => `${c.schoolName} #${c.accountRequestId}`).join(", ")} 생성 — 내 차례에서 Jon에게 보내세요` : ""}`);
        setApprovalSelected(new Set());
        setPaymentRequiredSchools(new Set());
        await load();
      } else {
        const d = await res.json().catch(() => ({}));
        setMessage(d.error || "처리 실패");
      }
    } catch {
      setMessage("연결 오류");
    } finally {
      setApproving(false);
    }
  }

  async function sendSelected() {
    if (targetIds.length === 0) return;

    setSending(true);
    setMessage("");
    try {
      const res = await fetch("/api/send-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teacherIds: targetIds }),
      });
      const body = await res.json();
      setMessage(body.success ? `${targetIds.length}명 Jon 화면에 등록 (메일은 하루 1통 알림으로)` : "발송 실패");
      if (body.success) { setSelectedIds(new Set()); await load(); }
    } catch {
      setMessage("연결 오류");
    } finally {
      setSending(false);
    }
  }

  // 할 일 행 공통: 학교명(영문 병기) + 타입 칩 + 상세 1줄 + 경과일 + 인라인 액션
  function renderBillingRow(i: BillingItem, group: "MY_DRAFT" | "MY_PAY" | "JON") {
    const dday = group === "MY_PAY" ? dDayInfo(i.invoiceDueDate) : null;
    const stale = i.ageDays >= 3;
    const typeChip = i.source === "domain"
      ? "도메인"
      : i.reqType === "upgrade" && i.emailCount > 0
        ? `업그레이드 ${i.emailCount}명`
        : REQ_TYPE_CHIP[i.reqType] || "계정 요청";
    const jonChip = i.bucket === "JON_PROCESS" ? { label: "처리 대기", cls: "bg-purple-50 text-purple-700" }
      : i.bucket === "JON_INVOICE" ? { label: "Cailie 인보이스 대기", cls: "bg-amber-50 text-amber-700" }
        : { label: "확인 대기", cls: "bg-blue-50 text-blue-700" };
    const detail = group === "MY_DRAFT"
      ? "작성 중 · Jon에게 발송 전"
      : group === "MY_PAY"
        ? [i.invoiceNumber, i.invoiceDueDate ? `기한 ${i.invoiceDueDate.slice(0, 10)}` : null, i.paymentLink ? "결제 링크 있음" : "결제 링크 없음"].filter(Boolean).join(" · ")
        : i.bucket === "JON_PROCESS"
          ? `${i.status === "sent" ? "Jon에게 발송됨" : "처리 요청됨"} · 처리 대기 중`
          : i.bucket === "JON_INVOICE"
            ? (i.cycleCode ? `${i.cycleCode} 청구 메일 발송 · 인보이스 수신 전` : "처리 완료 · 인보이스 수신 전")
            : "결제 완료 · Jon 확인 대기";
    return (
      <div key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 md:px-5 py-3.5 border-t hover:bg-slate-50/70">
        <div className="min-w-0 flex-1 basis-44 max-[360px]:basis-32">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-slate-900 truncate">
              {i.applicantType === "individual" ? `개인 · ${i.schoolName}` : i.schoolName}
            </span>
            {i.schoolNameEn && <span className="text-xs text-slate-500 truncate hidden sm:inline">{i.schoolNameEn}</span>}
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 whitespace-nowrap">{typeChip}</span>
            {group === "MY_PAY" && i.amountText && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700 whitespace-nowrap">{i.amountText}</span>
            )}
            {group === "JON" && (
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${jonChip.cls}`}>{jonChip.label}</span>
            )}
          </div>
          <div className="text-xs text-slate-600 mt-1 [overflow-wrap:anywhere]">{detail}</div>
        </div>
        {group === "MY_PAY" && dday ? (
          <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${dday.cls}`} title={`결제 기한: ${i.invoiceDueDate}`}>{dday.label}</span>
        ) : (
          <span className={`text-[11px] shrink-0 tabular-nums ${stale ? "text-red-600 font-bold" : "text-slate-500"}`}>
            {ageText(i.ageDays)}{stale ? " · 지연" : ""}
          </span>
        )}
        {group === "MY_DRAFT" && (
          <Link
            href={`/admin/accounts?focus=${i.rawId}`}
            className="shrink-0 text-xs font-semibold bg-blue-600 text-white px-3 py-2 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            <Mail aria-hidden className="mr-1 inline size-3.5" /> 발송
          </Link>
        )}
        {group === "MY_PAY" && (
          i.paymentLink ? (
            <a
              href={i.paymentLink}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 text-xs font-semibold bg-red-600 text-white px-3 py-2 rounded-lg hover:bg-red-700 transition-colors whitespace-nowrap"
            >
              결제 열기
            </a>
          ) : i.source === "account" ? (
            <Link
              href={`/admin/accounts?focus=${i.rawId}`}
              className="shrink-0 text-xs font-semibold border text-slate-600 px-3 py-2 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              상세
            </Link>
          ) : null
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {confirmationDialog}
      <PageHeader title="대시보드" actions={
        <Link href="/admin/accounts?new=1" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-ink px-4 text-sm font-semibold text-white hover:bg-blue-700">
          <Plus className="size-4" aria-hidden /> 새 계정 요청
        </Link>
      } />
      <section aria-label="주문 현황" className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-slate-200 lg:grid-cols-4">
        <SummaryLink href={myTurnHref} label="지금 내 차례" value={myTurnCount} priority={myTurnCount > 0}>
          발송 대기 {myDrafts.length} · 결제 {mePay.length}
        </SummaryLink>
        <SummaryLink href={hqHref} label="본사 차례" value={jonWaiting.length + jonInvoice.length}>
          Jon 처리 {jonWaiting.length} · Cailie 인보이스 {jonInvoice.length}
          {buckets.BATCH_WAIT.length > 0 && (
            <span className="block">청구 묶음 대기 {buckets.BATCH_WAIT.length}건 제외</span>
          )}
        </SummaryLink>
        <SummaryLink href={paymentsHref} label="결제 예정 금액" value={outstanding > 0 ? `$${outstanding.toLocaleString()}` : "—"}>
          인보이스 {mePay.length}건{nearestDueLabel ? ` · 최근접 ${nearestDueLabel}` : ""}
        </SummaryLink>
        <SummaryLink href="/admin/insights" label="이번 달 업그레이드" value={`${monthlyUpgrades?.teachers ?? 0}명`}>
          {monthlyUpgrades?.schools ?? 0}개교 · 인사이트
        </SummaryLink>
      </section>

      {(billingCycleIssueCount > 0 || (billingCycleStatusCounts.ready || 0) > 0) && (
        <Link href="/admin/accounts" className={`block rounded-xl border px-4 py-3 text-sm ${billingCycleIssueCount > 0 ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
          <strong>통합 청구</strong> · 발송 대기 {billingCycleStatusCounts.ready || 0}개 · 확인 필요 {billingCycleIssueCount}개
          <span className="float-right text-xs underline">원장 확인</span>
        </Link>
      )}

      {/* ── 메인 2컬럼 ── */}
      <div className="grid grid-cols-1 gap-5 items-start lg:grid-cols-[minmax(0,1.5fr)_minmax(310px,1fr)]">
        {/* 좌측: 오늘 할 일 */}
        <div className="space-y-4">
          <details open id="dashboard-tasks" className="bg-white rounded-2xl border overflow-hidden group">
            <summary className="flex items-center gap-2.5 px-4 md:px-5 py-3.5 border-b cursor-pointer list-none [&::-webkit-details-marker]:hidden select-none">
              <h2 className="font-bold text-ink text-base">오늘 할 일</h2>
              <span className="text-[11px] font-bold text-slate-500 bg-slate-100 rounded-full px-2.5 py-0.5 tabular-nums">{todoCount}</span>
              <span className="ml-auto flex items-center gap-2">
                <Link href="/admin/accounts" onClick={(e) => e.stopPropagation()} className="text-xs text-blue-600 hover:underline font-medium">전체 보기 →</Link>
                <ChevronDown aria-hidden className="size-4 text-slate-500 transition-transform group-open:rotate-180" />
              </span>
            </summary>

            {todoCount === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-600"><CheckCheck aria-hidden className="mx-auto mb-2 size-6 text-teal-700" />오늘 할 일이 없습니다.</div>
            ) : (
              <>
                {myTurnCount > 0 && (
                  <div id="my-tasks" className="scroll-mt-20 flex items-center gap-1.5 px-4 md:px-5 pt-4 pb-2 text-xs font-bold text-blue-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-700" />내 차례
                  </div>
                )}
                {myDrafts.map((i) => renderBillingRow(i, "MY_DRAFT"))}
                <div id="payment-tasks" className="scroll-mt-20">{mePay.map((i) => renderBillingRow(i, "MY_PAY"))}</div>

                {jonTurnItems.length > 0 && (
                  <div id="hq-tasks" className="scroll-mt-20 flex items-center gap-1.5 px-4 md:px-5 pt-4 pb-2 text-xs font-bold text-purple-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-700" />본사 차례
                    <span className="font-medium normal-case tracking-normal text-slate-500">· 3일 이상 대기 시 표시</span>
                  </div>
                )}
                {jonTurnItems.map((i) => renderBillingRow(i, "JON"))}


                {approvalQueue.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 px-4 md:px-5 pt-4 pb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" />교사 등록 승인 대기
                    </div>
                    {(() => {
                      const allChecked = approvalSelected.size === approvalQueue.length && approvalQueue.length > 0;
                      return (
                        <button
                          type="button"
                          onClick={() => setApprovalSelected(allChecked ? new Set() : new Set(approvalQueue.map((t) => t.id)))}
                          className="text-xs font-medium text-blue-700 hover:text-blue-700 hover:underline"
                        >
                          {allChecked ? "전체 해제" : "전체 선택"}
                        </button>
                      );
                    })()}
                    <div className="ml-auto flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={approving}
                        onClick={() => reviewHqTeacher(approvalSelected.size > 0 ? [...approvalSelected] : approvalQueue.map((t) => t.id), "approve")}
                        className="text-xs font-semibold bg-teal-700 text-white px-2.5 py-2 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                      >
                        {approving ? "처리 중..." : approvalSelected.size > 0 ? `선택 ${approvalSelected.size}명 승인` : `전체 ${approvalQueue.length}명 승인`}
                      </button>
                      {approvalSelected.size > 0 && (
                        <button
                          type="button"
                          disabled={approving}
                          onClick={() => reviewHqTeacher([...approvalSelected], "reject")}
                          className="text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200 px-2.5 py-1 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors"
                        >
                          거절
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {approvalSchools.map((group) => {
                  const school = group.teachers[0];
                  const tc = teamColorMap[school.schoolTeam || ""] || { bg: "bg-slate-50", text: "text-slate-600", dot: "bg-slate-400", border: "border-slate-200" };
                  return (
                    <div key={school.schoolId}>
                      <div className="flex flex-wrap items-center gap-2 px-4 md:px-5 py-2 border-t bg-slate-50/60">
                        <span className="text-[13px] font-extrabold text-slate-900">{school.schoolName}</span>
                        {school.schoolTeam && <span className={`text-[11px] px-2 py-0.5 rounded-full ${tc.bg} ${tc.text} border ${tc.border}`}>{school.schoolTeam}</span>}
                        <span className="text-xs text-slate-500">{group.teachers.length}명</span>
                        <div className="ml-auto flex items-center">
                          {school.schoolBillingAccountRequestId ? (
                            <Link
                              href={`/admin/accounts?focus=${school.schoolBillingAccountRequestId}`}
                              className="shrink-0 text-xs font-medium text-blue-700 hover:underline"
                              title="이 학교는 이미 학교 청구 요청이 있습니다 — 일반 승인으로 처리됩니다"
                            >
                              학교 청구 #{school.schoolBillingAccountRequestId}
                            </Link>
                          ) : (
                            <label
                              className="shrink-0 flex items-center gap-1 text-[11px] font-medium text-amber-700 cursor-pointer select-none"
                              title="신규 학교: 승인 시 학교 계정 청구 요청을 만들어 통합 청구로 보냅니다 (학교당 최초 1회)"
                            >
                              <input
                                type="checkbox"
                                checked={paymentRequiredSchools.has(school.schoolId)}
                                onChange={() => togglePaymentRequired(school.schoolId)}
                                className="w-3.5 h-3.5 accent-amber-600 cursor-pointer"
                              />
                              결제 필요
                            </label>
                          )}
                        </div>
                      </div>
                      {group.teachers.map((teacher) => {
                        const regDays = daysSince(teacher.createdAt) ?? 0;
                        return (
                          <div key={teacher.id} className="flex flex-wrap items-center gap-2.5 px-4 md:pl-8 md:pr-5 py-3 border-t hover:bg-slate-50/70">
                            <input
                              type="checkbox"
                              checked={approvalSelected.has(teacher.id)}
                              onChange={() => toggleApproval(teacher.id)}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                              aria-label={`${teacher.email} 선택`}
                            />
                            <div className="min-w-0 flex-1 basis-40">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-slate-900 truncate">{teacher.name}</span>
                                <span className="text-xs text-slate-600 [overflow-wrap:anywhere]">{teacher.email}</span>
                              </div>
                              <div className="text-xs text-slate-600 mt-1 [overflow-wrap:anywhere]">
                                {teacher.emailVerifiedAt ? "이메일 인증됨" : "미인증(레거시)"}
                                {teacher.escalatedAt ? " · 학교 관리자 무응답 → 본사 이관" : ""}
                              </div>
                            </div>
                            <span className={`text-[11px] shrink-0 tabular-nums ${regDays >= 3 ? "text-red-600 font-bold" : "text-slate-500"}`}>{ageText(regDays)}</span>
                            <div className="ml-auto flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={approving}
                                onClick={() => reviewHqTeacher([teacher.id], "approve")}
                                className="text-xs font-semibold bg-teal-700 text-white px-3 py-2 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                              >
                                ✓ 승인
                              </button>
                              <button
                                type="button"
                                disabled={approving}
                                onClick={() => reviewHqTeacher([teacher.id], "reject")}
                                className="text-xs font-semibold bg-red-50 text-red-700 border border-red-200 px-3 py-2 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors"
                              >
                                거절
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </>
            )}
            {batchWaitCycles.map((cycle) => (
              <Link
                key={cycle.code}
                href="/admin/accounts"
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 md:px-5 py-2.5 border-t bg-slate-50/60 hover:bg-slate-100/70 text-[12px] text-slate-600"
              >
                <span className="whitespace-nowrap text-xs font-bold text-slate-500">청구 묶음 대기</span>
                <span className="whitespace-nowrap font-mono font-semibold text-slate-700">{cycle.code}</span>
                <span className="whitespace-nowrap tabular-nums">{cycle.count}건</span>
                <span className="ml-auto whitespace-nowrap text-slate-500">
                  {formatCycleDeadline(cycle.periodEnd)} 마감 후 Cailie에게 발송
                </span>
              </Link>
            ))}
          </details>

          {/* Jon 발송 대기 큐 (교사 업그레이드) — 기존 기능 유지 */}
          {needUpgrade > 0 && (
            <div className="bg-white rounded-2xl border overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 md:px-5 py-3 md:py-4 border-b">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="font-bold text-slate-900">업그레이드 발송 대기</h2>
                  <span className="text-xs font-medium text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">{needUpgrade}명</span>
                  {allPendingIds.length > 0 && (() => {
                    const allChecked = selectedIds.size === allPendingIds.length && allPendingIds.length > 0;
                    return (
                      <button
                        type="button"
                        onClick={() => setSelectedIds(allChecked ? new Set() : new Set(allPendingIds))}
                        className="text-xs font-medium text-blue-700 hover:text-blue-700 hover:underline"
                      >
                        {allChecked ? "전체 해제" : "전체 선택"}
                      </button>
                    );
                  })()}
                  {selectedIds.size > 0 && (
                    <span className="text-xs text-slate-500">{selectedIds.size}명 선택됨</span>
                  )}
                </div>
                {allPendingIds.length > 0 && (
                  <button onClick={sendSelected} disabled={sending || targetIds.length === 0}
                    className="text-xs font-semibold bg-slate-900 text-white px-4 py-2 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors w-full sm:w-auto">
                    {sending ? "발송 중..." : selectedIds.size > 0 ? `선택한 ${targetIds.length}명 Jon에게 발송` : `전체 ${allPendingIds.length}명 Jon에게 발송`}
                  </button>
                )}
              </div>
              <div className="divide-y max-h-[400px] overflow-y-auto">
                {upgradeNeeded.map((school) => {
                  const tc = teamColorMap[school.team || ""] || { bg: "bg-slate-50", text: "text-slate-600", dot: "bg-slate-400", border: "border-slate-200" };
                  const schoolPendingIds = school.needTeachers.filter((t) => t.status === "pending").map((t) => t.id);
                  const selectedInSchool = schoolPendingIds.filter((id) => selectedIds.has(id)).length;
                  const allSelected = schoolPendingIds.length > 0 && selectedInSchool === schoolPendingIds.length;
                  const someSelected = selectedInSchool > 0 && !allSelected;
                  const maxSentDays = school.needTeachers
                    .filter((t) => t.status === "sent")
                    .map((t) => daysSince(t.notifiedAt))
                    .filter((d): d is number => d !== null)
                    .reduce((max, d) => Math.max(max, d), 0);
                  const stale = maxSentDays >= 3;
                  return (
                    <div key={school.id} className="px-4 md:px-5 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-2">
                        {schoolPendingIds.length > 0 && (
                          <input
                            type="checkbox"
                            checked={allSelected}
                            ref={(el) => { if (el) el.indeterminate = someSelected; }}
                            onChange={() => toggleSchool(schoolPendingIds, allSelected)}
                            className="w-3.5 h-3.5 accent-slate-900 cursor-pointer"
                            aria-label={`${school.name} 전체 선택`}
                          />
                        )}
                        <span className="text-sm font-semibold text-slate-900">{school.nameEn || school.name}</span>
                        {school.nameEn && <span className="text-xs text-slate-500">{school.name}</span>}
                        {school.team && <span className={`text-[11px] px-2 py-0.5 rounded-full ${tc.bg} ${tc.text} border ${tc.border}`}>{school.team}</span>}
                        {stale && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200 font-bold" title={`Jon에게 발송 후 ${maxSentDays}일 경과 — 리마인드 필요`}>
                            {maxSentDays}일째 대기
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {school.needTeachers.map((teacher) => {
                          const selectable = teacher.status === "pending";
                          const isSelected = selectedIds.has(teacher.id);
                          return (
                            <label
                              key={teacher.id}
                              title={teacher.email}
                              className={`inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-lg truncate max-w-[200px] sm:max-w-none transition-colors ${
                                !selectable
                                  ? "bg-blue-50 text-blue-700 border border-blue-200 cursor-not-allowed"
                                  : isSelected
                                    ? "bg-slate-900 text-white border border-slate-900 cursor-pointer"
                                    : "bg-amber-50 text-amber-700 border border-amber-200 cursor-pointer hover:bg-amber-100"
                              }`}
                            >
                              {selectable && (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleId(teacher.id)}
                                  className="w-3 h-3 accent-white cursor-pointer"
                                  aria-label={`${teacher.email} 선택`}
                                />
                              )}
                              <span className="truncate">{teacher.email}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 우측: 파이프라인 + 실패 메일 + 활동 피드 */}
        <div className="space-y-4">
          <section className="bg-white rounded-2xl border overflow-hidden">
            <div className="flex items-center justify-between px-4 md:px-5 py-3.5 border-b">
              <h2 className="font-bold text-ink text-base">계정 요청 진행 상황</h2>
              <Link href="/admin/accounts" className="text-xs text-blue-600 hover:underline font-medium">계정 요청 →</Link>
            </div>
            <div className="grid grid-cols-5 gap-1 px-2.5 py-4">
              {PIPE_STAGES.map((stage) => {
                const count = billingStatusCounts?.[stage.value] ?? 0;
                const stalled = stage.value !== "paid" && items.some(
                  (i) => i.source === "account" && i.status === stage.value && i.ageDays >= 3
                );
                return (
                  <Link
                    key={stage.value}
                    href={`/admin/accounts?filter=${stage.value}`}
                    className={`rounded-lg py-3 text-center transition-colors ${stalled ? "bg-red-50 hover:bg-red-100" : "bg-slate-50 hover:bg-slate-100"}`}
                    title={stalled ? "3일 이상 대기 중인 건 있음" : undefined}
                  >
                    <div className={`text-lg font-extrabold tabular-nums leading-tight ${stalled ? "text-red-600" : "text-slate-900"}`}>{count}</div>
                    <div className="text-[11px] font-medium whitespace-nowrap text-slate-600">{stage.label}</div>
                  </Link>
                );
              })}
            </div>
            <div className="flex justify-between px-5 pb-4 text-xs text-slate-600">
              <span>← 내가 보냄</span><span>Jon 처리</span><span>결제 →</span>
            </div>
          </section>

          {/* 실패 메일 배너 — 활동 피드 위 */}
          {recentFailedEmails && recentFailedEmails.length > 0 && (
            <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-4">
              <div className="flex items-start gap-3">
                <CircleAlert aria-hidden className="size-5 shrink-0 text-rose-700" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-sm font-bold text-red-900">최근 메일 발송 실패 {recentFailedEmails.length}건</p>
                    <span className="text-[11px] text-red-600">최근 10건 표시</span>
                  </div>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {recentFailedEmails.map((f) => (
                      <div key={f.id} className="flex flex-wrap items-center gap-2 text-xs bg-white rounded px-2 py-1 border border-red-100">
                        <span className="font-mono text-red-700 shrink-0">{f.kind}</span>
                        <span className="text-slate-600 truncate flex-1 basis-24" title={f.subject}>{f.subject}</span>
                        <span className="font-mono text-slate-600 [overflow-wrap:anywhere]">→ {f.toEmail}</span>
                        <span className="text-slate-500 shrink-0">{new Date(f.createdAt).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 활동 피드 */}
          <section className="bg-white rounded-2xl border overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 md:px-5 py-3.5 border-b">
              <h2 className="font-bold text-ink text-base">활동</h2>
              <span className="text-[11px] font-bold text-slate-500 bg-slate-100 rounded-full px-2.5 py-0.5">최근 {activity?.length ?? 0}건</span>
            </div>
            {!activity || activity.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-slate-500">최근 활동이 없습니다.</div>
            ) : (
              <ul>
                {activity.map((a, idx) => {
                  const dot = a.type === "confirm"
                    ? "bg-purple-500"
                    : a.status === "failed"
                      ? "bg-red-500"
                      : a.kind === "account_email" || a.kind === "batch_notification"
                        ? "bg-blue-500"
                        : "bg-emerald-500";
                  return (
                    <li key={a.id} className={`flex gap-2.5 px-4 md:px-5 py-2 text-xs ${idx > 0 ? "border-t" : ""}`}>
                      <span className="text-slate-500 tabular-nums whitespace-nowrap w-11 shrink-0">{feedTime(a.at, loadedAt)}</span>
                      <span className={`w-2 h-2 rounded-full mt-1 shrink-0 ${dot}`} />
                      {a.type === "confirm" ? (
                        <span className="text-slate-500 min-w-0 truncate" title={a.schoolName || ""}>
                          Jon이 <b className="text-slate-900 font-semibold">{a.schoolNameEn || a.schoolName}</b> 확인
                        </span>
                      ) : (
                        <span className="text-slate-500 min-w-0 truncate" title={a.subject || ""}>
                          <b className="text-slate-900 font-semibold">{a.toEmail}</b> {EMAIL_KIND_LABEL[a.kind || ""] || a.kind} {a.status === "failed" ? "발송 실패" : "발송 성공"}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* ── 하단: 전체 현황 접기 카드 ── */}
      <details className="bg-white rounded-2xl border overflow-hidden group">
        <summary className="flex items-center gap-2 px-4 md:px-5 py-3.5 cursor-pointer font-bold text-ink text-base list-none [&::-webkit-details-marker]:hidden select-none">
          <ChartColumn aria-hidden className="size-4 text-blue-600" /> 전체 현황 (팀 · 지역 · 누적)
          <svg className="w-4 h-4 text-slate-500 ml-auto transition-transform group-open:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </summary>
        <div className="border-t px-4 md:px-5 py-4 space-y-4">
          {/* 누적 통계 */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900">{stats.totalSchools}</p>
              <p className="text-xs text-slate-500">등록 학교</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900">{stats.totalTeachers}</p>
              <p className="text-xs text-slate-500">누적 교사</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900">{upgradeRate}%</p>
              <p className="text-xs text-slate-500">확정률 ({stats.confirmed}/{stats.totalTeachers})</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900">{teamGroups.reduce((sum, group) => sum + group.teacherCount, 0)}</p>
              <p className="text-xs text-slate-500">공동구매 ({teamGroups.length}팀 · {teamGroups.reduce((sum, group) => sum + group.schoolCount, 0)}교)</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-lg font-extrabold tabular-nums text-slate-900">{stats.individual}</p>
              <p className="text-xs text-slate-500">개별구매</p>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-4 items-start">
            {/* 팀별 */}
            <div className="rounded-xl border overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b bg-slate-50/60">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-slate-900 text-sm">공동구매팀</h3>
                  <span className="text-xs text-slate-500">{teamGroups.length}팀</span>
                </div>
                <Link href="/admin/schools" className="text-xs text-blue-600 hover:underline">전체 보기</Link>
              </div>
              <div className="divide-y">
                {teamGroups.map((group) => {
                  const tc = teamColorMap[group.team] || { bg: "bg-slate-50", text: "text-slate-600", dot: "bg-slate-400", border: "border-slate-200" };
                  const rate = group.teacherCount > 0 ? Math.round((group.confirmedCount / group.teacherCount) * 100) : 0;
                  const isOpen = expandedTeam === group.team;

                  return (
                    <div key={group.team}>
                      <button
                        type="button"
                        className="w-full flex flex-wrap items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-50/80 transition-colors"
                        onClick={() => setExpandedTeam(isOpen ? null : group.team)}
                      >
                        <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${tc.dot}`} />
                        <span className="font-semibold text-sm text-slate-900 w-20 shrink-0">{group.team}</span>
                        <span className="text-xs text-slate-500">{group.schoolCount}교</span>
                        <div className="ml-auto flex items-center gap-2">
                          <span className="text-xs font-mono text-slate-500">{group.confirmedCount}/{group.teacherCount}</span>
                          <div className="h-1.5 w-16 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${rate}%` }} />
                          </div>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${rate === 100 ? "text-emerald-600 bg-emerald-50 border-emerald-200" : "text-amber-600 bg-amber-50 border-amber-200"}`}>{rate === 100 ? "완성" : `${rate}%`}</span>
                          <svg className={`w-4 h-4 text-slate-300 transition-transform shrink-0 ${isOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      </button>
                      {isOpen && (
                        <div className="bg-slate-50/60 border-t px-4 py-2 divide-y divide-slate-100">
                          {group.schools.map((school) => (
                            <div key={school.id} className="py-2">
                              <div className="flex items-center gap-2">
                                <span className={`w-1.5 h-1.5 rounded-full ${school.teacherCount > 0 && school.confirmedCount === school.teacherCount ? "bg-emerald-400" : school.teacherCount > 0 ? "bg-amber-400" : "bg-slate-300"}`} />
                                <span className="text-xs font-medium text-slate-800">{school.name}</span>
                                <span className="text-xs text-slate-500">{school.nameEn}</span>
                                <span className="text-[11px] font-mono text-slate-500 ml-auto">{school.confirmedCount}/{school.teacherCount}</span>
                              </div>
                              {(school.pendingCount > 0 || school.sentCount > 0) && (
                                <div className="flex gap-1 ml-3.5 mt-1.5">
                                  {school.pendingCount > 0 && <span className="text-[11px] bg-amber-50 text-amber-600 border border-amber-200 rounded px-1.5 py-0.5">대기 {school.pendingCount}</span>}
                                  {school.sentCount > 0 && <span className="text-[11px] bg-blue-50 text-blue-600 border border-blue-200 rounded px-1.5 py-0.5">발송 {school.sentCount}</span>}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4">
              {/* 지역별 */}
              <div className="rounded-xl border overflow-hidden">
                <div className="px-4 py-3 border-b bg-slate-50/60">
                  <h3 className="font-bold text-slate-900 text-sm">지역별</h3>
                </div>
                <div className="px-4 py-3">
                  <div className="space-y-2">
                    {regions.map((region) => (
                      <div key={region.region} className="flex items-center gap-3">
                        <span className="text-xs text-slate-600 w-8">{region.region}</span>
                        <div className="flex-1 h-4 rounded-full bg-slate-50 overflow-hidden">
                          <div className="h-full bg-gradient-to-r from-blue-100 to-blue-200 rounded-full flex items-center justify-end pr-2 transition-all"
                            style={{ width: `${(region.teachers / maxRegionTeachers) * 100}%`, minWidth: "40px" }}>
                            <span className="text-[9px] font-medium text-blue-700">{region.teachers}</span>
                          </div>
                        </div>
                        <span className="text-xs text-slate-500 w-8 text-right">{region.schools}교</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Jon 확인 내역 (최근 배치) */}
              {recentBatches.length > 0 && (
                <div className="rounded-xl border overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b bg-slate-50/60">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <h3 className="font-bold text-slate-900 text-sm">Jon 확인 내역</h3>
                    </div>
                    <span className="text-xs text-slate-500">최근 {recentBatches.length}건</span>
                  </div>
                  <div className="divide-y">
                    {recentBatches.map((batch) => {
                      const when = batch.confirmedAt ? new Date(batch.confirmedAt) : null;
                      const rel = when ? Math.max(0, Math.floor((loadedAt - when.getTime()) / 60000)) : null;
                      const relText = rel === null ? "—" : rel < 1 ? "방금" : rel < 60 ? `${rel}분 전` : rel < 1440 ? `${Math.floor(rel / 60)}시간 전` : `${Math.floor(rel / 1440)}일 전`;
                      return (
                        <div key={batch.id} className="px-4 py-3">
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900">+{batch.count}명 upgraded</span>
                              <span className="text-xs text-slate-500">{batch.schools.length}교</span>
                            </div>
                            <span className="text-xs text-slate-500" title={when?.toLocaleString("ko-KR") || ""}>{relText}</span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {batch.schools.slice(0, 4).map((school) => (
                              <span key={school.name} className="text-[11px] bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-1.5 py-0.5">
                                {school.nameEn || school.name} <span className="text-emerald-500/70">×{school.count}</span>
                              </span>
                            ))}
                            {batch.schools.length > 4 && <span className="text-xs text-slate-500 self-center">+{batch.schools.length - 4}</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 최근 등록 */}
              <div className="rounded-xl border overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b bg-slate-50/60">
                  <h3 className="font-bold text-slate-900 text-sm">최근 등록</h3>
                  <Link href="/admin/teachers" className="text-xs text-blue-600 hover:underline">전체 보기</Link>
                </div>
                <div className="divide-y">
                  {recentTeachers.map((teacher) => {
                    const sc: Record<string, string> = { upgraded: "bg-emerald-400", pending: "bg-amber-400", sent: "bg-blue-400", individual: "bg-violet-400" };
                    return (
                      <div key={teacher.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50/80 transition-colors">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${sc[teacher.status] || "bg-slate-300"}`} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-slate-800 truncate">{teacher.name}</p>
                          <p className="text-xs text-slate-500 font-mono truncate">{teacher.email}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs text-slate-500 truncate max-w-[120px]">{teacher.schoolName}</p>
                          <p className="text-[11px] text-slate-300">
                            {new Date(teacher.createdAt).toLocaleDateString("ko-KR", { month: "short", day: "numeric" })}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </details>

      {/* 상태 메시지 토스트 */}
      {message && (
        <div className={`fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-4 right-4 max-w-[calc(100vw-2rem)] px-4 py-2 rounded-lg text-sm font-medium shadow-lg z-50 ${message.includes("완료") ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`}>
          {message}
        </div>
      )}
    </div>
  );
}
