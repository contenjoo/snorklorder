"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ChartColumn, Globe, Inbox, Plus, ReceiptText, School, SearchIcon, Users } from "lucide-react";
import { compactSchoolName } from "@/lib/school-search";
import { toChoseong, isChoseongQuery } from "@/lib/hangul";

// ── 데이터셋 ──────────────────────────────────────────────────────────────
// /api/admin/search 가 전 엔티티를 한 번에 내려준다. 모듈 캐시로 팔레트를
// 다시 열어도 재요청하지 않는다 (30초 TTL).

interface SchoolRow { id: number; name: string; nameEn: string | null; code: string; team: string | null; domain: string | null }
interface TeacherRow { id: number; name: string; email: string; subject: string | null; status: string; schoolId: number; schoolName: string }
interface AccountRow { id: number; schoolName: string; schoolNameEn: string | null; emails: string; status: string; type: string }
interface DomainRow { id: number; schoolName: string; domain: string; status: string }
interface RequestRow { id: number; name: string; contactEmail: string; status: string }
interface Dataset { schools: SchoolRow[]; teachers: TeacherRow[]; accounts: AccountRow[]; domains: DomainRow[]; requests: RequestRow[] }

let _cache: { data: Dataset; at: number } | null = null;
let _inflight: Promise<Dataset> | null = null;
const TTL = 30_000;

async function loadDataset(): Promise<Dataset> {
  if (_cache && Date.now() - _cache.at < TTL) return _cache.data;
  if (!_inflight) {
    _inflight = fetch("/api/admin/search")
      .then((r) => {
        if (!r.ok) throw new Error("검색 데이터를 불러오지 못했습니다.");
        return r.json();
      })
      .then((data: Dataset) => { _cache = { data, at: Date.now() }; return data; })
      .finally(() => { _inflight = null; });
  }
  return _inflight;
}

// ── 아이템 모델 ───────────────────────────────────────────────────────────

interface Item {
  key: string;
  section: string;
  icon: keyof typeof actionIcons;
  title: string;
  titleEn?: string | null;
  meta?: string | null;
  mono?: string | null; // 이메일 등 고정폭 표기
  href: string;
  score: number;
}

const ACTIONS: Omit<Item, "score">[] = [
  { key: "a-new", section: "액션", icon: "add", title: "새 계정 요청", href: "/admin/accounts?new=1" },
  { key: "a-acc", section: "액션", icon: "account", title: "계정 요청으로 이동", href: "/admin/accounts" },
  { key: "a-sch", section: "액션", icon: "school", title: "학교 관리로 이동", href: "/admin/schools" },
  { key: "a-tea", section: "액션", icon: "teacher", title: "교사 관리로 이동", href: "/admin/teachers" },
  { key: "a-dom", section: "액션", icon: "domain", title: "도메인 유료 등록", href: "/admin/domains" },
  { key: "a-req", section: "액션", icon: "request", title: "학교 등록 요청", href: "/admin/requests" },
  { key: "a-ins", section: "액션", icon: "insights", title: "인사이트 — 학교급·과목·추이", href: "/admin/insights" },
  { key: "a-lv-e", section: "액션", icon: "teacher", title: "초등 교사만 보기", href: "/admin/teachers?level=초" },
  { key: "a-lv-m", section: "액션", icon: "teacher", title: "중학교 교사만 보기", href: "/admin/teachers?level=중" },
  { key: "a-lv-h", section: "액션", icon: "teacher", title: "고등학교 교사만 보기", href: "/admin/teachers?level=고" },
];

const actionIcons = {
  add: Plus, account: ReceiptText, school: School, teacher: Users,
  domain: Globe, request: Inbox, insights: ChartColumn,
};

const STATUS_KO: Record<string, string> = {
  pending: "대기", sent: "발송", upgraded: "확정", individual: "개별",
  draft: "작성 중", processed: "처리 완료", invoiced: "인보이스", paid: "결제 완료",
  approved: "승인", rejected: "반려", done: "완료",
};

// ── 매칭·랭킹 ─────────────────────────────────────────────────────────────
// 필드별 가중치 × 매치 위치(접두 > 중간)로 점수. 초성 쿼리는 초성열에 매칭.

function fieldScore(field: string | null | undefined, q: string, cho: boolean, weight: number): number {
  if (!field) return 0;
  const hay = cho ? toChoseong(field) : field.toLowerCase();
  const idx = hay.indexOf(q);
  if (idx < 0) return 0;
  return weight + (idx === 0 ? 40 : 0) - Math.min(idx, 20);
}

