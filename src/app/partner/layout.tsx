import type { Metadata } from "next";
import { SnorklBrand } from "@/components/snorkl-brand";

export const metadata: Metadata = { title: "Snorkl Partner Portal" };

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="en" className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-10 border-b bg-white">
        <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-4 px-4 sm:min-h-[76px]">
          <SnorklBrand />
          <span className="border-l pl-4 text-sm font-semibold text-slate-600">Partner Portal</span>
          <span className="ml-auto hidden text-sm text-slate-600 sm:inline">LearnToday Korea</span>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
