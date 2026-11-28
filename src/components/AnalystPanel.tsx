"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Link from "next/link";
import { Check, ChevronDown, ChevronRight, Loader2, RotateCcw, Send, Sparkles, Wrench, X } from "lucide-react";
import { useApp } from "./AppState";
import { api, Badge, Button, notifyDataChanged } from "./ui";

interface Proposal { proposalId: number; kind: "create_task" | "update_campaign"; summary: string; payload: Record<string, unknown>; rationale: string; evidence?: string | null }
interface Msg { role: "user" | "assistant"; content: string; toolCalls?: { name: string; args: unknown; ok: boolean; error?: string }[]; proposals?: Proposal[]; error?: boolean; asOf?: string }

const SUGGESTIONS = [
  "How many unique external attendees do we have, and are we on track against target?",
  "Which campaign has the highest cost per verified attendee, and why?",
  "Where is the largest funnel drop-off?",
  "Paid Social is underperforming. What should we do?",
  "What should the team prioritise this week?",
  "What is the age and gender split of our attendees?",
];

export function AnalystPanel() {
  const { analystOpen, setAnalystOpen, view, meta, analystPrompt, clearPrompt } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { try { const s = sessionStorage.getItem("cgos:chat"); if (s) setMsgs(JSON.parse(s)); } catch { /* ignore */ } }, []);
  useEffect(() => { try { sessionStorage.setItem("cgos:chat", JSON.stringify(msgs.slice(-40))); } catch { /* ignore */ } endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);
  useEffect(() => { if (analystPrompt && analystOpen && !busy) { send(analystPrompt); clearPrompt(); } });

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next); setInput(""); setBusy(true);
    try {
      const filters = { campaignId: view.campaignId || null, channel: view.channel || null, ownerId: view.ownerId || null, audience: view.audience || null };
      const res = await api<{ answer: string; toolCalls: Msg["toolCalls"]; proposals: Proposal[] }>("/api/ai/chat", {
        method: "POST", json: { messages: next.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })), asOf: view.asOf, filters },
      });
      setMsgs([...next, { role: "assistant", content: res.answer, toolCalls: res.toolCalls, proposals: res.proposals, asOf: view.asOf }]);
    } catch (e) {
      const msg = (e as Error).message;
      setMsgs([...next, { role: "assistant", content: /\(50[234]\)/.test(msg) ? "The AI service took too long to respond (it may be busy). Please try again in a moment — the dashboard and campaign tools are unaffected." : msg, error: true }]);
    } finally { setBusy(false); }
  }

  if (!analystOpen) return null;
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-line bg-surface-1 shadow-2xl sm:w-[440px]">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-blue-50 text-accent"><Sparkles size={15} /></div>
          <div>
            <div className="text-sm font-semibold">AI Growth Analyst</div>
            <div className="text-[11px] text-ink-3">Reads live app data · snapshot {view.asOf || "…"} · {meta?.aiModel}</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button title="New conversation" onClick={() => setMsgs([])} className="rounded p-1.5 text-ink-3 hover:bg-slate-100"><RotateCcw size={15} /></button>
          <button title="Close" onClick={() => setAnalystOpen(false)} className="rounded p-1.5 text-ink-3 hover:bg-slate-100"><X size={16} /></button>
        </div>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {meta && !meta.aiConfigured && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">The AI provider key is not configured on this server (GEMINI_API_KEY). Analytics and campaign tools work; chat will return a configuration message.</div>
        )}
        {msgs.length === 0 && (
          <div>
            <p className="text-sm text-ink-2">Ask about performance, diagnose problems, or get recommendations. Every number comes from tool calls against the current database; actions need your approval.</p>
            <div className="mt-3 space-y-1.5">
              {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="block w-full rounded-lg border border-line px-3 py-2 text-left text-xs text-ink hover:border-accent hover:bg-blue-50/40">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => <Message key={i} m={m} />)}
        {busy && <div className="flex items-center gap-2 text-xs text-ink-3"><Loader2 size={14} className="animate-spin" /> Querying campaign data…</div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="border-t border-line p-3">
        <div className="flex items-end gap-2 rounded-xl border border-line bg-white p-2 focus-within:border-accent">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
            rows={2} placeholder="Ask the analyst… (Enter to send)" className="max-h-40 flex-1 resize-none text-sm outline-none" />
          <Button type="submit" variant="primary" size="sm" disabled={busy || !input.trim()} aria-label="Send"><Send size={14} /></Button>
        </div>
      </form>
    </aside>
  );
}

