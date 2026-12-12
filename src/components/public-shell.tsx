import Link from "next/link";
import { ArrowUpRight, School } from "lucide-react";
import { SnorklBrand } from "@/components/snorkl-brand";

export function PublicShell({
  children,
  showSchoolLogin = false,
}: {
  children: React.ReactNode;
  showSchoolLogin?: boolean;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink break-keep [overflow-wrap:anywhere]">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex min-h-16 max-w-[1056px] items-center justify-between gap-3 px-4 sm:min-h-[76px] sm:px-8">
          <Link href="/" aria-label="Snorkl 교사 등록 홈" className="inline-flex rounded-lg">
            <SnorklBrand />
          </Link>
          {showSchoolLogin && (
            <Link
              href="/school/login"
              className="flex min-h-11 items-center gap-1.5 rounded-lg text-[13px] font-semibold text-slate-600 hover:text-primary sm:gap-2 sm:text-sm"
            >
              <School className="size-[17px]" aria-hidden />
              학교 관리자 로그인
            </Link>
          )}
        </div>
      </header>
      {children}
      <footer className="mx-auto flex w-full max-w-[1056px] items-center justify-center gap-3 px-4 py-6 text-[13px] text-slate-500">
        <span>
          Powered by <strong className="font-semibold text-slate-600">LearnToday</strong>
        </span>
        <span aria-hidden className="h-3 w-px bg-slate-300" />
        <a
          href="https://snorkl.app"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-0.5 hover:text-primary"
        >
          snorkl.app <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      </footer>
    </div>
  );
}
