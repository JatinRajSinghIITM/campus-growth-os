"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { BarChart3, Database, Flag, KanbanSquare, Megaphone, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { useApp } from "./AppState";
import { AnalystPanel } from "./AnalystPanel";

const NAV = [
  { href: "/", label: "Dashboard", icon: BarChart3 },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/tasks", label: "Tasks", icon: KanbanSquare },
  { href: "/targets", label: "Targets", icon: Flag },
  { href: "/data", label: "Data & audit", icon: Database },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { meta, analystOpen, setAnalystOpen, metaError } = useApp();
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-surface-1 md:flex">
        <div className="flex items-center gap-2 px-4 py-4">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-sm font-bold text-white">G</div>
          <div>
            <div className="text-sm font-semibold leading-tight">Campus Growth OS</div>
            <div className="text-[11px] text-ink-3">Attendee growth</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-2">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={clsx("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm", active ? "bg-blue-50 font-medium text-accent-strong" : "text-ink-2 hover:bg-slate-50 hover:text-ink")}>
                <n.icon size={16} />{n.label}
              </Link>
            );
          })}
        </nav>
        <div className="m-3 rounded-lg border border-line bg-surface-0 p-3 text-[11px] leading-relaxed text-ink-2">
          <div className="font-medium text-ink">{meta?.event.name ?? "Loading…"}</div>
          <div>Festival 12–13 Apr 2025</div>
          <div>Data 15 Jan – 20 Apr 2025 · IST · INR</div>
          <div className="mt-1 text-ink-3">DB: {meta?.database ?? "…"}</div>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between border-b border-line bg-surface-1 px-4 py-2 md:hidden">
          <span className="text-sm font-semibold">Campus Growth OS</span>
          <div className="flex gap-2 text-xs">{NAV.map((n) => <Link key={n.href} href={n.href} className="text-ink-2">{n.label.split(" ")[0]}</Link>)}</div>
        </div>
        {metaError && <div className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Could not load application data: {metaError}</div>}
        <main className={clsx("mx-auto max-w-[1400px] px-4 py-5 md:px-6", analystOpen && "xl:pr-[440px]")}>{children}</main>
      </div>
      {!analystOpen && (
        <button onClick={() => setAnalystOpen(true)} className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-accent-strong">
          <Sparkles size={16} /> AI Growth Analyst
        </button>
      )}
      <AnalystPanel />
    </div>
  );
}
