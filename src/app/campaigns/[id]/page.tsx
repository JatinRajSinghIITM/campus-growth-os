"use client";
import Link from "next/link";
import { use, useState } from "react";
import { ArrowLeft, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import type { MetricsResult } from "@/lib/metrics/engine";
import { useApp, useFetch, viewQuery } from "@/components/AppState";
import { CampaignForm, type CampaignRow } from "@/components/CampaignForm";
import { TaskTable, type Task } from "@/components/Tasks";
import { api, Badge, Button, Card, Empty, ErrorNote, Field, inr, Input, Modal, notifyDataChanged, num, OriginBadge, pct, Select, SignalBadge, Stat, StatusPill } from "@/components/ui";

interface Note { id: number; kind: string; body: string; done: boolean; owner_name: string | null; due_date: string | null; data_origin: string; created_at: string }
interface Entry { id: number; entry_date: string; spend_inr: number; impressions: number; clicks: number; sessions: number; registration_starts: number; identified_people: number; registrations: number; confirmed: number; attendees: number; note: string | null; data_origin: string }
interface Detail { campaign: CampaignRow; tasks: Task[]; notes: Note[]; entries: Entry[] }

export default function CampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { view, askAnalyst } = useApp();
  const { data: d, error } = useFetch<Detail>(`/api/campaigns/${id}`);
  const { data: m } = useFetch<MetricsResult>(view.asOf ? `/api/metrics?${viewQuery(view, { campaignId: "", channel: "", ownerId: "", audience: "" })}` : null);
  const [editing, setEditing] = useState(false);
  const [budget, setBudget] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const row = m?.campaigns.find((c) => c.campaignId === id);

  async function quick(body: Record<string, unknown>) {
    try { setErr(null); await api(`/api/campaigns/${id}`, { method: "PATCH", json: body }); setBudget(""); notifyDataChanged(); } catch (e) { setErr((e as Error).message); }
  }
  if (error) return <ErrorNote error={error} />;
  if (!d) return <div className="text-sm text-ink-3">Loading…</div>;
  const c = d.campaign;
  return (
    <div className="space-y-5">
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink"><ArrowLeft size={12} />All campaigns</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-xl font-semibold">{c.name}</h1><StatusPill status={c.status} /><OriginBadge origin={c.data_origin} />{row && <SignalBadge signal={row.signal} reasons={row.signalReasons} />}</div>
          <p className="mt-1 text-sm text-ink-2">{c.id} · {c.channel} · {c.start_date ?? "?"} → {c.end_date ?? "?"}</p>
          {c.objective && <p className="mt-1 max-w-3xl text-sm text-ink-2"><span className="text-ink-3">Objective:</span> {c.objective}</p>}
          {c.target_audience && <p className="max-w-3xl text-sm text-ink-2"><span className="text-ink-3">Audience:</span> {c.target_audience}</p>}
        </div>
        <div className="flex gap-2">
          <Button onClick={() => askAnalyst(`Diagnose ${c.name} (${c.id}) as of ${view.asOf}. Compare it with the other campaigns and recommend what to do.`)}><Sparkles size={14} />Ask analyst</Button>
          <Button variant="primary" onClick={() => setEditing(true)}><Pencil size={14} />Edit campaign</Button>
        </div>
      </div>
      <ErrorNote error={err} />

      {row && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Net spend" value={inr(row.cumulativeSpend)} sub={`as of ${view.asOf}`} />
            <Stat label="Budget" value={inr(row.budget)} sub={row.budgetRemaining !== null ? `${inr(row.budgetRemaining)} remaining` : undefined} tone={row.budgetRemaining !== null && row.budgetRemaining < 0 ? "bad" : "default"} />
            <Stat label="Registrations" value={num(row.registrations)} sub={`${pct(row.peopleToRegistration)} of ${num(row.identifiedPeople)} people`} />
            <Stat label="Verified attendees" value={num(row.verifiedAttendees)} sub={`show rate ${pct(row.showRate)}`} />
            <Stat label="Cost / registration" value={inr(row.costPerRegistration)} />
            <Stat label="Cost / verified attendee" value={inr(row.costPerAttendee)} sub={row.rankByCostPerAttendee ? `rank ${row.rankByCostPerAttendee} of ${m!.campaigns.filter((x) => x.costPerAttendee !== null).length}` : undefined} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Decision signal" subtitle={`Thresholds: target ₹${row.targetCpaInr ?? "—"} per verified attendee · min show rate ${pct(row.minShowRate, 0)}`}>
              <SignalBadge signal={row.signal} />
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-ink-2">{row.signalReasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </Card>
            <Card title="Quick budget update" subtitle={c.budget_origin ? `Current budget source: ${c.budget_origin}` : undefined}>
              <div className="flex items-end gap-2">
                <Field label="New budget (₹)"><Input type="number" min={0} step={500} value={budget} placeholder={String(c.budget_inr ?? "")} onChange={(e) => setBudget(e.target.value)} /></Field>
                <Button variant="primary" disabled={budget === ""} onClick={() => quick({ budgetInr: Number(budget) })}>Save</Button>
              </div>
              <div className="mt-3 flex items-center gap-2 text-xs"><span className="text-ink-3">Status:</span>
                <select value={c.status} onChange={(e) => quick({ status: e.target.value })} className="rounded border border-line bg-white px-1.5 py-1 text-xs">{["planned", "active", "paused", "completed", "cancelled"].map((s) => <option key={s}>{s}</option>)}</select>
              </div>
            </Card>
            <Card title="Funnel (this campaign)">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                {[["Impressions", num(row.impressions)], ["CTR", pct(row.ctr)], ["Sessions", num(row.sessions)], ["Click → session", pct(row.clickToSession)], ["Registration starts", num(row.registrationStarts)], ["Session → start", pct(row.sessionToStart)], ["Confirmed", num(row.confirmed)], ["Cancelled", `${num(row.cancelled)} (${pct(row.cancellationRate)})`], ["Waitlisted", num(row.waitlisted)], ["Reg → attended", pct(row.registrationToAttendance)]].map(([k, v]) => <div key={k} className="flex justify-between border-b border-dashed border-line pb-1"><dt className="text-ink-3">{k}</dt><dd className="tabular font-medium">{v}</dd></div>)}
              </dl>
            </Card>
          </div>
        </>
      )}

      <Card title="Tasks" subtitle="Execution items for this campaign">
        <TaskTable tasks={d.tasks} showCampaign={false} defaultCampaignId={id} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <NotesCard campaignId={id} notes={d.notes} />
        <EntriesCard campaignId={id} entries={d.entries} />
      </div>

      <Modal open={editing} onClose={() => setEditing(false)} title={`Edit ${c.name}`} wide><CampaignForm initial={c} onDone={() => setEditing(false)} /></Modal>
    </div>
  );
}

