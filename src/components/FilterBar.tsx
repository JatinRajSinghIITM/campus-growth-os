"use client";
import { RotateCcw } from "lucide-react";
import { useApp } from "./AppState";
import { Button, inputCls } from "./ui";

export function FilterBar({ compact }: { compact?: boolean }) {
  const { meta, view, setView, resetView } = useApp();
  if (!meta) return null;
  const sel = `${inputCls} !w-auto !py-1 text-xs`;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-[11px] text-ink-3">As of (end of day IST)
        <input type="date" className={`${sel} block`} value={view.asOf} min={meta.event.historyStart} max={meta.event.historyEnd} onChange={(e) => e.target.value && setView({ asOf: e.target.value })} />
      </label>
      {!compact && (
        <>
          <label className="text-[11px] text-ink-3">From
            <input type="date" className={`${sel} block`} value={view.from} min={meta.event.historyStart} max={view.asOf} onChange={(e) => setView({ from: e.target.value })} />
          </label>
          <label className="text-[11px] text-ink-3">Campaign
            <select className={`${sel} block`} value={view.campaignId} onChange={(e) => setView({ campaignId: e.target.value })}>
              <option value="">All campaigns</option>
              {meta.options.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-ink-3">Channel
            <select className={`${sel} block`} value={view.channel} onChange={(e) => setView({ channel: e.target.value })}>
              <option value="">All channels</option>
              {meta.options.channels.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-ink-3">Owner
            <select className={`${sel} block`} value={view.ownerId} onChange={(e) => setView({ ownerId: e.target.value })}>
              <option value="">All owners</option>
              {meta.options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-ink-3">Audience
            <select className={`${sel} block max-w-[180px]`} value={view.audience} onChange={(e) => setView({ audience: e.target.value })}>
              <option value="">All audiences</option>
              {meta.options.audiences.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 pb-1.5 text-xs text-ink-2" title="Include user-entered and simulated performance entries">
            <input type="checkbox" checked={view.includeSimulated} onChange={(e) => setView({ includeSimulated: e.target.checked })} />
            Include non-historical entries
          </label>
        </>
      )}
      <div className="flex gap-1 pb-0.5">
        {[["15 Feb", "2025-02-15"], ["20 Mar", "2025-03-20"], ["Eve of event", "2025-04-11"], ["Final", meta.event.historyEnd]].map(([l, d]) => (
          <button key={d} onClick={() => setView({ asOf: d })} className={`rounded-md px-2 py-1 text-[11px] ${view.asOf === d ? "bg-blue-50 font-medium text-accent-strong" : "text-ink-3 hover:bg-slate-100"}`}>{l}</button>
        ))}
      </div>
      <Button size="sm" variant="ghost" onClick={resetView}><RotateCcw size={12} />Reset</Button>
    </div>
  );
}
