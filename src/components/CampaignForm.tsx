"use client";
import { useState } from "react";
import { useApp } from "./AppState";
import { api, Button, ErrorNote, Field, Input, Select, notifyDataChanged } from "./ui";

export interface CampaignRow { id: string; name: string; channel: string; target_audience: string | null; objective: string | null; owner_id: string | null; status: string; budget_inr: number | null; budget_origin: string | null; start_date: string | null; end_date: string | null; target_cpa_inr: number | null; min_show_rate: number | null; data_origin: string }

export function CampaignForm({ initial, onDone }: { initial?: CampaignRow | null; onDone: (id?: string) => void }) {
  const { meta } = useApp();
  const [f, setF] = useState({
    name: initial?.name ?? "", channel: initial?.channel ?? "", targetAudience: initial?.target_audience ?? "", objective: initial?.objective ?? "",
    ownerId: initial?.owner_id ?? "", status: initial?.status ?? "planned", budgetInr: initial?.budget_inr?.toString() ?? "",
    startDate: initial?.start_date ?? "", endDate: initial?.end_date ?? "", targetCpaInr: initial?.target_cpa_inr?.toString() ?? "150",
    minShowRate: initial?.min_show_rate !== undefined && initial?.min_show_rate !== null ? String(Math.round(Number(initial.min_show_rate) * 100)) : "70",
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  async function save() {
    setBusy(true); setErr(null);
    const body = {
      name: f.name, channel: f.channel, targetAudience: f.targetAudience || null, objective: f.objective || null, ownerId: f.ownerId || null, status: f.status,
      budgetInr: f.budgetInr === "" ? null : Number(f.budgetInr), startDate: f.startDate || null, endDate: f.endDate || null,
      targetCpaInr: f.targetCpaInr === "" ? null : Number(f.targetCpaInr), minShowRate: f.minShowRate === "" ? null : Number(f.minShowRate) / 100,
    };
    try {
      const r = initial ? await api<{ id: string }>(`/api/campaigns/${initial.id}`, { method: "PATCH", json: body }) : await api<{ id: string }>(`/api/campaigns`, { method: "POST", json: body });
      notifyDataChanged(); onDone(r.id);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Campaign name"><Input value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Channel"><Input list="channels" value={f.channel} onChange={(e) => set("channel", e.target.value)} placeholder="e.g. referrals" /><datalist id="channels">{meta?.options.channels.map((c) => <option key={c} value={c} />)}</datalist></Field>
      </div>
      <Field label="Target audience"><Input value={f.targetAudience} onChange={(e) => set("targetAudience", e.target.value)} /></Field>
      <Field label="Objective"><textarea className="w-full rounded-lg border border-line px-2.5 py-1.5 text-sm outline-none focus:border-accent" rows={2} value={f.objective} onChange={(e) => set("objective", e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Owner"><Select value={f.ownerId} onChange={(e) => set("ownerId", e.target.value)}><option value="">Unassigned</option>{meta?.options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => set("status", e.target.value)}>{["planned", "active", "paused", "completed", "cancelled"].map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Budget (₹)"><Input type="number" min={0} step={500} value={f.budgetInr} onChange={(e) => set("budgetInr", e.target.value)} /></Field>
        <Field label="Start date"><Input type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
        <Field label="End date"><Input type="date" value={f.endDate} onChange={(e) => set("endDate", e.target.value)} /></Field>
        <div />
        <Field label="Target cost / verified attendee (₹)" hint="Decision threshold"><Input type="number" min={1} value={f.targetCpaInr} onChange={(e) => set("targetCpaInr", e.target.value)} /></Field>
        <Field label="Minimum show rate (%)" hint="attended ÷ confirmed"><Input type="number" min={0} max={100} value={f.minShowRate} onChange={(e) => set("minShowRate", e.target.value)} /></Field>
      </div>
      <ErrorNote error={err} />
      <div className="flex justify-end gap-2"><Button onClick={() => onDone()}>Cancel</Button><Button variant="primary" disabled={busy} onClick={save}>{initial ? "Save changes" : "Create campaign"}</Button></div>
    </div>
  );
}
