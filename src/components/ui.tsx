"use client";
import clsx from "clsx";
import { ArrowUpRight, CircleAlert, CircleCheck, CircleMinus, CircleX, HelpCircle, X } from "lucide-react";
import { useEffect, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";

const inrFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const numFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
export const inr = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? "—" : `${v < 0 ? "−" : ""}₹${inrFmt.format(Math.abs(Math.round(v)))}`);
export const num = (v: number | null | undefined) => (v === null || v === undefined ? "—" : numFmt.format(v));
export const pct = (v: number | null | undefined, digits = 1) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(digits)}%`);
export const compact = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(v));

export function Card({ title, subtitle, action, children, className, bodyClass }: { title?: ReactNode; subtitle?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={clsx("rounded-xl border border-line bg-surface-1 shadow-[0_1px_2px_rgba(16,24,40,0.04)]", className)}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            {title && <h3 className="text-sm font-semibold text-ink">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={clsx("p-4", bodyClass)}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, hint, tone }: { label: string; value: ReactNode; sub?: ReactNode; hint?: string; tone?: "default" | "good" | "bad" }) {
  return (
    <div className="rounded-xl border border-line bg-surface-1 px-4 py-3" title={hint}>
      <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-ink-3">
        {label}
        {hint && <HelpCircle size={11} className="text-ink-3" />}
      </div>
      <div className={clsx("tabular mt-1 text-2xl font-semibold", tone === "bad" ? "text-[var(--critical)]" : "text-ink")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-2">{sub}</div>}
    </div>
  );
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "blue" | "good" | "warn" | "bad" | "violet"; className?: string }) {
  const tones = {
    neutral: "bg-slate-100 text-slate-700 ring-slate-200",
    blue: "bg-blue-50 text-blue-700 ring-blue-200",
    good: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    warn: "bg-amber-50 text-amber-800 ring-amber-200",
    bad: "bg-red-50 text-red-700 ring-red-200",
    violet: "bg-violet-50 text-violet-700 ring-violet-200",
  };
  return <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", tones[tone], className)}>{children}</span>;
}

export function OriginBadge({ origin }: { origin: string }) {
  if (origin === "historical") return <Badge tone="neutral">Historical</Badge>;
  if (origin === "simulated") return <Badge tone="violet">Simulated</Badge>;
  return <Badge tone="blue">User-entered</Badge>;
}

export function SignalBadge({ signal, reasons }: { signal: string; reasons?: string[] }) {
  const map: Record<string, { label: string; icon: ReactNode; tone: "good" | "neutral" | "warn" | "bad" }> = {
    scale: { label: "Scale", icon: <ArrowUpRight size={12} />, tone: "good" },
    hold: { label: "Hold", icon: <CircleMinus size={12} />, tone: "neutral" },
    change: { label: "Change", icon: <CircleAlert size={12} />, tone: "warn" },
    stop: { label: "Stop", icon: <CircleX size={12} />, tone: "bad" },
    insufficient_data: { label: "Not enough data", icon: <HelpCircle size={12} />, tone: "neutral" },
  };
  const m = map[signal] ?? map.insufficient_data;
  return <span title={reasons?.join("\n")}><Badge tone={m.tone}>{m.icon}{m.label}</Badge></span>;
}

export function StatusPill({ status }: { status: string }) {
  const tone = ({ active: "blue", planned: "neutral", paused: "warn", completed: "good", cancelled: "bad", todo: "neutral", in_progress: "blue", blocked: "bad", done: "good" } as const)[status as "active"] ?? "neutral";
  return <Badge tone={tone}>{status === "done" && <CircleCheck size={11} />}{status.replace("_", " ")}</Badge>;
}

export function Button({ variant = "secondary", size = "md", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" }) {
  return (
    <button
      {...p}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm",
        variant === "primary" && "bg-accent text-white hover:bg-accent-strong",
        variant === "secondary" && "border border-line bg-surface-1 text-ink hover:bg-slate-50",
        variant === "ghost" && "text-ink-2 hover:bg-slate-100 hover:text-ink",
        variant === "danger" && "border border-red-200 bg-white text-red-700 hover:bg-red-50",
        className,
      )}
    />
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-3">{hint}</span>}
    </label>
  );
}
export const inputCls = "w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-blue-100";
export function Input(p: InputHTMLAttributes<HTMLInputElement>) { return <input {...p} className={clsx(inputCls, p.className)} />; }
export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) { return <select {...p} className={clsx(inputCls, "pr-7", p.className)} />; }

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-4 pt-16" onMouseDown={onClose}>
      <div className={clsx("w-full rounded-xl border border-line bg-white shadow-xl", wide ? "max-w-2xl" : "max-w-lg")} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-ink-3 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-sm text-ink-3">{children}</div>;
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>;
}

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Fire after any mutation so dashboards, lists and the analyst refresh. */
export function notifyDataChanged() {
  window.dispatchEvent(new Event("cgos:data-changed"));
}
