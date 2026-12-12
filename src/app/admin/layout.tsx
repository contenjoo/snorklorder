"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  ChartColumn, Globe, Inbox, LayoutDashboard, Link2, Menu, ReceiptText,
  School, Search, Users, type LucideIcon,
} from "lucide-react";
import { CommandPalette } from "@/components/admin/command-palette";
import { SnorklBrand } from "@/components/snorkl-brand";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean; also?: string[] };
const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "주문 관리",
    items: [
      { href: "/admin", label: "대시보드", icon: LayoutDashboard, mobile: true },
      { href: "/admin/accounts", label: "계정 요청", icon: ReceiptText, mobile: true, also: ["/admin/processing-mail"] },
      { href: "/admin/requests", label: "학교 요청", icon: Inbox, mobile: true },
    ],
  },
  {
    label: "학교 관리",
    items: [
      { href: "/admin/schools", label: "학교", icon: School, mobile: true },
      { href: "/admin/teachers", label: "교사", icon: Users, mobile: true },
      { href: "/admin/domains", label: "도메인", icon: Globe },
    ],
  },
  {
    label: "운영 도구",
    items: [
      { href: "/admin/insights", label: "인사이트", icon: ChartColumn },
      { href: "/admin/confirmation-links", label: "확인 링크", icon: Link2 },
    ],
  },
];

const tabs = navGroups.flatMap(({ items }) => items.filter((item) => item.mobile));

function isActive(item: NavItem, pathname: string) {
  return item.href === pathname || item.also?.includes(pathname);
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="관리자 전체 메뉴" className="space-y-5">
      {navGroups.map((group) => (
        <div key={group.label} className="space-y-1">
          <p className="px-3 pb-1 text-xs font-medium text-blue-200">{group.label}</p>
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive(item, pathname) ? "page" : undefined}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-slate-100 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white aria-[current=page]:bg-blue-600 aria-[current=page]:font-semibold aria-[current=page]:text-white"
            >
              <item.icon className="size-[18px]" aria-hidden />
              {item.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        // 작성 중인 요청·확인창 위로 새 검색을 열어 입력 내용을 잃지 않도록 한다.
        if (!paletteOpen && !menuOpen && document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        setMenuOpen(false);
        setPaletteOpen((prev) => !prev);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, paletteOpen]);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <a href="#admin-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:p-3">본문 바로가기</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-48 flex-col overflow-y-auto bg-ink px-3 py-6 md:flex xl:w-56 xl:px-4">
        <Link href="/admin" aria-label="Snorkl 주문관리" className="mb-6 self-start px-2">
          <SnorklBrand inverse />
        </Link>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="mb-7 flex h-10 shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-sm text-blue-50 hover:bg-white/15"
        >
          <Search className="size-4" aria-hidden />
          통합 검색
          <kbd className="ml-auto rounded border border-white/20 px-1.5 py-0.5 text-[11px]">⌘K</kbd>
        </button>
        <Navigation />
      </aside>

      <header className="sticky top-0 z-20 flex h-15 items-center justify-between gap-2 border-b bg-white px-4 md:hidden">
        <Link href="/admin" aria-label="Snorkl 주문관리"><SnorklBrand /></Link>
        <div className="flex">
          <button
            type="button" aria-label="통합 검색" onClick={() => setPaletteOpen(true)}
            className="grid size-11 place-items-center rounded-xl hover:bg-blue-50"
          >
            <Search className="size-5" aria-hidden />
          </button>
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogTrigger aria-label="전체 메뉴 열기" className="grid size-11 place-items-center rounded-xl hover:bg-blue-50">
              <Menu className="size-5" aria-hidden />
            </DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto bg-ink text-white">
              <DialogTitle className="pl-3">전체 메뉴</DialogTitle>
              <Navigation onNavigate={() => setMenuOpen(false)} />
            </DialogContent>
          </Dialog>
        </div>
      </header>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      <main id="admin-content" tabIndex={-1} className="outline-none md:pl-48 xl:pl-56">
        <div className="mx-auto max-w-[1320px] px-4 pt-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-5 md:py-7 lg:px-7 xl:px-9">
          {children}
        </div>
      </main>

      <nav aria-label="자주 쓰는 메뉴" className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-white px-1 pb-[env(safe-area-inset-bottom)] md:hidden">
        {tabs.map((item) => (
          <Link
            key={item.href} href={item.href}
            aria-current={isActive(item, pathname) ? "page" : undefined}
            className="flex h-16 flex-1 flex-col items-center justify-center gap-1 border-t-2 border-transparent text-[11px] font-medium text-slate-600 aria-[current=page]:border-blue-600 aria-[current=page]:font-bold aria-[current=page]:text-blue-700"
          >
            <item.icon className="size-5" aria-hidden />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
