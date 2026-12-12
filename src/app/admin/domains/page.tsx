"use client";

import { Globe, Trash2 } from "lucide-react";

import { useState } from "react";
import { useAdminQuery } from "@/components/admin/use-admin-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader, EmptyState, Spinner, Card } from "@/components/admin/ui";
import { STATUS_CHIP } from "@/lib/status";

interface DomainRequest {
  id: number;
  schoolName: string;
  schoolNameEn: string | null;
  domain: string;
  team: string | null;
  note: string | null;
  status: string;
  invoiceNumber: string | null;
  invoiceAmount: string | null;
  invoiceDueDate: string | null;
  paymentLink: string | null;
  paymentDate: string | null;
  paymentMethod: string | null;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const STATUSES = [
  { value: "pending", label: "Jon 처리대기", color: STATUS_CHIP.pending },
  { value: "done", label: "활성화 완료", color: STATUS_CHIP.done },
  { value: "invoiced", label: "인보이스 발행", color: STATUS_CHIP.invoiced },
  { value: "paid", label: "결제 완료", color: STATUS_CHIP.paid },
];

function fmtMD(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}

export default function DomainsPage() {
  const [editing, setEditing] = useState<DomainRequest | null>(null);
  const [msg, setMsg] = useState("");

  const { data, loading, refresh: load } = useAdminQuery<DomainRequest[]>(
    "/api/domain-requests", "도메인 요청을 불러오지 못했습니다.", setMsg,
  );
  const rows = data ?? [];

  async function updateRow(id: number, patch: Partial<DomainRequest>) {
    const res = await fetch("/api/domain-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", id, ...patch }),
    });
    if (res.ok) { await load(); setMsg("저장됨"); setTimeout(() => setMsg(""), 1500); }
  }

  async function deleteRow(id: number) {
    if (!confirm("이 도메인 요청을 삭제할까요?")) return;
    await fetch("/api/domain-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id }) });
    await load();
  }

  if (loading) return <Spinner />;
  if (!data) return <p role="alert" className="text-sm text-rose-700">도메인 요청을 불러오지 못했습니다.</p>;

  return (
    <div className="space-y-4">
      <PageHeader
        title="도메인 유료 등록"
        actions={msg ? <span className="text-xs text-emerald-600 font-medium">{msg}</span> : undefined}
      >
        <span><strong className="text-slate-900 text-sm">{rows.length}</strong> 건</span>
      </PageHeader>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Globe} title="아직 도메인 요청이 없습니다"
            hint='학교 관리에서 도메인 입력 후 "Jon에게 유료 등록 요청" 버튼으로 생성하세요.' />
        </Card>
      ) : (
        <div className="bg-white rounded-2xl border divide-y">
          {rows.map((r) => {
            const st = STATUSES.find((s) => s.value === r.status);
            return (
              <div key={r.id} className="px-4 py-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-sm font-bold text-blue-700 break-all">@{r.domain}</span>
                  <span className="text-sm text-slate-700">{r.schoolNameEn || r.schoolName}</span>
                  {r.team && <span className="text-xs text-slate-600">{r.team}</span>}
                  <select
                    aria-label={`${r.domain} 처리 상태`} value={r.status}
                    onChange={(e) => updateRow(r.id, { status: e.target.value })}
                    className={`ml-auto min-h-9 text-xs font-medium rounded-md px-2 py-1 border-0 cursor-pointer ${st?.color || "bg-slate-100"}`}
                  >
                    {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                  <button onClick={() => setEditing(editing?.id === r.id ? null : r)} className="min-h-9 rounded-lg px-2 text-xs text-slate-700 hover:bg-slate-50">
                    {editing?.id === r.id ? "닫기" : "인보이스"}
                  </button>
                  <button onClick={() => deleteRow(r.id)} aria-label={`${r.domain} 삭제`} className="grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-red-50 hover:text-red-600"><Trash2 aria-hidden className="size-4" /></button>
                </div>
                <div className="flex flex-wrap gap-3 mt-1 text-xs text-slate-600">
                  <span>요청 {fmtMD(r.createdAt)}</span>
                  {r.confirmedAt && <span className="text-blue-500">활성화 {fmtMD(r.confirmedAt)}</span>}
                  {r.invoiceNumber && <span className="text-indigo-500">#{r.invoiceNumber} {r.invoiceAmount}</span>}
                  {r.paymentDate && <span className="text-emerald-600">✓ 결제 {r.paymentDate}</span>}
                </div>

                {editing?.id === r.id && (
                  <div className="mt-3 grid grid-cols-2 gap-2 bg-slate-50 rounded-lg p-3">
                    <div className="space-y-1"><Label className="text-xs">인보이스 번호</Label><Input defaultValue={r.invoiceNumber || ""} onBlur={(e) => e.target.value !== (r.invoiceNumber || "") && updateRow(r.id, { invoiceNumber: e.target.value })} className="h-10 bg-white text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">금액</Label><Input defaultValue={r.invoiceAmount || ""} placeholder="$240.00" onBlur={(e) => e.target.value !== (r.invoiceAmount || "") && updateRow(r.id, { invoiceAmount: e.target.value })} className="h-10 bg-white text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">결제 기한</Label><Input defaultValue={r.invoiceDueDate || ""} placeholder="2026-06-30" onBlur={(e) => e.target.value !== (r.invoiceDueDate || "") && updateRow(r.id, { invoiceDueDate: e.target.value })} className="h-10 bg-white text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">결제 링크</Label><Input defaultValue={r.paymentLink || ""} onBlur={(e) => e.target.value !== (r.paymentLink || "") && updateRow(r.id, { paymentLink: e.target.value })} className="h-10 bg-white text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">결제일</Label><Input defaultValue={r.paymentDate || ""} placeholder="2026-06-15" onBlur={(e) => e.target.value !== (r.paymentDate || "") && updateRow(r.id, { paymentDate: e.target.value })} className="h-10 bg-white text-sm" /></div>
                    <div className="space-y-1"><Label className="text-xs">결제 수단</Label><Input defaultValue={r.paymentMethod || ""} onBlur={(e) => e.target.value !== (r.paymentMethod || "") && updateRow(r.id, { paymentMethod: e.target.value })} className="h-10 bg-white text-sm" /></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
