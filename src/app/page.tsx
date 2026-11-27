"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDownUp, Info, Sparkles } from "lucide-react";
import type { MetricsResult } from "@/lib/metrics/engine";
import { useApp, useFetch, viewQuery } from "@/components/AppState";
import { FilterBar } from "@/components/FilterBar";
import { Badge, Card, ErrorNote, inr, num, pct, SignalBadge, Stat } from "@/components/ui";
import { ArrivalsChart, CpaChart, CumulativeVsGoal, FunnelBars, ShareChart, SpendVsBudget, WeeklyRegistrations } from "@/components/charts/Charts";

type Row = MetricsResult["campaigns"][number];
const SORTS: { key: keyof Row; label: string; asc: boolean }[] = [
  { key: "costPerAttendee", label: "Cost / attendee", asc: true },
  { key: "verifiedAttendees", label: "Attendees", asc: false },
  { key: "spend", label: "Spend", asc: false },
  { key: "registrationToAttendance", label: "Reg → attended", asc: false },
];

export default function Dashboard() {
  const { view, meta, askAnalyst } = useApp();
  const { data: m, error, loading } = useFetch<MetricsResult>(view.asOf ? `/api/metrics?${viewQuery(view)}` : null);
  const [sort, setSort] = useState(0);
  const rows = useMemo(() => {
    if (!m) return [];
    const s = SORTS[sort];
    return [...m.campaigns].sort((a, b) => {
      const x = a[s.key] as number | null, y = b[s.key] as number | null;
      if (x === null) return 1; if (y === null) return -1;
      return s.asc ? x - y : y - x;
    });
  }, [m, sort]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Growth dashboard</h1>
          <p className="text-sm text-ink-2">
            {meta?.event.name} · snapshot as of <span className="font-medium text-ink">{view.asOf}</span>
            {m && <> · <Badge tone={m.context.eventPhase === "post-event" ? "good" : "blue"}>{m.context.eventPhase}</Badge>{m.context.eventPhase === "pre-event" && <span className="ml-1">{m.context.daysToEvent} days to festival</span>}</>}
            {loading && <span className="ml-2 text-ink-3">updating…</span>}
          </p>
        </div>
      </div>
      <Card bodyClass="p-3"><FilterBar /></Card>
      <ErrorNote error={error} />
      {m && <DashboardBody m={m} rows={rows} sort={sort} setSort={setSort} askAnalyst={askAnalyst} />}
    </div>
  );
}

