"use client";
import { useState } from "react";
import { useApp, useFetch } from "@/components/AppState";
import { api, Badge, Button, Card, num } from "@/components/ui";

interface Audit { id: number; actor: string; action: string; entity: string; entity_id: string | null; after: unknown; created_at: string }

export default function DataPage() {
  const { meta } = useApp();
  const { data: audit } = useFetch<Audit[]>("/api/audit");
  const [msg, setMsg] = useState<string | null>(null);
  async function reset() {
    if (!confirm("Reset ALL operational edits (campaign changes, tasks, notes, entries, user targets, AI proposals) to the seeded state? Historical source data is not affected.")) return;
    const r = await api<{ message: string }>("/api/admin/reset", { method: "POST", json: { confirm: "RESET" } });
    setMsg(r.message); window.dispatchEvent(new Event("cgos:data-changed"));
  }
  if (!meta) return null;
  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-semibold">Data & audit</h1><p className="text-sm text-ink-2">{meta.dictionary.event}</p></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Source import & de-duplication" subtitle="Exact repeated rows sharing a stable ID are import retries and are counted once" bodyClass="p-0">
          <table className="w-full text-xs">
            <thead className="bg-surface-0 text-left text-[11px] uppercase text-ink-3"><tr>{["Table", "Raw rows", "Unique", "Removed", "Duplicate IDs"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{meta.importAudit.map((a) => <tr key={a.table} className="border-t border-line"><td className="px-3 py-1.5 font-mono">{a.table}</td><td className="tabular px-3">{num(a.raw)}</td><td className="tabular px-3">{num(a.unique)}</td><td className="tabular px-3">{a.duplicates ? <Badge tone="warn">{a.duplicates}</Badge> : 0}</td><td className="max-w-[200px] truncate px-3 text-ink-3" title={a.duplicateIds}>{a.duplicateIds || "—"}</td></tr>)}</tbody>
          </table>
        </Card>
        <Card title="Data rules applied everywhere">
          <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">
            <li>Joins and unique counts use stable IDs; names are display labels only.</li>
            <li>Registration status = latest full-state history version at the end of the as-of day (IST).</li>
            <li>Verified attendance = admitted AND verified check-ins, distinct external person_id.</li>
            <li>Internal, staff and test people are excluded from external metrics.</li>
            <li>Anonymous impressions / clicks / sessions / starts are never treated as people.</li>
            <li>No record timestamped after the as-of day is visible in that snapshot.</li>
            <li>Historical, simulated and user-entered records are tagged and can be separated.</li>
            <li>{meta.dictionary.attribution}</li>
          </ul>
        </Card>
        <Card title="Metric definitions">
          <dl className="space-y-1.5 text-xs">{Object.entries(meta.dictionary.metricDefinitions).map(([k, v]) => <div key={k}><dt className="font-medium">{k}</dt><dd className="text-ink-2">{v}</dd></div>)}</dl>
        </Card>
        <Card title="What the data cannot answer" subtitle="The AI analyst uses this list to decline instead of guessing">
          <ul className="list-disc space-y-1 pl-4 text-xs text-ink-2">{meta.dictionary.notAvailable.map((x) => <li key={x}>{x}</li>)}</ul>
        </Card>
      </div>
      <Card title="Audit log" subtitle="Every change, by people or by approved AI proposals" action={<Button size="sm" variant="danger" onClick={reset}>Reset operational data</Button>} bodyClass="p-0">
        {msg && <div className="border-b border-line bg-emerald-50 px-4 py-2 text-xs text-emerald-800">{msg}</div>}
        <div className="max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-surface-0 text-left text-[11px] uppercase text-ink-3"><tr>{["When", "Actor", "Action", "Entity", "Details"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{(audit ?? []).map((a) => <tr key={a.id} className="border-t border-line align-top"><td className="whitespace-nowrap px-3 py-1.5 text-ink-3">{new Date(a.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td><td className="px-3">{a.actor.includes("AI") ? <Badge tone="blue">{a.actor}</Badge> : a.actor}</td><td className="px-3">{a.action}</td><td className="px-3 font-mono">{a.entity} {a.entity_id}</td><td className="max-w-[420px] truncate px-3 text-ink-3" title={JSON.stringify(a.after)}>{JSON.stringify(a.after)}</td></tr>)}
              {!audit?.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-ink-3">No changes yet.</td></tr>}</tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
