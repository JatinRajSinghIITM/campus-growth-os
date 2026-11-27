"use client";
import { useState } from "react";
import { CheckCircle2, Circle, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useApp } from "./AppState";
import { api, Badge, Button, Empty, ErrorNote, Field, Input, Modal, notifyDataChanged, OriginBadge, Select } from "./ui";

export interface Task { id: number; campaign_id: string | null; campaign_name: string | null; title: string; description: string | null; owner_id: string | null; owner_name: string | null; due_date: string | null; status: string; priority: string; progress: number; created_by: string; proposal_id: number | null; data_origin: string; completed_at: string | null }

export function TaskForm({ initial, defaultCampaignId, onDone }: { initial?: Task | null; defaultCampaignId?: string; onDone: () => void }) {
  const { meta } = useApp();
  const [f, setF] = useState({
    title: initial?.title ?? "", description: initial?.description ?? "", campaignId: initial?.campaign_id ?? defaultCampaignId ?? "",
    ownerId: initial?.owner_id ?? "", dueDate: initial?.due_date ?? "", status: initial?.status ?? "todo", priority: initial?.priority ?? "medium", progress: initial?.progress ?? 0,
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | number) => setF({ ...f, [k]: v });
  async function save() {
    setBusy(true); setErr(null);
    const body = { ...f, campaignId: f.campaignId || null, ownerId: f.ownerId || null, dueDate: f.dueDate || null, description: f.description || null, progress: Number(f.progress) };
    try {
      if (initial) await api(`/api/tasks/${initial.id}`, { method: "PATCH", json: body });
      else await api(`/api/tasks`, { method: "POST", json: body });
      notifyDataChanged(); onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Launch referral reward test" /></Field>
      <Field label="Description / success criterion"><textarea className="w-full rounded-lg border border-line px-2.5 py-1.5 text-sm outline-none focus:border-accent" rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Campaign"><Select value={f.campaignId} onChange={(e) => set("campaignId", e.target.value)}><option value="">General (no campaign)</option>{meta?.options.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Owner"><Select value={f.ownerId} onChange={(e) => set("ownerId", e.target.value)}><option value="">Unassigned</option>{meta?.options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
        <Field label="Deadline"><Input type="date" value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></Field>
        <Field label="Priority"><Select value={f.priority} onChange={(e) => set("priority", e.target.value)}>{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => set("status", e.target.value)}>{["todo", "in_progress", "blocked", "done"].map((p) => <option key={p} value={p}>{p.replace("_", " ")}</option>)}</Select></Field>
        <Field label={`Progress ${f.progress}%`}><input type="range" min={0} max={100} step={5} value={f.progress} onChange={(e) => set("progress", Number(e.target.value))} className="w-full" /></Field>
      </div>
      <ErrorNote error={err} />
      <div className="flex justify-end gap-2"><Button onClick={onDone}>Cancel</Button><Button variant="primary" disabled={busy} onClick={save}>{initial ? "Save changes" : "Create task"}</Button></div>
    </div>
  );
}

export function TaskTable({ tasks, showCampaign = true, defaultCampaignId }: { tasks: Task[]; showCampaign?: boolean; defaultCampaignId?: string }) {
  const [editing, setEditing] = useState<Task | null>(null);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function patch(t: Task, body: Record<string, unknown>) {
    try { setErr(null); await api(`/api/tasks/${t.id}`, { method: "PATCH", json: body }); notifyDataChanged(); } catch (e) { setErr((e as Error).message); }
  }
  async function remove(t: Task) {
    if (!confirm(`Delete task "${t.title}"?`)) return;
    try { await api(`/api/tasks/${t.id}`, { method: "DELETE" }); notifyDataChanged(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <div>
      <div className="mb-2 flex justify-end"><Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus size={13} />New task</Button></div>
      <ErrorNote error={err} />
      {tasks.length === 0 ? <Empty>No tasks yet.</Empty> : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-xs">
            <thead className="bg-surface-0 text-left text-[11px] uppercase tracking-wide text-ink-3"><tr>{["", "Task", showCampaign ? "Campaign" : null, "Owner", "Deadline", "Priority", "Status", "Progress", "Source", ""].filter((h) => h !== null).map((h, i) => <th key={i} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {tasks.map((t) => {
                const overdue = t.due_date && t.status !== "done" && t.due_date < new Date().toISOString().slice(0, 10);
                return (
                  <tr key={t.id} className="border-t border-line align-top hover:bg-slate-50/60">
                    <td className="px-3 py-2"><button title={t.status === "done" ? "Reopen" : "Mark complete"} onClick={() => patch(t, { status: t.status === "done" ? "todo" : "done", progress: t.status === "done" ? 0 : 100 })}>{t.status === "done" ? <CheckCircle2 size={16} className="text-emerald-600" /> : <Circle size={16} className="text-ink-3" />}</button></td>
                    <td className="max-w-[340px] px-3 py-2"><div className={t.status === "done" ? "text-ink-3 line-through" : "font-medium"}>{t.title}</div>{t.description && <div className="mt-0.5 line-clamp-2 text-ink-3">{t.description}</div>}</td>
                    {showCampaign && <td className="whitespace-nowrap px-3 py-2 text-ink-2">{t.campaign_name ?? "General"}</td>}
                    <td className="whitespace-nowrap px-3 py-2">{t.owner_name ?? <span className="text-ink-3">Unassigned</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2">{t.due_date ?? "—"}</td>
                    <td className="px-3 py-2"><Badge tone={t.priority === "urgent" || t.priority === "high" ? "warn" : "neutral"}>{t.priority}</Badge></td>
                    <td className="px-3 py-2">
                      <select value={t.status} onChange={(e) => patch(t, { status: e.target.value })} className="rounded border border-line bg-white px-1 py-0.5 text-xs">{["todo", "in_progress", "blocked", "done"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
                    </td>
                    <td className="px-3 py-2"><div className="flex items-center gap-1.5"><div className="h-1.5 w-16 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-[#257de0]" style={{ width: `${t.progress}%` }} /></div><span className="tabular text-ink-3">{t.progress}%</span></div></td>
                    <td className="px-3 py-2">{t.created_by === "ai_analyst" ? <Badge tone="blue"><Sparkles size={10} />AI · approved</Badge> : t.data_origin === "simulated" ? <OriginBadge origin="simulated" /> : <Badge>Team</Badge>}{overdue && <Badge tone="bad" className="ml-1">overdue</Badge>}</td>
                    <td className="whitespace-nowrap px-3 py-2"><button title="Edit" onClick={() => setEditing(t)} className="mr-2 text-ink-3 hover:text-ink"><Pencil size={13} /></button><button title="Delete" onClick={() => remove(t)} className="text-ink-3 hover:text-red-600"><Trash2 size={13} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title="New task"><TaskForm defaultCampaignId={defaultCampaignId} onDone={() => setCreating(false)} /></Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit task">{editing && <TaskForm initial={editing} onDone={() => setEditing(null)} />}</Modal>
    </div>
  );
}
