"use client";

import { useState, useEffect, useRef } from "react";
import { ArrowLeft, Check, ChevronRight, Info, LoaderCircle, Mail, School, Search, Trash2 } from "lucide-react";
import { RegistrationProgress, RegistrationStart } from "@/components/registration-start";
import { PublicShell } from "@/components/public-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UPGRADE_EMAIL_NOTICE, useRegistrationEmailConfirmation } from "@/components/registration-email-confirmation";
import { compactSchoolName, registrationSchoolMatch } from "@/lib/school-search";
import { isValidEmail } from "@/lib/email-list";
import { isGroupPurchaseTeam } from "@/lib/teams";

type Step =
  | "choose"
  | "schoolFind"
  | "schoolForm"
  | "batchForm"
  | "success"
  | "batchSuccess"
  | "request"
  | "requestSent"
  | "purchaseForm";
type FindMode = "search" | "code";

interface SchoolResult {
  id: number;
  name: string;
  nameEn: string | null;
  team?: string | null;
  coveredBySchoolLicense?: true;
}

interface BatchReceipt {
  registered: number;
  duplicates: number;
  results: { email: string; mailStatus: string }[];
  coveredSchool?: string;
}

interface Props {
  // 학교별 등록 링크(/j/[code])로 들어온 경우 학교가 미리 선택된다.
  initialSchool?: { id: number; name: string; nameEn: string | null };
  // 링크의 학교를 쓸 수 없을 때 안내 문구 (검색 화면에서 시작)
  linkNotice?: string;
}