function DashboardBody({ m, rows, sort, setSort, askAnalyst }: { m: MetricsResult; rows: Row[]; sort: number; setSort: (n: number) => void; askAnalyst: (q: string) => void }) {
  const k = m.kpis;
  const tp = m.targetPace;
  const pre = m.context.eventPhase === "pre-event";
  const aggStages = m.funnel.stages.filter((s) => s.kind === "aggregate");
  const personStages = m.funnel.stages.filter((s) => s.kind === "unique");
  const threshold = rows.find((r) => r.targetCpaInr)?.targetCpaInr ?? null;
  return (
    <>
      {m.dataNotes.nonHistorical.entries > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">
          <Info size={14} /> This view includes {m.dataNotes.nonHistorical.entries} non-historical performance entr{m.dataNotes.nonHistorical.entries === 1 ? "y" : "ies"} ({m.dataNotes.nonHistorical.origins.join(", ")}; net spend {inr(m.dataNotes.nonHistorical.spend)}). Untick “Include non-historical entries” to see source data only.
        </div>
      )}
      {m.context.filtered && <div className="text-xs text-ink-3">Filtered to {m.context.campaignsInScope.length} campaign(s); unattributed walk-ins are excluded from filtered views.</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Identified external people" value={num(k.identifiedPeople)} sub={`${num(k.campaignAttributedPeople)} via campaigns · ${num(k.walkInPeople)} walk-ins`} hint="Distinct external person_id first seen by the as-of day" />
        <Stat label="Registrations" value={num(k.registrations)} sub="distinct external people" hint="External people with a registration created in the window" />
        <Stat label="Confirmed" value={num(k.confirmed)} sub={`${pct(k.registrations ? k.confirmed / k.registrations : null)} of registrations`} hint="Latest status version = confirmed at end of as-of day" />
        <Stat label="Cancelled" value={num(k.cancelled)} sub={`${num(k.waitlisted)} waitlisted · ${num(k.interested)} interested`} />
        <Stat label="Verified unique attendees" value={num(k.verifiedAttendees)} sub={pre ? "festival not started" : `${num(k.registeredAttendees)} registered + ${num(k.walkInAttendees)} walk-ins`} hint="Distinct external people with an admitted + verified check-in" />
        <Stat label="Attendance conversion" value={pct(k.attendanceConversion)} sub={pre ? "available after the event" : `registered attendees ÷ registrations · show rate ${pct(k.showRate)}`} />
        <Stat label="Marketing spend" value={inr(k.cumulativeSpend)} sub={`net of vendor credits · window ${inr(k.spend)}`} />
        <Stat label="Remaining budget" value={inr(k.remainingBudget)} tone={k.remainingBudget !== null && k.remainingBudget < 0 ? "bad" : "default"} sub={`${pct(k.budgetUtilization)} of ${inr(k.budget)} used`} hint={k.budgetBasis} />
        <Stat label="Cost per registration" value={inr(k.costPerRegistration)} sub="spend ÷ registrations" />
        <Stat label="Cost per verified attendee" value={inr(k.costPerVerifiedAttendee)} sub={pre ? "available after the event" : `blended · ${inr(k.costPerAttributedAttendee)} per campaign-attributed`} />
      </div>

      {tp && (
        <Card title="Target vs actual" subtitle={`Active plan: ${tp.target.label} (effective ${tp.target.effectiveAt.replace("T", " ")} IST)${tp.note ? ` · ${tp.note}` : ""}`}>
          <div className="grid gap-4 md:grid-cols-4">
            {[["Identified external people", tp.identifiedPeople.actual, tp.identifiedPeople.goal, tp.identifiedPeople.pct], ["Registrations", tp.registrations.actual, tp.registrations.goal, tp.registrations.pct], ["Unique external visitors", tp.visitors.actual, tp.visitors.goal, tp.visitors.pct], ["Budget used", tp.budget.spent, tp.budget.approved, tp.budget.pct]].map(([label, a, g, p], i) => (
              <div key={String(label)}>
                <div className="flex justify-between text-xs"><span className="text-ink-2">{label}</span><span className="tabular font-medium">{pct(p as number)}</span></div>
                <div className="mt-1.5 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full" style={{ width: `${Math.min(100, ((p as number) ?? 0) * 100)}%`, background: i === 3 ? "#8a909b" : "#257de0" }} /></div>
                <div className="tabular mt-1 text-xs text-ink-3">{i === 3 ? `${inr(a as number)} of ${inr(g as number)}` : `${num(a as number)} of ${num(g as number)} · gap ${num((g as number) - (a as number))}`}</div>
              </div>
            ))}
          </div>
          {tp.pace && (
            <div className="mt-4 rounded-lg bg-surface-0 p-3 text-xs text-ink-2">
              <span className="font-medium text-ink">Pace: </span>{tp.pace.last14DayAvgRegistrationsPerDay.toFixed(1)} registrations/day over the last 14 days vs {tp.pace.requiredRegistrationsPerDay?.toFixed(1) ?? "—"} needed/day for {tp.pace.daysUntilRegistrationDeadline} days.
              Projection: <span className="font-medium text-ink">{num(tp.pace.projectedRegistrationsAtEvent)} registrations → ~{num(tp.pace.projectedVerifiedAttendees)} attendees</span>. <span className="text-ink-3">{tp.pace.projectionAssumptions}</span>
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Marketing funnel" subtitle={<><Badge tone="neutral">Aggregate platform events</Badge> not unique people — summing does not give unique reach</>}>
          <FunnelBars stages={aggStages} />
        </Card>
        <Card title="People funnel" subtitle={<><Badge tone="blue">Distinct identified people</Badge> person_id-based · {num(m.funnel.walkInAttendees)} walk-in attendees sit outside this funnel</>}
          action={<button onClick={() => askAnalyst("Where is the largest funnel drop-off and what should we do about it?")} className="flex items-center gap-1 text-xs text-accent hover:underline"><Sparkles size={12} />Ask why</button>}>
          <FunnelBars stages={personStages} />
          {m.funnel.weakestPersonLevelConversion && !pre && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Weakest step: <b>{m.funnel.weakestPersonLevelConversion.from} → {m.funnel.weakestPersonLevelConversion.to}</b> ({pct(m.funnel.weakestPersonLevelConversion.conversion)}, {num(m.funnel.weakestPersonLevelConversion.peopleLost)} people lost).
              Largest absolute loss: {m.funnel.largestPersonLevelDropOff?.from} → {m.funnel.largestPersonLevelDropOff?.to} ({num(m.funnel.largestPersonLevelDropOff?.peopleLost)}).
            </p>
          )}
        </Card>
      </div>

      <Card title="Campaign performance" subtitle="Ranked by the selected metric. Decision signal uses each campaign's thresholds (edit them in Campaigns)."
        action={<div className="flex items-center gap-1 text-xs"><ArrowDownUp size={12} className="text-ink-3" />{SORTS.map((s, i) => <button key={s.label} onClick={() => setSort(i)} className={`rounded px-2 py-1 ${sort === i ? "bg-blue-50 font-medium text-accent-strong" : "text-ink-2 hover:bg-slate-100"}`}>{s.label}</button>)}</div>} bodyClass="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-0 text-left text-[11px] uppercase tracking-wide text-ink-3">
              <tr>{["#", "Campaign", "Owner", "Spend", "Budget used", "Impr.", "CTR", "Sessions", "Starts", "People", "Regs", "Confirmed", "Attendees", "Reg→att.", "Show rate", "Cost/reg", "Cost/att.", "Signal", ""].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.campaignId} className="border-t border-line hover:bg-slate-50/60">
                  <td className="px-3 py-2 text-ink-3">{i + 1}</td>
                  <td className="whitespace-nowrap px-3 py-2"><Link href={`/campaigns/${r.campaignId}`} className="font-medium text-ink hover:text-accent">{r.name}</Link><div className="text-[10px] text-ink-3">{r.campaignId} · {r.channel}</div></td>
                  <td className="whitespace-nowrap px-3 py-2 text-ink-2">{r.ownerName}</td>
                  <td className="tabular px-3 py-2">{inr(r.spend)}</td>
                  <td className="tabular px-3 py-2">{pct(r.budgetUsed, 0)}</td>
                  <td className="tabular px-3 py-2">{num(r.impressions)}</td>
                  <td className="tabular px-3 py-2">{pct(r.ctr)}</td>
                  <td className="tabular px-3 py-2">{num(r.sessions)}</td>
                  <td className="tabular px-3 py-2">{num(r.registrationStarts)}</td>
                  <td className="tabular px-3 py-2">{num(r.identifiedPeople)}</td>
                  <td className="tabular px-3 py-2">{num(r.registrations)}</td>
                  <td className="tabular px-3 py-2">{num(r.confirmed)}</td>
                  <td className="tabular px-3 py-2 font-medium">{num(r.verifiedAttendees)}</td>
                  <td className="tabular px-3 py-2">{pct(r.registrationToAttendance)}</td>
                  <td className="tabular px-3 py-2">{pct(r.showRate)}</td>
                  <td className="tabular px-3 py-2">{inr(r.costPerRegistration)}</td>
                  <td className="tabular px-3 py-2 font-medium">{inr(r.costPerAttendee)}</td>
                  <td className="px-3 py-2"><SignalBadge signal={r.signal} reasons={r.signalReasons} /></td>
                  <td className="px-3 py-2"><button title="Ask the analyst" onClick={() => askAnalyst(`Diagnose ${r.name} (${r.campaignId}): how is it performing versus other campaigns, and what should we do?`)} className="text-accent hover:text-accent-strong"><Sparkles size={14} /></button></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={19} className="px-3 py-6 text-center text-ink-3">No campaigns match the filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line px-3 py-2 text-[11px] text-ink-3">CTR = clicks ÷ impressions · Reg→att. = verified attendees ÷ registrations · Show rate = verified attendees ÷ confirmed · Cost/x = campaign net spend ÷ x. Hover a signal for its reasons.</div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Campaign efficiency: cost per verified attendee" subtitle="Lower is better · dashed line = decision threshold">
          <CpaChart rows={rows.map((r) => ({ name: r.name, costPerAttendee: r.costPerAttendee }))} threshold={threshold} />
        </Card>
        <Card title="Channel contribution: spend share vs attendee share" subtitle="Where the money went vs where attendees came from (campaign-attributed)">
          <ShareChart rows={m.campaigns.map((r) => ({ name: r.name, spendShare: r.spendShare, attendeeShare: r.attendeeShare }))} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Registrations vs goal" subtitle="Cumulative, daily · goal follows the target version in force each day">
          <CumulativeVsGoal days={m.trend.daily as never} />
        </Card>
        <Card title="Weekly registrations and cancellations" subtitle="Weeks start Monday (IST)">
          <WeeklyRegistrations weeks={m.trend.weekly as never} />
        </Card>
        <Card title="Budget utilisation" subtitle="Cumulative net spend vs approved budget (spend posts in lumps on ledger dates)">
          <SpendVsBudget days={m.trend.daily as never} />
        </Card>
        <Card title="Registration status distribution" subtitle="Latest status version per registration at the snapshot">
          <div className="space-y-3">
            {(["confirmed", "cancelled", "waitlisted", "interested"] as const).map((s) => {
              const v = m.statusDistribution[s]; const t = k.registrations || 1;
              return (
                <div key={s}>
                  <div className="flex justify-between text-xs"><span className="capitalize text-ink-2">{s}</span><span className="tabular font-medium">{num(v)} · {pct(v / t)}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-[#257de0]" style={{ width: `${(v / t) * 100}%` }} /></div>
                </div>
              );
            })}
            <p className="pt-1 text-[11px] text-ink-3">Waitlisted registrations were almost never released to confirmed — likely lost demand worth investigating with capacity data (not in the dataset).</p>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Attendance" subtitle="Verified, external, distinct people">
          <dl className="grid grid-cols-2 gap-3 text-xs">
            {m.attendance.uniqueByDay.map((d) => <div key={d.date}><dt className="text-ink-3">Unique on {d.date}</dt><dd className="tabular text-lg font-semibold">{num(d.uniqueAttendees)}</dd></div>)}
            <div><dt className="text-ink-3">Attended both days</dt><dd className="tabular text-lg font-semibold">{num(m.attendance.attendedBothDays)}</dd></div>
            <div><dt className="text-ink-3">Confirmed no-shows</dt><dd className="tabular text-lg font-semibold">{num(k.confirmedNoShows)}</dd></div>
            <div><dt className="text-ink-3">Repeat admission events</dt><dd className="tabular font-medium">{num(m.attendance.exclusions.repeatAdmissionEvents)}</dd></div>
            <div><dt className="text-ink-3">Excluded internal/staff/test</dt><dd className="tabular font-medium">{num(m.attendance.exclusions.nonExternalVerifiedAdmissions)}</dd></div>
            <div><dt className="text-ink-3">Denied / pending events</dt><dd className="tabular font-medium">{num(m.attendance.exclusions.deniedEvents)} / {num(m.attendance.exclusions.pendingOrUnverifiedEvents)}</dd></div>
            <div><dt className="text-ink-3">Manual-only admissions</dt><dd className="tabular font-medium">{num(m.attendance.manualOnlyAttendees)}</dd></div>
          </dl>
        </Card>
        <Card title="First arrivals by hour" subtitle="Unique people's first verified admission (gate-capacity signal)" className="lg:col-span-2">
          <ArrivalsChart data={m.attendance.firstArrivalsByHour} />
        </Card>
      </div>

      {m.engagement.vsAttendance.length > 0 && (
        <Card title="Engagement vs attendance (correlational)" subtitle={m.engagement.caveat} bodyClass="p-0">
          <table className="w-full text-xs">
            <thead className="bg-surface-0 text-left text-[11px] uppercase tracking-wide text-ink-3"><tr>{["Action among registrants", "Registrants with", "Attended (with)", "Registrants without", "Attended (without)", "Difference"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {m.engagement.vsAttendance.map((e) => (
                <tr key={e.interaction} className="border-t border-line">
                  <td className="px-3 py-2">{e.interaction.replaceAll("_", " ")}</td>
                  <td className="tabular px-3 py-2">{num(e.registrantsWith)}</td><td className="tabular px-3 py-2">{pct(e.attendanceRateWith)}</td>
                  <td className="tabular px-3 py-2">{num(e.registrantsWithout)}</td><td className="tabular px-3 py-2">{pct(e.attendanceRateWithout)}</td>
                  <td className="tabular px-3 py-2 font-medium">{e.differencePts === null ? "—" : `${e.differencePts > 0 ? "+" : ""}${e.differencePts.toFixed(1)} pts`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