function searchAll(ds: Dataset, rawQuery: string): Item[] {
  const cho = isChoseongQuery(rawQuery);
  const q = cho ? rawQuery.replace(/\s/g, "") : rawQuery.toLowerCase();
  const schoolQuery = compactSchoolName(q);
  const schoolScore = (name: string | null, weight: number) => fieldScore(compactSchoolName(name), schoolQuery, cho, weight);
  const out: Item[] = [];

  for (const a of ACTIONS) {
    const s = fieldScore(a.title, q, cho, 50);
    if (s > 0) out.push({ ...a, score: s + 100 });
  }
  for (const s of ds.schools) {
    const sc = Math.max(
      schoolScore(s.name, 100), schoolScore(s.nameEn, 70),
      fieldScore(s.code, q, cho, 60), fieldScore(s.domain, q, cho, 60),
      fieldScore(s.team, q, cho, 40),
    );
    if (sc > 0) out.push({
      key: `s-${s.id}`, section: "학교", icon: "school", title: s.name, titleEn: s.nameEn,
      meta: s.team, href: `/admin/schools?focus=${s.id}`, score: sc + 30,
    });
  }
  for (const t of ds.teachers) {
    const sc = Math.max(
      fieldScore(t.name, q, cho, 90), fieldScore(t.email, q, cho, 80),
      fieldScore(t.subject, q, cho, 70), schoolScore(t.schoolName, 30),
    );
    if (sc > 0) out.push({
      key: `t-${t.id}`, section: "교사", icon: "teacher", title: t.name,
      meta: [t.schoolName, t.subject, STATUS_KO[t.status] || t.status].filter(Boolean).join(" · "),
      mono: t.email, href: `/admin/teachers?q=${encodeURIComponent(t.email)}`, score: sc + 20,
    });
  }
  for (const a of ds.accounts) {
    const sc = Math.max(
      schoolScore(a.schoolName, 80), schoolScore(a.schoolNameEn, 50),
      fieldScore(a.emails, q, cho, 60),
    );
    if (sc > 0) out.push({
      key: `acc-${a.id}`, section: "계정 요청", icon: "account", title: a.schoolName,
      meta: [a.type === "extension" ? "연장" : a.type === "email_change" ? "이메일 변경" : "업그레이드", STATUS_KO[a.status] || a.status].join(" · "),
      mono: a.emails.split(/[,;\n]+/)[0]?.trim() || null,
      href: `/admin/accounts?focus=${a.id}`, score: sc + 25,
    });
  }
  for (const d of ds.domains) {
    const sc = Math.max(schoolScore(d.schoolName, 80), fieldScore(d.domain, q, cho, 80));
    if (sc > 0) out.push({
      key: `d-${d.id}`, section: "도메인", icon: "domain", title: d.schoolName,
      meta: STATUS_KO[d.status] || d.status, mono: `@${d.domain.replace(/^@/, "")}`,
      href: "/admin/domains", score: sc + 15,
    });
  }
  for (const r of ds.requests) {
    const sc = Math.max(schoolScore(r.name, 70), fieldScore(r.contactEmail, q, cho, 60));
    if (sc > 0) out.push({
      key: `r-${r.id}`, section: "학교 등록 요청", icon: "request", title: r.name,
      meta: STATUS_KO[r.status] || r.status, mono: r.contactEmail,
      href: "/admin/requests", score: sc + 10,
    });
  }

  // 섹션당 상한을 두고 점수순 정렬 (한 섹션이 결과를 독식하지 않도록)
  const CAP: Record<string, number> = { "액션": 4, "학교": 6, "교사": 8, "계정 요청": 6, "도메인": 4, "학교 등록 요청": 4 };
  const bySection = new Map<string, Item[]>();
  for (const item of out.sort((a, b) => b.score - a.score)) {
    const list = bySection.get(item.section) || [];
    if (list.length < (CAP[item.section] ?? 5)) { list.push(item); bySection.set(item.section, list); }
  }
  const ORDER = ["액션", "학교", "교사", "계정 요청", "도메인", "학교 등록 요청"];
  return ORDER.flatMap((sec) => bySection.get(sec) || []);
}

// ── 최근 항목 (localStorage) ──────────────────────────────────────────────

const RECENT_KEY = "snorkl-palette-recents";

function readRecents(): Item[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.slice(0, 6).map((r: Item) => ({ ...r, section: "최근", score: 0 })) : [];
  } catch { return []; }
}

function pushRecent(item: Item) {
  try {
    const rest = readRecents().filter((r) => r.key !== item.key);
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ ...item, section: "최근" }, ...rest].slice(0, 6)));
  } catch { /* storage 실패는 무시 */ }
}

// ── 하이라이트 ────────────────────────────────────────────────────────────

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  if (!q || isChoseongQuery(query)) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q);
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-sm bg-amber-100 px-0 text-inherit">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

// ── 컴포넌트 ──────────────────────────────────────────────────────────────

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// open 일 때만 PaletteInner 를 마운트해 매번 깨끗한 상태로 시작한다
// (닫힘 시 query/선택 리셋용 effect 가 필요 없어짐 — react-compiler 규칙 준수).
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  if (!open || typeof document === "undefined") return null;
  return <PaletteInner onClose={() => onOpenChange(false)} />;
}

