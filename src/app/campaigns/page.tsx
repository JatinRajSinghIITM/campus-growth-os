"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { MetricsResult } from "@/lib/metrics/engine";
import { useApp, useFetch, viewQuery } from "@/components/AppState";
import { CampaignForm } from "@/components/CampaignForm";
import { Button, Card, ErrorNote, inr, Modal, num, OriginBadge, pct, SignalBadge, StatusPill } from "@/components/ui";

export default function CampaignsPage() {
  const { view } = useApp();
  const router = useRouter();
  const { data: m, error } = useFetch<MetricsResult>(view.asOf ? `/api/metrics?${viewQuery(view, { campaignId: "", channel: "", ownerId: "", audience: "", from: "" })}` : null);
  const [creating, setCreating] = useState(false);
  const totalBudget = m?.campaigns.reduce((s, c) => s + (c.budget ?? 0), 0) ?? 0;
  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div><h1 className="text-xl font-semibold">Campaigns</h1><p className="text-sm text-ink-2">Plans, owners, budgets and thresholds. Performance columns are calculated live as of {view.asOf}.</p></div>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus size={14} />New campaign</Button>
      </div>
      <ErrorNote error={error} />
      {m && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card><div className="text-[11px] uppercase tracking-wide text-ink-3">Allocated to campaigns</div><div className="tabular mt-1 text-xl font-semibold">{inr(totalBudget)}</div><div className="text-xs text-ink-2">vs approved {inr(m.kpis.approvedBudget)} · {totalBudget > (m.kpis.approvedBudget ?? 0) ? <span className="text-red-600">over-allocated by {inr(totalBudget - (m.kpis.approvedBudget ?? 0))}</span> : `${inr((m.kpis.approvedBudget ?? 0) - totalBudget)} unallocated`}</div></Card>
            <Card><div className="text-[11px] uppercase tracking-wide text-ink-3">Net spend to date</div><div className="tabular mt-1 text-xl font-semibold">{inr(m.kpis.cumulativeSpend)}</div><div className="text-xs text-ink-2">{pct(m.kpis.budgetUtilization)} of approved budget</div></Card>
            <Card><div className="text-[11px] uppercase tracking-wide text-ink-3">Campaigns to scale</div><div className="tabular mt-1 text-xl font-semibold">{m.campaigns.filter((c) => c.signal === "scale").length}</div><div className="text-xs text-ink-2">by decision thresholds</div></Card>
            <Card><div className="text-[11px] uppercase tracking-wide text-ink-3">Campaigns to change / stop</div><div className="tabular mt-1 text-xl font-semibold">{m.campaigns.filter((c) => c.signal === "change" || c.signal === "stop").length}</div><div className="text-xs text-ink-2">review recommended</div></Card>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {m.campaigns.map((c) => (
              <Link key={c.campaignId} href={`/campaigns/${c.campaignId}`} className="block rounded-xl border border-line bg-surface-1 p-4 transition hover:border-accent hover:shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div><div className="font-semibold">{c.name}</div><div className="text-xs text-ink-3">{c.campaignId} · {c.channel} · {c.ownerName ?? "Unassigned"}</div></div>
                  <div className="flex flex-col items-end gap-1"><StatusPill status={c.status} /><OriginBadge origin={c.origin} /></div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><div className="text-ink-3">Spend</div><div className="tabular font-medium">{inr(c.cumulativeSpend)}</div></div>
                  <div><div className="text-ink-3">Budget</div><div className="tabular font-medium">{inr(c.budget)}</div></div>
                  <div><div className="text-ink-3">Attendees</div><div className="tabular font-medium">{num(c.verifiedAttendees)}</div></div>
                  <div><div className="text-ink-3">Registrations</div><div className="tabular font-medium">{num(c.registrations)}</div></div>
                  <div><div className="text-ink-3">Cost / attendee</div><div className="tabular font-medium">{inr(c.costPerAttendee)}</div></div>
                  <div><div className="text-ink-3">Reg → attended</div><div className="tabular font-medium">{pct(c.registrationToAttendance)}</div></div>
                </div>
                <div className="mt-3 h-1.5 rounded-full bg-slate-100"><div className={`h-1.5 rounded-full ${c.budgetUsed !== null && c.budgetUsed > 1 ? "bg-[var(--critical)]" : "bg-[#257de0]"}`} style={{ width: `${Math.min(100, (c.budgetUsed ?? 0) * 100)}%` }} /></div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-ink-3"><span>{pct(c.budgetUsed, 0)} of budget used</span><SignalBadge signal={c.signal} reasons={c.signalReasons} /></div>
              </Link>
            ))}
          </div>
          <p className="text-[11px] text-ink-3">Per-campaign budgets for historical campaigns are a simulated allocation of the sourced ₹3,00,000 approved budget (proportional to actual spend) until edited. Spend is sourced from the marketing ledger.</p>
        </>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title="New campaign (simulated / planned)" wide>
        <CampaignForm onDone={(id) => { setCreating(false); if (id) router.push(`/campaigns/${id}`); }} />
      </Modal>
    </div>
  );
}