function Message({ m }: { m: Msg }) {
  const [showTools, setShowTools] = useState(false);
  if (m.role === "user") return <div className="ml-8 rounded-xl rounded-tr-sm bg-accent px-3 py-2 text-sm text-white">{m.content}</div>;
  return (
    <div className="mr-2">
      <div className={m.error ? "rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" : "md text-sm leading-relaxed text-ink"}>
        {m.error ? m.content : <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>}
      </div>
      {m.toolCalls && m.toolCalls.length > 0 && (
        <div className="mt-2">
          <button onClick={() => setShowTools(!showTools)} className="flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink-2">
            {showTools ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<Wrench size={11} /> Evidence: {m.toolCalls.length} data quer{m.toolCalls.length === 1 ? "y" : "ies"}{m.asOf ? ` · as of ${m.asOf}` : ""}
          </button>
          {showTools && (
            <ul className="mt-1 space-y-1 rounded-lg bg-surface-0 p-2 font-mono text-[10.5px] text-ink-2">
              {m.toolCalls.map((t, i) => <li key={i} className={t.ok ? "" : "text-red-600"}>{t.name}({JSON.stringify(t.args)}){t.ok ? "" : ` → ${t.error}`}</li>)}
            </ul>
          )}
        </div>
      )}
      {m.proposals?.map((p) => <ProposalCard key={p.proposalId} p={p} />)}
    </div>
  );
}

function ProposalCard({ p }: { p: Proposal }) {
  const { meta } = useApp();
  const ownerName = (id: unknown) => meta?.options.owners.find((o) => o.id === id)?.name ?? String(id);
  const campName = (id: unknown) => (id ? meta?.options.campaigns.find((c) => c.id === id)?.name ?? String(id) : "General");
  const [state, setState] = useState<"pending" | "approved" | "rejected">("pending");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id?: number | string } | null>(null);
  const [dueDate, setDueDate] = useState(String(p.payload.dueDate ?? ""));
  useEffect(() => {
    try { const s = localStorage.getItem(`cgos:proposal:${p.proposalId}`); if (s) setState(s as "approved"); } catch { /* ignore */ }
  }, [p.proposalId]);
  async function decide(decision: "approve" | "reject") {
    setBusy(true); setErr(null);
    try {
      const edits = p.kind === "create_task" && dueDate && dueDate !== p.payload.dueDate ? { dueDate } : undefined;
      const r = await api<{ status: "approved" | "rejected"; result?: { id?: number } }>(`/api/ai/proposals/${p.proposalId}`, { method: "POST", json: { decision, edits } });
      setState(r.status); setResult(r.result ?? null);
      try { localStorage.setItem(`cgos:proposal:${p.proposalId}`, r.status); } catch { /* ignore */ }
      if (r.status === "approved") notifyDataChanged();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const pl = p.payload;
  return (
    <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-accent-strong">Proposed action · needs your approval</div>
        {state !== "pending" && <Badge tone={state === "approved" ? "good" : "neutral"}>{state}</Badge>}
      </div>
      {p.kind === "create_task" ? (
        <dl className="mt-2 grid grid-cols-[80px_1fr] gap-x-2 gap-y-1 text-xs">
          <dt className="text-ink-3">Task</dt><dd className="font-medium">{String(pl.title)}</dd>
          {pl.description ? <><dt className="text-ink-3">Details</dt><dd>{String(pl.description)}</dd></> : null}
          <dt className="text-ink-3">Campaign</dt><dd>{campName(pl.campaignId)}</dd>
          <dt className="text-ink-3">Owner</dt><dd>{ownerName(pl.ownerId)}</dd>
          <dt className="text-ink-3">Due</dt><dd>{state === "pending" ? <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="rounded border border-line bg-white px-1 py-0.5 text-xs" /> : dueDate}</dd>
          <dt className="text-ink-3">Priority</dt><dd>{String(pl.priority ?? "medium")}</dd>
        </dl>
      ) : (
        <div className="mt-2 text-xs"><span className="font-medium">{p.summary}</span></div>
      )}
      <p className="mt-2 text-xs text-ink-2"><span className="font-medium text-ink">Why: </span>{p.rationale}</p>
      {err && <p className="mt-2 text-xs text-red-700">{err}</p>}
      {state === "pending" ? (
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => decide("approve")}><Check size={13} />Approve & save</Button>
          <Button size="sm" disabled={busy} onClick={() => decide("reject")}>Reject</Button>
        </div>
      ) : state === "approved" ? (
        <p className="mt-2 text-xs text-emerald-800">Saved to the database{result?.id ? ` (${p.kind === "create_task" ? "task #" : "campaign "}${result.id})` : ""}. <Link className="underline" href={p.kind === "create_task" ? "/tasks" : `/campaigns/${pl.campaignId}`}>Open in manager →</Link></p>
      ) : <p className="mt-2 text-xs text-ink-3">Rejected — nothing was changed.</p>}
    </div>
  );
}
