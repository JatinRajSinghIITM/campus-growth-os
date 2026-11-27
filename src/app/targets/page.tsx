"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useFetch } from "@/components/AppState";
import { api, Button, Card, ErrorNote, Field, inr, Input, Modal, notifyDataChanged, num, OriginBadge } from "@/components/ui";

interface T { id: number; label: string; effective_at: string; identified_people_goal: number; registration_goal: number; visitors_goal: number; budget_inr: number; data_origin: string }

export default function TargetsPage() {
  const { data, error } = useFetch<T[]>("/api/targets");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ label: "", effectiveAt: "2025-04-01T09:00", identifiedPeopleGoal: "3600", registrationGoal: "3200", visitorsGoal: "2200", budgetInr: "300000" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try { setErr(null); await api("/api/targets", { method: "POST", json: f }); setOpen(false); notifyDataChanged(); } catch (e) { setErr((e as Error).message); }
  }
  async function del(t: T) { try { await api(`/api/targets/${t.id}`, { method: "DELETE" }); notifyDataChanged(); } catch (e) { setErr((e as Error).message); } }
  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div><h1 className="text-xl font-semibold">Targets</h1><p className="text-sm text-ink-2">Dated, full-state target versions. Every snapshot uses the version in force at the end of its as-of day — so changing targets never rewrites history.</p></div>
        <Button variant="primary" onClick={() => setOpen(true)}><Plus size={14} />New target version</Button>
      </div>
      <ErrorNote error={error ?? err} />
      <Card bodyClass="p-0">
        <table className="w-full text-sm">
          <thead className="bg-surface-0 text-left text-[11px] uppercase tracking-wide text-ink-3"><tr>{["Version", "Effective from (IST)", "Identified people", "Registrations", "Unique visitors", "Marketing budget", "Origin", ""].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{(data ?? []).map((t) => (
            <tr key={t.id} className="border-t border-line">
              <td className="px-4 py-2 font-medium">{t.label}</td><td className="px-4 py-2">{t.effective_at.replace("T", " ")}</td>
              <td className="tabular px-4 py-2">{num(t.identified_people_goal)}</td><td className="tabular px-4 py-2">{num(t.registration_goal)}</td><td className="tabular px-4 py-2">{num(t.visitors_goal)}</td><td className="tabular px-4 py-2">{inr(t.budget_inr)}</td>
              <td className="px-4 py-2"><OriginBadge origin={t.data_origin} /></td>
              <td className="px-4 py-2">{t.data_origin !== "historical" && <button onClick={() => del(t)} className="text-ink-3 hover:text-red-600" title="Delete"><Trash2 size={14} /></button>}</td>
            </tr>))}</tbody>
        </table>
      </Card>
      <Card title="How targets are used">
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
          <li>Registration goal = distinct external people with a registration; visitor goal = distinct verified external visitors.</li>
          <li>The marketing budget of the active version drives “Remaining budget” and budget utilisation.</li>
          <li>Historical versions (launch plan 15 Jan, revised plan 15 Mar) are read-only; add a new version to change goals from a date onward.</li>
        </ul>
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="New target version">
        <div className="space-y-3">
          <Field label="Label"><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. Stretch plan" /></Field>
          <Field label="Effective from (IST)"><Input type="datetime-local" value={f.effectiveAt} onChange={(e) => setF({ ...f, effectiveAt: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Identified external people"><Input type="number" value={f.identifiedPeopleGoal} onChange={(e) => setF({ ...f, identifiedPeopleGoal: e.target.value })} /></Field>
            <Field label="Registrations"><Input type="number" value={f.registrationGoal} onChange={(e) => setF({ ...f, registrationGoal: e.target.value })} /></Field>
            <Field label="Unique external visitors"><Input type="number" value={f.visitorsGoal} onChange={(e) => setF({ ...f, visitorsGoal: e.target.value })} /></Field>
            <Field label="Marketing budget (₹)"><Input type="number" value={f.budgetInr} onChange={(e) => setF({ ...f, budgetInr: e.target.value })} /></Field>
          </div>
          <ErrorNote error={err} />
          <div className="flex justify-end gap-2"><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={save}>Save version</Button></div>
        </div>
      </Modal>
    </div>
  );
}