function NotesCard({ campaignId, notes }: { campaignId: string; notes: Note[] }) {
  const { meta } = useApp();
  const [body, setBody] = useState(""); const [kind, setKind] = useState("note"); const [owner, setOwner] = useState(""); const [due, setDue] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function add() {
    try { setErr(null); await api(`/api/notes`, { method: "POST", json: { campaignId, kind, body, ownerId: owner || null, dueDate: due || null } }); setBody(""); setDue(""); notifyDataChanged(); } catch (e) { setErr((e as Error).message); }
  }
  async function toggle(n: Note) { await api(`/api/notes/${n.id}`, { method: "PATCH", json: { done: !n.done } }); notifyDataChanged(); }
  async function del(n: Note) { await api(`/api/notes/${n.id}`, { method: "DELETE" }); notifyDataChanged(); }
  return (
    <Card title="Notes & action items">
      <div className="space-y-2">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="Add a note or action item…" className="w-full rounded-lg border border-line px-2.5 py-1.5 text-sm outline-none focus:border-accent" />
        <div className="flex flex-wrap items-center gap-2">
          <Select value={kind} onChange={(e) => setKind(e.target.value)} className="!w-auto !py-1 text-xs"><option value="note">Note</option><option value="action_item">Action item</option></Select>
          {kind === "action_item" && <><Select value={owner} onChange={(e) => setOwner(e.target.value)} className="!w-auto !py-1 text-xs"><option value="">Owner…</option>{meta?.options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="!w-auto !py-1 text-xs" /></>}
          <Button size="sm" variant="primary" disabled={body.trim().length < 2} onClick={add}><Plus size={12} />Add</Button>
        </div>
        <ErrorNote error={err} />
      </div>
      <ul className="mt-3 divide-y divide-line">
        {notes.length === 0 && <li className="py-3 text-xs text-ink-3">No notes yet.</li>}
        {notes.map((n) => (
          <li key={n.id} className="flex items-start gap-2 py-2 text-sm">
            {n.kind === "action_item" ? <input type="checkbox" checked={n.done} onChange={() => toggle(n)} className="mt-1" /> : <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />}
            <div className="flex-1">
              <div className={n.done ? "text-ink-3 line-through" : ""}>{n.body}</div>
              <div className="mt-0.5 flex gap-2 text-[11px] text-ink-3">{n.kind === "action_item" && <Badge tone="blue">action item</Badge>}{n.owner_name && <span>{n.owner_name}</span>}{n.due_date && <span>due {n.due_date}</span>}{n.data_origin === "simulated" && <OriginBadge origin="simulated" />}</div>
            </div>
            <button onClick={() => del(n)} className="text-ink-3 hover:text-red-600" title="Delete"><Trash2 size={13} /></button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function EntriesCard({ campaignId, entries }: { campaignId: string; entries: Entry[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ entryDate: "2025-04-15", spendInr: "0", impressions: "0", clicks: "0", sessions: "0", registrationStarts: "0", identifiedPeople: "0", registrations: "0", confirmed: "0", attendees: "0", note: "", origin: "user" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      setErr(null);
      await api(`/api/entries`, { method: "POST", json: { campaignId, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, ["entryDate", "note", "origin"].includes(k) ? v : Number(v)])) } });
      setOpen(false); notifyDataChanged();
    } catch (e) { setErr((e as Error).message); }
  }
  async function del(e: Entry) { if (!confirm("Delete this entry?")) return; await api(`/api/entries/${e.id}`, { method: "DELETE" }); notifyDataChanged(); }
  return (
    <Card title="Performance entries (non-historical)" subtitle="Log spend adjustments or results for new/simulated activity. Included in all analytics and clearly flagged." action={<Button size="sm" onClick={() => setOpen(true)}><Plus size={12} />Add entry</Button>}>
      {entries.length === 0 ? <Empty>No user or simulated entries. Historical source data is read-only.</Empty> : (
        <table className="w-full text-xs">
          <thead className="text-left text-[11px] uppercase text-ink-3"><tr>{["Date", "Spend", "Regs", "Attendees", "Origin", "Note", ""].map((h) => <th key={h} className="py-1 pr-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{entries.map((e) => <tr key={e.id} className="border-t border-line"><td className="py-1.5 pr-2">{e.entry_date}</td><td className="tabular pr-2">{inr(e.spend_inr)}</td><td className="tabular pr-2">{num(e.registrations)}</td><td className="tabular pr-2">{num(e.attendees)}</td><td className="pr-2"><OriginBadge origin={e.data_origin} /></td><td className="max-w-[160px] truncate pr-2 text-ink-3">{e.note}</td><td><button onClick={() => del(e)} className="text-ink-3 hover:text-red-600"><Trash2 size={12} /></button></td></tr>)}</tbody>
        </table>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Add performance entry" wide>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Date"><Input type="date" value={f.entryDate} onChange={(e) => setF({ ...f, entryDate: e.target.value })} /></Field>
          <Field label="Net spend (₹, negative = credit)"><Input type="number" value={f.spendInr} onChange={(e) => setF({ ...f, spendInr: e.target.value })} /></Field>
          <Field label="Origin"><Select value={f.origin} onChange={(e) => setF({ ...f, origin: e.target.value })}><option value="user">User-entered (real)</option><option value="simulated">Simulated</option></Select></Field>
          {(["impressions", "clicks", "sessions", "registrationStarts", "identifiedPeople", "registrations", "confirmed", "attendees"] as const).map((k) => (
            <Field key={k} label={k.replace(/([A-Z])/g, " $1").toLowerCase()}><Input type="number" min={0} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
          ))}
        </div>
        <Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <p className="mt-2 text-[11px] text-ink-3">People / registration / attendee counts in entries are reported increments and cannot be de-duplicated against source person IDs.</p>
        <ErrorNote error={err} />
        <div className="mt-3 flex justify-end gap-2"><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={save}>Save entry</Button></div>
      </Modal>
    </Card>
  );
}
