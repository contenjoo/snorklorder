import type { ReactNode } from "react";
import { PublicShell } from "@/components/public-shell";

export function AccessPanel({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="w-full max-w-md rounded-[20px] border border-slate-200 bg-white p-5 text-ink shadow-[0_4px_20px_#12385806] sm:p-8">
      <h1 className="text-[25px] font-bold leading-tight tracking-tight">{title}</h1>
      {subtitle && <p className="mt-2 text-sm leading-relaxed text-slate-600">{subtitle}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export function SchoolAuthShell(props: React.ComponentProps<typeof AccessPanel>) {
  return (
    <PublicShell>
      <main className="grid flex-1 place-items-center px-4 py-8">
        <AccessPanel {...props} />
      </main>
    </PublicShell>
  );
}
