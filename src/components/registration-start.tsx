import { ArrowRight, ArrowUpRight, Check, ChevronRight, KeyRound, School, UserRound } from "lucide-react";

const choices = [
  {
    id: "search",
    title: "학교 단체구매",
    description: "학교 전체 또는 지역 공동구매로 신청했어요.",
    action: "학교 찾기",
    icon: School,
  },
  {
    id: "individual",
    title: "교사 개인구매",
    description: "개인 또는 소규모로 구매했어요. (1~10명)",
    action: "교사 정보 입력",
    icon: UserRound,
  },
] as const;

export function RegistrationProgress({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol
      aria-label="등록 단계"
      className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold min-[360px]:gap-2 min-[360px]:text-[13px] sm:gap-3 sm:text-sm"
    >
      {["구매 유형", "정보 입력", "접수 결과"].map((label, i) => (
        <li
          key={label}
          aria-current={current === i + 1 ? "step" : undefined}
          className={`flex items-center gap-1.5 ${current === i + 1 ? "text-primary" : "text-slate-500"}`}
        >
          {i > 0 && <span className="mr-0.5 h-px w-2 bg-slate-300 min-[360px]:mr-1 min-[360px]:w-3 sm:w-6" />}
          <span
            className={`grid size-[22px] place-items-center rounded-full text-xs font-bold ${current === i + 1 ? "bg-primary text-white" : current > i + 1 ? "bg-blue-100 text-primary" : "bg-slate-200 text-slate-600"}`}
          >
            {current > i + 1 ? <Check aria-label="완료" className="size-3.5" /> : i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

export function RegistrationStart({ onChoose }: { onChoose: (choice: "search" | "code" | "individual") => void }) {
  return (
    <>
      <div className="registration-ocean flex flex-col items-start justify-center rounded-[22px] px-5 py-6 sm:px-9 sm:py-9 lg:px-12">
        <h1 className="text-[clamp(1.56rem,4vw,2.5rem)] font-extrabold leading-tight tracking-[-0.045em]">
          프리미엄 교사 등록
        </h1>
        <p className="mt-2 max-w-[59%] text-sm leading-relaxed tracking-tight text-[#345774] sm:mt-3 sm:text-[17px]">
          Snorkl에 가입한
          <br className="sm:hidden" /> <strong className="font-bold text-ink">이메일</strong>로 등록해 주세요.
        </p>
        <a
          href="https://snorkl.app"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-white/95 px-3.5 text-[13px] font-bold text-[#154fae] shadow-sm transition-colors hover:bg-blue-50 sm:mt-5 sm:text-sm"
        >
          Snorkl 가입하기 <ArrowUpRight className="size-4" aria-hidden />
        </a>
      </div>
      <section aria-labelledby="purchase-question" className="mt-7 sm:mt-10">
        <div className="mb-4 flex flex-col-reverse gap-4 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="purchase-question" className="text-[22px] font-bold tracking-[-0.04em] sm:text-[26px]">
            어떻게 구매하셨나요?
          </h2>
          <RegistrationProgress current={1} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-5">
          {choices.map(({ id, title, description, action, icon: Icon }) => {
            const school = id === "search";
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChoose(id)}
                className={`group flex w-full items-center gap-3 rounded-[18px] border border-[#d6e1ee] bg-white p-4 text-left shadow-[0_3px_8px_#12385806] transition hover:shadow-[0_6px_20px_#1238580d] sm:flex-col sm:items-start sm:gap-0 sm:p-7 lg:p-8 ${school ? "hover:border-blue-500" : "hover:border-teal-500"}`}
              >
                <span
                  className={`grid size-12 shrink-0 place-items-center rounded-2xl sm:mb-5 sm:size-14 ${school ? "bg-blue-50 text-primary" : "bg-[#e0f8f3] text-[#018575]"}`}
                >
                  <Icon aria-hidden className="size-6 sm:size-[30px]" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1 sm:mb-6">
                  <span className="block text-lg font-bold tracking-[-0.03em] sm:text-[23px]">{title}</span>
                  <span className="mt-1 block text-[14px] leading-relaxed tracking-tight text-slate-600 sm:text-base">
                    {description}
                  </span>
                </span>
                <span className={`flex items-center gap-2 font-bold ${school ? "text-primary" : "text-teal-700"}`}>
                  <span className="hidden sm:inline">{action}</span>
                  <ArrowRight
                    className="hidden size-[19px] transition-transform group-hover:translate-x-1 sm:block"
                    aria-hidden
                  />
                  <ChevronRight className="size-5 sm:hidden" aria-hidden />
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onChoose("code")}
          className="group mx-auto mt-4 flex min-h-12 flex-wrap items-center justify-center gap-x-2 rounded-lg px-1 text-sm tracking-tight text-slate-600 sm:mt-6 sm:text-[15px]"
        >
          <KeyRound aria-hidden className="size-[17px]" /> 학교 코드를 받으셨나요?
          <span className="inline-flex items-center gap-0.5 font-bold text-primary group-hover:underline">
            코드로 등록 <ChevronRight className="size-4" aria-hidden />
          </span>
        </button>
      </section>
    </>
  );
}