function PaletteInner({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [searchFailed, setSearchFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [recents] = useState<Item[]>(() => readRecents());
  // 선택 상태는 (쿼리, 인덱스) 쌍으로 저장 — 쿼리가 바뀌면 자동으로 0으로 돌아간다
  const [sel, setSel] = useState<{ q: string; i: number }>({ q: "", i: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 열렸을 때만 데이터셋을 가져온다.
  useEffect(() => {
    loadDataset().then(setDataset).catch(() => setSearchFailed(true));
  }, []);

  const items = useMemo<Item[]>(() => {
    const q = query.trim();
    if (!q) {
      const actions = ACTIONS.slice(0, 6).map((a) => ({ ...a, score: 0 }));
      return [...recents, ...actions];
    }
    if (!dataset) return [];
    return searchAll(dataset, q);
  }, [query, dataset, recents]);

  const selectedIndex = sel.q === query && items.length > 0 ? Math.min(sel.i, items.length - 1) : 0;

  // 선택 항목이 스크롤 밖이면 따라간다
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${selectedIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const runItem = useCallback((item: Item) => {
    if (!item.key.startsWith("a-")) pushRecent(item);
    onClose();
    // 같은 화면에서는 Next가 필터·선택 상태를 유지한다. 검색으로 지정한 항목이나 새 요청이
    // 기존 조건에 가려지지 않도록 해당 화면의 쿼리를 처음부터 다시 적용한다.
    if (item.href.startsWith(window.location.pathname + "?")) {
      window.location.assign(item.href);
      return;
    }
    router.push(item.href);
  }, [router, onClose]);

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel({ q: query, i: items.length === 0 ? 0 : (selectedIndex + 1) % items.length });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel({ q: query, i: items.length === 0 ? 0 : (selectedIndex - 1 + items.length) % items.length });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = items[selectedIndex];
      if (item) runItem(item);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent initialFocus={inputRef} className="top-[10dvh] max-h-[80dvh] -translate-y-0 gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[600px]">
        <DialogTitle className="sr-only">통합 검색</DialogTitle>
        <div className="relative border-b border-slate-100">
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-label="학교, 교사, 이메일, 과목, 계정 요청, 도메인 검색"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={items.length ? `search-option-${selectedIndex}` : undefined}
            placeholder="학교·교사·이메일 검색"
            className="w-full bg-transparent py-4 pl-11 pr-12 text-base text-ink outline-none placeholder:text-slate-500 sm:text-sm"
          />
        </div>

        <div ref={listRef} id="search-results" role="listbox" aria-label="검색 결과" className="max-h-[55dvh] overflow-y-auto py-1.5">
          {query.trim() && searchFailed && (
            <p role="alert" className="px-4 py-6 text-center text-sm text-rose-700">검색 데이터를 불러오지 못했습니다. 검색창을 다시 열어 주세요.</p>
          )}
          {query.trim() && !dataset && !searchFailed && (
            <p className="px-4 py-6 text-center text-xs text-slate-500">불러오는 중…</p>
          )}
          {items.length === 0 && query.trim() && dataset && (
            <p className="px-4 py-6 text-center text-xs text-slate-500">
              &ldquo;{query}&rdquo; 검색 결과 없음
            </p>
          )}

          {items.map((item, index) => {
            const isSelected = index === selectedIndex;
            const Icon = Object.hasOwn(actionIcons, item.icon) ? actionIcons[item.icon] : ArrowUpRight;
            const showHeader = index === 0 || items[index - 1].section !== item.section;
            return (
              <div key={item.key}>
                {showHeader && (
                  <p className="px-4 pb-1 pt-2.5 text-xs font-semibold text-slate-500">
                    {item.section}
                  </p>
                )}
                <div
                  id={`search-option-${index}`}
                  role="option"
                  aria-selected={isSelected}
                  data-idx={index}
                  onMouseEnter={() => setSel({ q: query, i: index })}
                  onClick={() => runItem(item)}
                  className={`mx-1.5 flex cursor-pointer items-center gap-2.5 min-h-11 rounded-lg px-3 py-2 text-sm transition-colors ${
                    isSelected ? "bg-blue-50 text-ink" : "text-slate-700"
                  }`}
                >
                  <Icon aria-hidden className="size-4 shrink-0 text-slate-600" />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-slate-900">
                      <Highlight text={item.title} query={query} />
                    </span>
                    {item.titleEn && <span className="ml-2 text-xs text-slate-500">{item.titleEn}</span>}
                    {item.meta && <span className="ml-2 text-xs text-slate-500">{item.meta}</span>}
                    {item.mono && (
                      <span className="ml-2 font-mono text-xs text-slate-500">
                        <Highlight text={item.mono} query={query} />
                      </span>
                    )}
                  </span>
                  <span className={`shrink-0 text-[11px] ${isSelected ? "text-blue-600" : "text-slate-300"}`}>↵</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 border-t border-slate-100 px-4 py-2 text-xs text-slate-600">
          <span className="hidden sm:inline">↑↓ 이동 · ↵ 선택 · Esc 닫기</span>
          <span className="sm:ml-auto">초성으로도 검색할 수 있어요.</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