function useSchoolSearch(value: string, personalPurchase: boolean) {
  const [attempt, setAttempt] = useState(0);
  const query = compactSchoolName(value);
  const [result, setResult] = useState<{
    query: string;
    personalPurchase: boolean;
    schools: SchoolResult[];
    failed: boolean;
  } | null>(null);
  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query });
        if (personalPurchase) params.set("purpose", "personal_purchase");
        const response = await fetch(`/api/schools/search?${params}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("School search failed");
        const schools: SchoolResult[] = await response.json();
        if (!Array.isArray(schools)) throw new Error("Invalid school list");
        if (!controller.signal.aborted) setResult({ query, personalPurchase, schools, failed: false });
      } catch {
        if (!controller.signal.aborted) setResult({ query, personalPurchase, schools: [], failed: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, attempt, personalPurchase]);

  function retry() {
    setResult(null);
    setAttempt((value) => value + 1);
  }

  if (query.length < 2) return { status: "idle", schools: [] };
  if (result?.query !== query || result.personalPurchase !== personalPurchase)
    return { status: "loading", schools: [] };
  return { status: result.failed ? "failed" : "ready", schools: result.schools, retry };
}

function EmailHint() {
  return (
    <p className="flex items-start gap-2 text-sm leading-relaxed text-slate-600">
      <Info aria-hidden className="mt-0.5 size-[17px] shrink-0 text-primary" />
      <span>
        <a
          href="https://snorkl.app"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-primary underline underline-offset-2"
        >
          Snorkl
        </a>
        에서 Google로 로그인할 때 사용하는 이메일을 입력해 주세요.
      </span>
    </p>
  );
}

export default function TeacherRegistration({ initialSchool, linkNotice }: Props = {}) {
  const [step, setStep] = useState<Step>(initialSchool ? "schoolForm" : linkNotice ? "schoolFind" : "choose");
  const [findMode, setFindMode] = useState<FindMode>("search");
  const [schoolId, setSchoolId] = useState<number | null>(initialSchool?.id ?? null);
  const [mailStatus, setMailStatus] = useState("");
  const [schoolCode, setSchoolCode] = useState("");
  const [schoolName, setSchoolName] = useState(initialSchool?.name ?? "");
  const [schoolNameEn, setSchoolNameEn] = useState(initialSchool?.nameEn ?? "");
  const [notice, setNotice] = useState(linkNotice ?? "");
  const [searchQuery, setSearchQuery] = useState("");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [reqName, setReqName] = useState("");
  const [reqNameEn, setReqNameEn] = useState("");
  const [reqRegion, setReqRegion] = useState("");
  const [reqDomain, setReqDomain] = useState("");
  const [reqContactName, setReqContactName] = useState("");
  const [reqContactEmail, setReqContactEmail] = useState("");
  const [batchEmails, setBatchEmails] = useState("");
  const [batchResult, setBatchResult] = useState<BatchReceipt | null>(null);
  const verificationResults =
    batchResult?.results.filter(
      (item) => item.mailStatus !== "prior_dispatch" && item.mailStatus !== "already_registered",
    ) ?? [];
  const [purchaseSchoolName, setPurchaseSchoolName] = useState("");
  const [purchaseTeachers, setPurchaseTeachers] = useState<{ name: string; email: string; subject: string }[]>([
    { name: "", email: "", subject: "" },
  ]);
  const [purchaseMode, setPurchaseMode] = useState<"individual" | "bulk">("individual");
  const [purchaseBulkEmails, setPurchaseBulkEmails] = useState("");

  const [approvalStatus, setApprovalStatus] = useState<"approved" | "email_verified" | "unverified" | null>(null);
  const { confirmEmails, confirmationDialog } = useRegistrationEmailConfirmation();

  const mainRef = useRef<HTMLElement>(null);
  const {
    schools: searchResults,
    status: searchStatus,
    retry,
  } = useSchoolSearch(
    step === "schoolFind" && findMode === "search" ? searchQuery : step === "purchaseForm" ? purchaseSchoolName : "",
    step === "purchaseForm",
  );
  const matchedSchool =
    step === "purchaseForm"
      ? (searchResults.find((school) => school.coveredBySchoolLicense) ??
        registrationSchoolMatch(searchResults, purchaseSchoolName))
      : null;

  useEffect(() => {
    window.scrollTo(0, 0);
    if (document.activeElement === document.body) mainRef.current?.focus({ preventScroll: true });
  }, [step]);

  function selectSchool(s: SchoolResult) {
    setSchoolId(s.id);
    setSchoolCode("");
    setSchoolName(s.name);
    setSchoolNameEn(s.nameEn || "");
    setSearchQuery("");
    setError("");
    setNotice("");
    setStep("schoolForm");
  }

  async function lookupCode() {
    if (!schoolCode.trim() || loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/schools/lookup?code=${encodeURIComponent(schoolCode.trim())}`);
      if (!res.ok) {
        setError(
          res.status === 404
            ? "학교 코드를 찾을 수 없습니다."
            : "코드를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
        return;
      }
      const data = await res.json();
      if (data.team === "취소") {
        setError("취소된 학교입니다. 학교 단체구매 신청이 종료되었어요.");
        return;
      }
      setSchoolId(data.id);
      setSchoolName(data.name);
      setSchoolNameEn(data.nameEn || "");
      setNotice("");
      setStep("schoolForm");
    } catch {
      setError("연결 오류입니다.");
    } finally {
      setLoading(false);
    }
  }

  async function submitSchoolTeacher() {
    if (!name.trim() || !email.trim()) {
      setError("이름과 이메일은 필수입니다.");
      return;
    }
    if (email.trim().length > 254 || !isValidEmail(email.trim())) {
      setError("이메일 주소를 확인해 주세요.");
      return;
    }
    if (step === "schoolForm" && !(await confirmEmails([email.trim()]))) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolId,
          schoolCode: schoolCode.trim(),
          name: name.trim(),
          email: email.trim(),
          subject: subject.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.includes("already registered") ? "이미 등록된 이메일입니다." : data.error || "등록 실패");
        return;
      }
      setApprovalStatus(data.mailStatus === "prior_dispatch" ? "approved" : "unverified");
      setMailStatus(data.mailStatus);
      setStep("success");
    } catch {
      setError("연결 오류입니다.");
    } finally {
      setLoading(false);
    }
  }

  async function submitBatch() {
    const previousReceipt = step === "batchSuccess" ? batchResult : null;
    const emails = previousReceipt
      ? verificationResults.map((item) => item.email)
      : batchEmails
          .split(/[\n,;]+/)
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean);
    if (emails.some((e) => e.length > 254 || !isValidEmail(e))) {
      setError("이메일 형식이 올바르지 않은 항목이 있습니다. 목록을 확인해 주세요.");
      return;
    }
    if (emails.length > 50) {
      setError("한 번에 최대 50개까지 등록할 수 있습니다.");
      return;
    }
    if (emails.length === 0) {
      setError("유효한 이메일을 입력해주세요.");
      return;
    }
    if (step === "batchForm" && !(await confirmEmails(emails))) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/register/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, schoolCode: schoolCode.trim(), emails }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "등록 실패");
        return;
      }
      const nextReceipt: BatchReceipt = data;
      if (previousReceipt) {
        const nextMailStatuses = new Map(nextReceipt.results.map((item) => [item.email, item.mailStatus]));
        setBatchResult({
          ...previousReceipt,
          results: previousReceipt.results.map((item) => ({
            ...item,
            mailStatus: nextMailStatuses.get(item.email) ?? item.mailStatus,
          })),
        });
      } else {
        setBatchResult(nextReceipt);
      }
      setStep("batchSuccess");
    } catch {
      setError("연결 오류입니다.");
    } finally {
      setLoading(false);
    }
  }

  async function submitSchoolRequest() {
    if (!reqName.trim() || !reqContactName.trim() || !reqContactEmail.trim()) {
      setError("학교명, 담당자 이름, 이메일은 필수입니다.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/school-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: reqName.trim(),
          nameEn: reqNameEn.trim() || null,
          region: reqRegion || null,
          domain: reqDomain.trim() || null,
          contactName: reqContactName.trim(),
          contactEmail: reqContactEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "요청 실패");
        return;
      }
      setStep("requestSent");
    } catch {
      setError("연결 오류입니다.");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setNotice("");
    setSchoolId(null);
    setApprovalStatus(null);
    setMailStatus("");
    setStep("choose");
    setSchoolCode("");
    setSchoolName("");
    setSchoolNameEn("");
    setSearchQuery("");
    setName("");
    setEmail("");
    setSubject("");
    setError("");
    setBatchEmails("");
    setBatchResult(null);
    setReqName("");
    setReqNameEn("");
    setReqRegion("");
    setReqDomain("");
    setReqContactName("");
    setReqContactEmail("");
    setPurchaseSchoolName("");
    setPurchaseTeachers([{ name: "", email: "", subject: "" }]);
    setPurchaseMode("individual");
    setPurchaseBulkEmails("");
  }

  async function submitPurchase() {
    if (!purchaseSchoolName.trim()) {
      setError("소속 학교/기관을 입력해주세요.");
      return;
    }

    let emails: string[];
    let notesLines: string[];
    let teachers: { name: string; email: string; subject: string }[] | undefined;

    if (purchaseMode === "bulk") {
      const parsed = purchaseBulkEmails
        .split(/[\n,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const valid = parsed.filter((e) => e.length <= 254 && isValidEmail(e));
      const invalid = parsed.filter((e) => e.length > 254 || !isValidEmail(e));
      if (invalid.length > 0) {
        setError(`유효하지 않은 이메일: ${invalid.slice(0, 3).join(", ")}${invalid.length > 3 ? " 외" : ""}`);
        return;
      }
      const unique = [...new Set(valid)];
      if (unique.length === 0) {
        setError("이메일을 1개 이상 입력해주세요.");
        return;
      }
      if (unique.length > 10) {
        setError(`최대 10개까지 가능합니다 (현재 ${unique.length}개).`);
        return;
      }
      emails = unique;
      notesLines = ["[INDIVIDUAL_PURCHASE_BULK]", ...unique.map((e, i) => `Teacher ${i + 1}: <${e}>`)];
    } else {
      const filled = purchaseTeachers.filter((t) => t.name.trim() || t.email.trim());
      if (filled.length === 0) {
        setError("최소 1명 이상의 교사 정보를 입력해주세요.");
        return;
      }
      for (const t of filled) {
        if (!t.name.trim() || !t.email.trim()) {
          setError("이름과 이메일을 모두 입력해주세요.");
          return;
        }
        if (t.email.trim().length > 254 || !isValidEmail(t.email.trim())) {
          setError(`유효하지 않은 이메일: ${t.email}`);
          return;
        }
      }
      teachers = filled.map((t) => ({
        name: t.name.trim(),
        email: t.email.trim().toLowerCase(),
        subject: t.subject.trim(),
      }));
      emails = teachers.map((t) => t.email);
      if (new Set(emails).size !== emails.length) {
        setError("중복된 이메일이 있습니다.");
        return;
      }
      notesLines = [
        "[INDIVIDUAL_PURCHASE]",
        ...filled.map(
          (t, i) =>
            `Teacher ${i + 1}: ${t.name.trim()} <${t.email.trim()}>${t.subject.trim() ? ` · ${t.subject.trim()}` : ""}`,
        ),
      ];
    }

    if (!(await confirmEmails(emails))) return;
    setLoading(true);
    setError("");
    try {
      // 학교명 영문 자동 번역 (실패해도 등록은 계속 진행)
      let schoolNameEn: string | null = null;
      try {
        const tres = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: purchaseSchoolName.trim() }),
        });
        if (tres.ok) {
          const tdata = await tres.json();
          if (tdata.translated && typeof tdata.translated === "string") {
            schoolNameEn = tdata.translated.trim() || null;
          }
        }
      } catch {
        /* 번역 실패는 무시 */
      }

      const notes = notesLines.join("\n");
      const res = await fetch("/api/account-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          registrationSource: "personal_purchase",
          expectedSchoolLicenseId: matchedSchool?.coveredBySchoolLicense ? matchedSchool.id : undefined,
          teachers,
          type: "upgrade",
          schoolName: purchaseSchoolName.trim(),
          schoolNameEn,
          emails: emails.join(", "),
          accountType: "teacher",
          quantity: emails.length,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "등록에 실패했습니다.");
        return;
      }
      if (data.registrationMode === "school") {
        setSchoolId(data.schoolId);
        setSchoolCode("");
        setBatchResult({
          registered: data.registered,
          duplicates: data.duplicates,
          results: data.results,
          coveredSchool: data.schoolName,
        });
        setStep("batchSuccess");
      } else {
        setApprovalStatus(null);
        setMailStatus("");
        setStep("success");
      }
    } catch {
      setError("연결 오류입니다.");
    } finally {
      setLoading(false);
    }
  }

  const inputCls =
    "h-12 rounded-xl border-slate-300 bg-white px-3.5 text-ink placeholder:text-slate-500 focus-visible:border-primary focus-visible:ring-blue-100 md:text-base";
  const labelCls = "font-semibold text-ink leading-5";
  const done = step === "success" || step === "batchSuccess" || step === "requestSent";
  const titles = {
    schoolFind: "학교 찾기",
    schoolForm: "교사 정보 입력",
    batchForm: "교사 일괄 등록",
    request: "학교 등록 요청",
    purchaseForm: "교사 개인구매",
  };

  return (
    <PublicShell showSchoolLogin onHome={loading ? undefined : reset}>
      {confirmationDialog}
      {/* 담당 과목 자동완성 — 자유 입력은 유지하되 표준 과목명으로 유도해 데이터 정규화 */}
      <datalist id="subject-options">
        {[
          "국어",
          "영어",
          "수학",
          "과학",
          "사회",
          "역사",
          "도덕",
          "정보",
          "체육",
          "음악",
          "미술",
          "기술가정",
          "제2외국어",
          "진로",
          "특수",
          "보건",
          "사서",
          "상담",
          "초등 담임",
        ].map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <main
        ref={mainRef}
        tabIndex={-1}
        className={`mx-auto w-full flex-1 px-4 pt-5 outline-none sm:px-8 sm:pt-9 ${step === "choose" ? "max-w-[1056px]" : "max-w-[656px]"}`}
      >
        {step === "choose" ? (
          <RegistrationStart
            onChoose={(choice) => {
              setError("");
              if (choice === "individual") setStep("purchaseForm");
              else {
                setFindMode(choice);
                setStep("schoolFind");
              }
            }}
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-6">
              {done ? (
                <h1 className="font-bold text-ink">프리미엄 교사 등록</h1>
              ) : (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    if (step === "request") {
                      setStep("schoolFind");
                      setError("");
                    } else reset();
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600 hover:text-primary"
                >
                  <ArrowLeft className="size-4" aria-hidden />
                  {step === "request" ? "학교 찾기" : "구매 유형 선택"}
                </button>
              )}
              {step !== "request" && step !== "requestSent" && <RegistrationProgress current={done ? 3 : 2} />}
            </div>
            {notice && (
              <p
                role="status"
                className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900"
              >
                {notice}
              </p>
            )}
            <div className="rounded-[20px] border border-slate-200 bg-white p-5 shadow-[0_4px_20px_#12385806] sm:p-8">
              {!done && <h1 className="mb-5 text-2xl font-bold tracking-tight sm:text-[27px]">{titles[step]}</h1>}

              {step === "schoolFind" && (
                <div className="space-y-5">
                  <div role="group" aria-label="학교 찾는 방법" className="flex rounded-xl bg-slate-100 p-1">
                    {(["search", "code"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={findMode === mode}
                        disabled={loading}
                        onClick={() => {
                          setFindMode(mode);
                          setError("");
                        }}
                        className={`h-11 flex-1 rounded-lg text-sm font-semibold transition-colors ${findMode === mode ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-ink"}`}
                      >
                        {mode === "search" ? "학교 검색" : "코드 입력"}
                      </button>
                    ))}
                  </div>

                  {findMode === "search" ? (
                    <div className="space-y-2">
                      <Label htmlFor="school-search" className={labelCls}>
                        학교명
                      </Label>
                      <div className="relative">
                        <Search aria-hidden className="absolute top-3.5 left-3.5 size-5 text-slate-500" />
                        <Input
                          id="school-search"
                          placeholder="학교 이름을 입력하세요"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          autoFocus
                          className={inputCls + " pl-11"}
                        />
                      </div>
                      <div role="status" className="text-sm text-slate-600">
                        {searchStatus === "idle" && "두 글자 이상 입력하면 학교 목록이 나타납니다."}
                        {searchStatus === "loading" && (
                          <span className="inline-flex items-center gap-2">
                            <LoaderCircle className="size-4 animate-spin" aria-hidden />
                            학교를 찾고 있어요…
                          </span>
                        )}
                        {searchStatus === "failed" && (
                          <span className="text-red-700">
                            학교를 검색하지 못했습니다.{" "}
                            <button
                              className="min-h-10 font-semibold text-primary underline"
                              type="button"
                              onClick={retry}
                            >
                              다시 시도
                            </button>
                          </span>
                        )}
                        {searchStatus === "ready" &&
                          (searchResults.length ? `검색 결과 ${searchResults.length}개` : "일치하는 학교가 없습니다.")}
                      </div>
                      {searchResults.length > 0 && (
                        <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 max-h-48 overflow-y-auto">
                          {searchResults.map((s) => {
                            const cancelled = s.team === "취소";
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  if (!cancelled) selectSchool(s);
                                }}
                                disabled={cancelled}
                                aria-disabled={cancelled}
                                className={`w-full text-left px-4 py-3 transition-colors ${cancelled ? "bg-slate-50 cursor-not-allowed" : "hover:bg-blue-50"}`}
                              >
                                <div className="flex items-center gap-2">
                                  <p
                                    className={`font-semibold ${cancelled ? "text-slate-500 line-through" : "text-ink"}`}
                                  >
                                    {s.name}
                                  </p>
                                  {cancelled && (
                                    <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                                      취소학교
                                    </span>
                                  )}
                                </div>
                                {s.nameEn && <p className="text-sm text-slate-600">{s.nameEn}</p>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {searchStatus === "ready" && searchResults.length === 0 && (
                        <div className="text-center py-4 bg-gray-50 rounded-xl">
                          <p className="text-sm text-slate-600">학교명을 확인하거나 새 학교 등록을 요청해 주세요.</p>
                          <button
                            onClick={() => {
                              setReqName(searchQuery.trim());
                              setStep("request");
                              setError("");
                            }}
                            className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary"
                          >
                            학교 등록 요청하기 <ChevronRight aria-hidden className="size-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <Label htmlFor="school-code" className={labelCls}>
                        학교 코드
                      </Label>
                      <Input
                        id="school-code"
                        disabled={loading}
                        aria-label="학교 코드"
                        placeholder="예: HYOMYEONG"
                        value={schoolCode}
                        onChange={(e) => setSchoolCode(e.target.value.toUpperCase())}
                        onKeyDown={(e) => e.key === "Enter" && lookupCode()}
                        autoFocus
                        className={inputCls + " font-mono tracking-widest"}
                      />
                      {error && (
                        <p role="alert" aria-live="polite" className="text-sm text-red-600 font-medium">
                          {error}
                        </p>
                      )}
                      <Button
                        onClick={lookupCode}
                        disabled={loading || !schoolCode.trim()}
                        className="h-12 w-full rounded-xl text-base font-bold"
                      >
                        {loading ? "확인 중..." : "학교 확인하기"}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {(step === "schoolForm" || step === "batchForm") && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (step === "batchForm") void submitBatch();
                    else void submitSchoolTeacher();
                  }}
                  className="space-y-5"
                >
                  <div className="flex items-center gap-3 rounded-xl bg-blue-50 p-4">
                    <School aria-hidden className="size-6 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <p className="text-lg font-bold">{schoolName}</p>
                      {schoolNameEn && <p className="text-sm text-slate-600">{schoolNameEn}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setStep("schoolFind");
                        setSchoolCode("");
                        setSchoolId(null);
                        setError("");
                      }}
                      disabled={loading}
                      className="min-h-10 shrink-0 text-sm font-semibold text-primary hover:underline"
                    >
                      학교 변경
                    </button>
                  </div>
                  <div role="group" aria-label="교사 등록 방식" className="flex rounded-xl bg-slate-100 p-1">
                    {(["schoolForm", "batchForm"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={step === mode}
                        disabled={loading}
                        onClick={() => {
                          setStep(mode);
                          setError("");
                        }}
                        className={`h-11 flex-1 rounded-lg text-sm font-semibold ${step === mode ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-ink"}`}
                      >
                        {mode === "schoolForm" ? "1명 등록" : "일괄 등록"}
                      </button>
                    ))}
                  </div>
                  <EmailHint />

                  {step === "schoolForm" ? (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="school-name" className={labelCls}>
                          이름 *
                        </Label>
                        <Input
                          id="school-name"
                          autoComplete="name"
                          placeholder="홍길동"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          autoFocus
                          className={inputCls}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="school-email" className={labelCls}>
                          이메일 * <span className="text-slate-600 font-normal">(Snorkl 가입 이메일)</span>
                        </Label>
                        <Input
                          id="school-email"
                          type="email"
                          autoComplete="email"
                          placeholder="example@school.kr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="school-subject" className={labelCls}>
                          담당 과목 <span className="text-slate-600 font-normal">(선택)</span>
                        </Label>
                        <Input
                          id="school-subject"
                          list="subject-options"
                          placeholder="예: 수학 (초등은 '초등 담임')"
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="batch-emails" className={labelCls}>
                          이메일 목록 *
                        </Label>
                        <textarea
                          id="batch-emails"
                          placeholder={"teacher1@school.kr\nteacher2@school.kr\nteacher3@school.kr"}
                          value={batchEmails}
                          onChange={(e) => setBatchEmails(e.target.value)}
                          rows={8}
                          autoFocus
                          className="w-full bg-white border border-slate-300 text-ink placeholder:text-slate-500 text-base font-mono rounded-xl p-4 focus:border-blue-500 focus:ring-blue-500 outline-none resize-y"
                        />
                        <p className="text-[13px] text-slate-600">
                          한 줄에 하나씩 또는 쉼표로 구분해 최대 50개까지 입력하세요.
                        </p>
                      </div>

                      {batchEmails.trim() && (
                        <div className="text-sm text-gray-600 bg-gray-50 rounded-xl p-3">
                          인식된 이메일:{" "}
                          <span className="font-bold text-blue-600">
                            {
                              batchEmails
                                .split(/[\n,;]+/)
                                .map((e) => e.trim())
                                .filter((e) => e && e.includes("@")).length
                            }
                            개
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  {error && (
                    <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">
                      {error}
                    </p>
                  )}
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-xl text-base font-bold">
                    {loading ? "등록 중…" : step === "batchForm" ? "일괄 등록하기" : "등록하기"}
                  </Button>
                </form>
              )}

              {/* ===== 일괄 등록 완료 ===== */}
              {step === "batchSuccess" && batchResult && (
                <div role="status" className="space-y-5 text-center">
                  <div className="mx-auto grid size-16 place-items-center rounded-full bg-teal-50 text-teal-700">
                    <Check className="size-8" aria-hidden />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-ink">
                      {batchResult.coveredSchool ? "학교 소속 교사 등록 접수" : "일괄 접수 완료"}
                    </h2>
                    {batchResult.coveredSchool && (
                      <p className="mt-2 text-sm text-slate-600">
                        <strong>{batchResult.coveredSchool}</strong>의 기존 Snorkl 이용권으로 접수했습니다. 추가 비용은
                        없습니다.
                      </p>
                    )}
                    <div className="mt-4 space-y-2">
                      <div className="inline-flex items-center gap-2 bg-green-50 rounded-lg px-4 py-2">
                        <span className="text-teal-700 font-bold text-lg">{batchResult.registered}명</span>
                        <span className="text-green-700 text-sm">새로 등록</span>
                      </div>
                      {batchResult.duplicates > 0 && (
                        <div className="block">
                          <span className="text-sm text-slate-600">
                            중복 또는 이미 등록된 주소 {batchResult.duplicates}개
                          </span>
                        </div>
                      )}
                    </div>
                    {verificationResults.length > 0 && (
                      <p className="text-base text-slate-600 mt-3">
                        각 선생님이 메일에서 확인 링크를 누르면 학교 도메인 이메일은{" "}
                        <span className="font-semibold text-gray-700">자동 승인</span>, 그 외는{" "}
                        <span className="font-semibold text-gray-700">학교 관리자 승인</span> 후 업그레이드됩니다.
                      </p>
                    )}
                    {batchResult.results && (
                      <ul
                        aria-label="이메일별 발송 결과"
                        className="mt-5 max-h-64 divide-y overflow-auto rounded-xl border px-4 text-left text-sm"
                      >
                        {batchResult.results.map((item) => (
                          <li
                            key={item.email}
                            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3"
                          >
                            <span className="font-medium">{item.email}</span>
                            {item.mailStatus === "prior_dispatch" ? (
                              <span className="text-teal-700">기존 본사 발송 건으로 접수 완료</span>
                            ) : item.mailStatus === "sent" ? (
                              <span className="text-teal-700">확인 메일 발송</span>
                            ) : item.mailStatus === "already_registered" ? (
                              <span className="text-slate-600">이미 등록됨</span>
                            ) : (
                              <span className="text-amber-800">발송 실패 또는 재발송 대기</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {verificationResults.length > 0 && (
                      <Button className="mt-4 min-h-11" disabled={loading} onClick={submitBatch}>
                        {loading ? "다시 보내는 중…" : "미확인 이메일 다시 보내기"}
                      </Button>
                    )}
                    <p className="mt-3 text-sm text-gray-600">{UPGRADE_EMAIL_NOTICE}</p>
                  </div>
                  {error && (
                    <p role="alert" className="text-sm text-red-700">
                      {error}
                    </p>
                  )}
                  <Button
                    variant="outline"
                    disabled={loading}
                    onClick={reset}
                    className="border border-slate-300 text-gray-700 font-semibold h-11 rounded-xl hover:bg-gray-50"
                  >
                    처음으로
                  </Button>
                </div>
              )}

              {/* ===== 완료 ===== */}
              {step === "success" && (
                <div role="status" className="space-y-5 text-center">
                  <div className="mx-auto grid size-16 place-items-center rounded-full bg-blue-50 text-primary">
                    {approvalStatus === "unverified" ? (
                      <Mail className="size-8" aria-hidden />
                    ) : (
                      <Check className="size-8" aria-hidden />
                    )}
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-ink">
                      {approvalStatus === null
                        ? "교사 개인구매 요청 접수"
                        : approvalStatus !== "unverified"
                          ? "등록 접수 완료"
                          : mailStatus === "already_registered"
                            ? "이미 등록된 이메일입니다"
                            : mailStatus === "sent"
                              ? "메일함을 확인해 주세요"
                              : "확인 메일 발송 대기 중"}
                    </h2>
                    {mailStatus === "prior_dispatch" ? (
                      <p className="mt-3 text-slate-600">
                        이미 Snorkl 본사에 전달된 요청입니다. 추가 승인 없이 재신청이 접수됐습니다.
                      </p>
                    ) : approvalStatus === "unverified" ? (
                      <div className="mt-3 space-y-3">
                        <p className="rounded-xl bg-slate-50 p-3 font-semibold">{email.trim()}</p>
                        {mailStatus !== "already_registered" && (
                          <>
                            <p className="text-slate-600">
                              {mailStatus === "sent"
                                ? "위 주소로 보낸 확인 링크를 30분 안에 눌러 주세요."
                                : "등록은 접수됐지만 확인 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요."}
                            </p>
                            <Button className="min-h-11 px-4" disabled={loading} onClick={submitSchoolTeacher}>
                              {loading ? "다시 보내는 중…" : "확인 메일 다시 받기"}
                            </Button>
                          </>
                        )}
                      </div>
                    ) : approvalStatus === "email_verified" ? (
                      <p className="text-base text-slate-600 mt-2">
                        이메일 인증이 완료되었습니다.
                        <br />
                        <span className="font-semibold text-gray-700">학교 관리자 승인</span> 후 업그레이드가
                        진행됩니다.
                      </p>
                    ) : (
                      <p className="text-base text-slate-600 mt-2">
                        Snorkl 프리미엄 업그레이드 요청이 접수되었습니다.
                        <br />
                        <span className="font-semibold text-gray-700">처리까지 1~2 영업일</span> 소요됩니다.
                      </p>
                    )}
                    <p className="mt-3 text-sm text-gray-600">{UPGRADE_EMAIL_NOTICE}</p>
                  </div>
                  {error && (
                    <p role="alert" className="text-sm text-red-700">
                      {error}
                    </p>
                  )}
                  <Button
                    variant="outline"
                    disabled={loading}
                    onClick={reset}
                    className="border border-slate-300 text-gray-700 font-semibold h-11 rounded-xl hover:bg-gray-50"
                  >
                    다른 교사 등록하기
                  </Button>
                </div>
              )}

              {/* ===== 학교 등록 요청 ===== */}
              {step === "request" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitSchoolRequest();
                  }}
                  className="space-y-5"
                >
                  <p className="text-sm text-slate-600">
                    관리자가 확인한 뒤 담당자 이메일로 학교 코드를 보내 드립니다.
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-name" className={labelCls}>
                      학교명 (한국어) *
                    </Label>
                    <Input
                      id="req-name"
                      placeholder="예: 효명고등학교"
                      value={reqName}
                      onChange={(e) => setReqName(e.target.value)}
                      autoFocus
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-name-en" className={labelCls}>
                      School Name (English)
                    </Label>
                    <Input
                      id="req-name-en"
                      placeholder="e.g. Hyo-Myeong High School"
                      value={reqNameEn}
                      onChange={(e) => setReqNameEn(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-region" className={labelCls}>
                      지역
                    </Label>
                    <select
                      id="req-region"
                      value={reqRegion}
                      onChange={(e) => setReqRegion(e.target.value)}
                      className="w-full rounded-xl bg-white border border-slate-300 text-ink px-4 py-3 text-base focus:border-blue-500 outline-none"
                    >
                      <option value="">선택하세요</option>
                      {[
                        "서울",
                        "부산",
                        "대구",
                        "인천",
                        "광주",
                        "대전",
                        "울산",
                        "세종",
                        "경기",
                        "강원",
                        "충북",
                        "충남",
                        "전북",
                        "전남",
                        "경북",
                        "경남",
                        "제주",
                      ].map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-domain" className={labelCls}>
                      학교 이메일 도메인 <span className="text-slate-600 font-normal">(선택)</span>
                    </Label>
                    <Input
                      id="req-domain"
                      placeholder="예: school.kr"
                      value={reqDomain}
                      onChange={(e) =>
                        setReqDomain(
                          e.target.value
                            .toLowerCase()
                            .replace(/^https?:\/\//, "")
                            .replace(/^@/, ""),
                        )
                      }
                      className={inputCls + " font-mono"}
                    />
                    <p className="text-[13px] text-slate-600">
                      학교 공식 이메일 도메인이 있으면 입력해주세요 (동료 교사 자동 인식에 사용됩니다)
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-contact-name" className={labelCls}>
                      담당자 이름 *
                    </Label>
                    <Input
                      id="req-contact-name"
                      autoComplete="name"
                      placeholder="홍길동"
                      value={reqContactName}
                      onChange={(e) => setReqContactName(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="req-contact-email" className={labelCls}>
                      담당자 이메일 *
                    </Label>
                    <Input
                      id="req-contact-email"
                      type="email"
                      autoComplete="email"
                      placeholder="example@school.kr"
                      value={reqContactEmail}
                      onChange={(e) => {
                        const v = e.target.value;
                        setReqContactEmail(v);
                        if (!reqDomain && v.includes("@")) {
                          const d = v.split("@")[1]?.trim().toLowerCase();
                          if (d && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)) setReqDomain(d);
                        }
                      }}
                      className={inputCls}
                    />
                    <p className="text-[13px] text-slate-600">
                      학교 코드를 받을 주소입니다. 학교 대표 Snorkl 계정으로도 사용할 경우 Google로 로그인할 때 사용하는
                      이메일을 입력해 주세요.
                    </p>
                  </div>
                  {error && (
                    <p
                      role="alert"
                      aria-live="polite"
                      className="text-sm text-red-600 font-medium bg-red-50 p-3 rounded-xl"
                    >
                      {error}
                    </p>
                  )}
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-xl text-base font-bold">
                    {loading ? "요청 중..." : "등록 요청하기"}
                  </Button>
                </form>
              )}

              {/* ===== 교사 개인구매 (최대 10인 직접 입력) ===== */}
              {step === "purchaseForm" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitPurchase();
                  }}
                  className="space-y-5"
                >
                  <EmailHint />
                  <div className="space-y-1.5">
                    <Label htmlFor="purchase-school-name" className={labelCls}>
                      소속 학교 / 기관 *
                    </Label>
                    <Input
                      id="purchase-school-name"
                      aria-describedby="purchase-license-guide"
                      placeholder="예: 서울 OO고등학교"
                      value={purchaseSchoolName}
                      onChange={(e) => setPurchaseSchoolName(e.target.value)}
                      autoFocus
                      className={inputCls}
                    />
                  </div>

                  {!matchedSchool?.coveredBySchoolLicense && (
                    <p id="purchase-license-guide" className="text-sm text-slate-600">
                      학교 이용권이 확인되면 추가 비용 없이 학교 소속 교사로 접수됩니다.
                    </p>
                  )}
                  {matchedSchool?.coveredBySchoolLicense ? (
                    <div
                      id="purchase-license-guide"
                      role="status"
                      className="rounded-xl border border-teal-200 bg-teal-50 p-4"
                    >
                      <p className="font-bold text-teal-900">{matchedSchool.name} 학교 이용권이 확인됐습니다.</p>
                      <p className="mt-1 text-sm text-teal-800">
                        아래에 교사 정보를 입력하고 등록하면 추가 비용 없이 학교 소속 교사로 접수됩니다.
                      </p>
                    </div>
                  ) : (
                    matchedSchool && (
                      <div className="rounded-xl bg-amber-50 border-2 border-amber-200 p-4 space-y-2.5">
                        <div className="flex items-start gap-2">
                          <School aria-hidden className="size-5 shrink-0 text-amber-700" />
                          <div className="flex-1">
                            <p className="text-sm font-bold text-amber-900">
                              {isGroupPurchaseTeam(matchedSchool.team) ? "단체구매한 학교입니다" : "등록된 학교입니다"}
                            </p>
                            <p className="text-sm text-amber-800 mt-0.5">
                              <b>{matchedSchool.name}</b> 소속 교사는 학교 등록 화면에서 신청할 수 있습니다.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => selectSchool(matchedSchool)}
                          className="w-full h-10 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-sm font-bold transition-colors"
                        >
                          학교 소속 교사로 등록하기 →
                        </button>
                      </div>
                    )
                  )}

                  <div role="group" aria-label="개인구매 입력 방식" className="flex rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      aria-pressed={purchaseMode === "individual"}
                      disabled={loading}
                      onClick={() => {
                        setPurchaseMode("individual");
                        setError("");
                      }}
                      className={`h-11 flex-1 rounded-lg text-sm font-semibold transition-colors ${purchaseMode === "individual" ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-ink"}`}
                    >
                      개별 입력
                    </button>
                    <button
                      type="button"
                      aria-pressed={purchaseMode === "bulk"}
                      disabled={loading}
                      onClick={() => {
                        setPurchaseMode("bulk");
                        setError("");
                      }}
                      className={`h-11 flex-1 rounded-lg text-sm font-semibold transition-colors ${purchaseMode === "bulk" ? "bg-white text-primary shadow-sm" : "text-slate-600 hover:text-ink"}`}
                    >
                      일괄 붙여넣기
                    </button>
                  </div>

                  {purchaseMode === "bulk" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="purchase-bulk-emails" className={labelCls}>
                        이메일 목록 *
                      </Label>
                      <textarea
                        id="purchase-bulk-emails"
                        placeholder={"teacher1@school.kr\nteacher2@school.kr\nteacher3@school.kr"}
                        value={purchaseBulkEmails}
                        onChange={(e) => setPurchaseBulkEmails(e.target.value)}
                        rows={8}
                        className="w-full bg-white border border-slate-300 text-ink placeholder:text-slate-500 text-base font-mono rounded-xl p-4 focus:border-blue-500 focus:ring-blue-500 outline-none resize-y"
                      />
                      <p className="text-[13px] text-slate-600">
                        한 줄에 하나씩, 또는 쉼표(,) 구분. 이름 없이 이메일만으로 등록됩니다. 최대 10명.
                      </p>
                      {purchaseBulkEmails.trim() && (
                        <div className="text-sm text-gray-600 bg-gray-50 rounded-xl p-3">
                          인식된 이메일:{" "}
                          <span className="font-bold text-teal-700">
                            {
                              purchaseBulkEmails
                                .split(/[\n,;\s]+/)
                                .map((e) => e.trim())
                                .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).length
                            }
                            개
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="font-bold">교사 정보 ({purchaseTeachers.length}명)</h2>
                        <span className="text-[13px] text-slate-600">최대 10명</span>
                      </div>

                      {purchaseTeachers.map((t, i) => (
                        <div key={i} className="space-y-3 border-t border-slate-200 pt-4">
                          {purchaseTeachers.length > 1 && (
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-gray-700">교사 {i + 1}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setPurchaseTeachers((prev) => prev.filter((_, idx) => idx !== i))}
                                aria-label={`교사 ${i + 1} 삭제`}
                                className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-red-700"
                              >
                                <Trash2 className="size-4" aria-hidden />
                                삭제
                              </button>
                            </div>
                          )}
                          <div className="space-y-1.5">
                            <Label htmlFor={`purchase-name-${i}`} className={labelCls}>
                              이름 *
                            </Label>
                            <Input
                              id={`purchase-name-${i}`}
                              aria-label={`교사 ${i + 1} 이름`}
                              autoComplete="name"
                              placeholder="홍길동"
                              value={t.name}
                              onChange={(e) =>
                                setPurchaseTeachers((prev) =>
                                  prev.map((row, idx) => (idx === i ? { ...row, name: e.target.value } : row)),
                                )
                              }
                              className={inputCls}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`purchase-email-${i}`} className={labelCls}>
                              이메일 *
                            </Label>
                            <Input
                              id={`purchase-email-${i}`}
                              aria-label={`교사 ${i + 1} 이메일`}
                              type="email"
                              autoComplete="email"
                              placeholder="teacher@school.kr"
                              value={t.email}
                              onChange={(e) =>
                                setPurchaseTeachers((prev) =>
                                  prev.map((row, idx) => (idx === i ? { ...row, email: e.target.value } : row)),
                                )
                              }
                              className={inputCls}
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`purchase-subject-${i}`} className={labelCls}>
                              담당 과목 (선택)
                            </Label>
                            <Input
                              id={`purchase-subject-${i}`}
                              aria-label={`교사 ${i + 1} 담당 과목`}
                              list="subject-options"
                              placeholder="예: 수학"
                              value={t.subject}
                              onChange={(e) =>
                                setPurchaseTeachers((prev) =>
                                  prev.map((row, idx) => (idx === i ? { ...row, subject: e.target.value } : row)),
                                )
                              }
                              className={inputCls}
                            />
                          </div>
                        </div>
                      ))}

                      {purchaseTeachers.length < 10 && (
                        <button
                          type="button"
                          onClick={() => setPurchaseTeachers((prev) => [...prev, { name: "", email: "", subject: "" }])}
                          className="w-full h-12 rounded-xl border border-dashed border-teal-400 text-teal-700 font-semibold hover:bg-emerald-50/50 transition-colors"
                        >
                          + 교사 추가
                        </button>
                      )}
                    </div>
                  )}

                  {error && (
                    <p
                      role="alert"
                      aria-live="polite"
                      className="text-sm text-red-600 font-medium bg-red-50 p-3 rounded-xl"
                    >
                      {error}
                    </p>
                  )}
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-xl text-base font-bold">
                    {loading ? "등록 중..." : "등록하기"}
                  </Button>
                </form>
              )}

              {/* ===== 학교 요청 완료 ===== */}
              {step === "requestSent" && (
                <div role="status" className="space-y-5 text-center">
                  <div className="mx-auto grid size-16 place-items-center rounded-full bg-blue-50 text-primary">
                    <Mail className="size-8" aria-hidden />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-ink">요청이 접수되었습니다!</h2>
                    <p className="text-base text-slate-600 mt-2">
                      관리자 확인 후 학교 코드가 이메일로 발송됩니다.
                      <br />
                      코드를 받으신 후 동료 선생님들에게 공유해주세요.
                    </p>
                  </div>
                  {error && (
                    <p role="alert" className="text-sm text-red-700">
                      {error}
                    </p>
                  )}
                  <Button
                    variant="outline"
                    disabled={loading}
                    onClick={reset}
                    className="border border-slate-300 text-gray-700 font-semibold h-11 rounded-xl hover:bg-gray-50"
                  >
                    처음으로
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </PublicShell>
  );
}
