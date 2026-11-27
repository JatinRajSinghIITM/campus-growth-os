/**
 * Campus Growth OS metrics engine.
 *
 * Pure function: (historical source, current operational records, parameters) -> metrics.
 * The dashboard API and every AI tool call go through this one function, so the two can
 * never disagree.
 *
 * Rules enforced here (see README "Metric definitions"):
 *  1. Joins/unique counts use stable IDs only (person_id, registration_id, campaign_id, event_id).
 *  2. Source duplicates were removed at import by stable ID (see src_import_audit).
 *  3. Registration status = latest history version effective at or before the snapshot end.
 *  4. Verified attendance = check-in with result=admitted AND verification=verified.
 *  5. Attendees are counted as DISTINCT person_id, external people only.
 *  6. Internal / staff / test people are excluded from all external metrics.
 *  7. Anonymous platform counts (impressions, clicks, sessions, starts) are never treated as people.
 *  8. Nothing timestamped after the end of the as-of day (Asia/Kolkata) is visible.
 *  9. Non-historical (user/simulated) performance entries are included only when requested and
 *     are always reported separately so they can be told apart from source data.
 */
import type { MetricsParams, OpsCampaign, OpsData, OpsEntry, SourceData, Filters } from "@/lib/data/types";
import { addDays, endOfDayExclusive, istDate, istHour, startOfDay, weekStart, daysBetween } from "./time";

export const DEFAULT_SHOW_RATE_ASSUMPTION = 0.7;
const MIN_REGS_FOR_SIGNAL = 30;

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export type Signal = "scale" | "hold" | "change" | "stop" | "insufficient_data";

export interface CampaignMetrics {
  campaignId: string; name: string; channel: string; ownerId: string | null; ownerName: string | null; status: string;
  audience: string | null; origin: string;
  spend: number; impressions: number; clicks: number; reportedReach: number; sessions: number; registrationStarts: number;
  identifiedPeople: number; registrations: number; confirmed: number; cancelled: number; waitlisted: number; interested: number;
  verifiedAttendees: number;
  ctr: number | null; clickToSession: number | null; sessionToStart: number | null;
  peopleToRegistration: number | null; registrationToConfirmed: number | null; showRate: number | null;
  registrationToAttendance: number | null; peopleToAttendance: number | null; cancellationRate: number | null;
  costPerPerson: number | null; costPerRegistration: number | null; costPerAttendee: number | null;
  spendShare: number | null; attendeeShare: number | null;
  budget: number | null; budgetOrigin: string | null; cumulativeSpend: number; budgetUsed: number | null; budgetRemaining: number | null;
  targetCpaInr: number | null; minShowRate: number | null;
  signal: Signal; signalReasons: string[];
  rankByCostPerAttendee: number | null; rankByAttendees: number | null;
  nonHistorical: { entries: number; spend: number; registrations: number; attendees: number };
}

function resolveScope(campaigns: OpsCampaign[], f: Filters = {}) {
  const filtered = Boolean(f.campaignId || f.channel || f.ownerId || f.audience);
  const list = campaigns.filter((c) =>
    (!f.campaignId || c.id === f.campaignId) &&
    (!f.channel || c.channel === f.channel) &&
    (!f.ownerId || c.ownerId === f.ownerId) &&
    (!f.audience || c.targetAudience === f.audience));
  return { filtered, ids: new Set(list.map((c) => c.id)), list };
}

interface Acc {
  spend: number; impressions: number; clicks: number; reach: number; sessions: number; starts: number;
  people: Set<string>; regs: Set<string>; confirmed: number; cancelled: number; waitlisted: number; interested: number;
  attendees: Set<string>; extra: { people: number; regs: number; confirmed: number; attendees: number; entries: number; spend: number };
  cumSpend: number;
}
const newAcc = (): Acc => ({ spend: 0, impressions: 0, clicks: 0, reach: 0, sessions: 0, starts: 0, people: new Set(), regs: new Set(), confirmed: 0, cancelled: 0, waitlisted: 0, interested: 0, attendees: new Set(), extra: { people: 0, regs: 0, confirmed: 0, attendees: 0, entries: 0, spend: 0 }, cumSpend: 0 });

export function computeMetrics(src: SourceData, ops: OpsData, params: MetricsParams) {
  const asOf = params.asOf;
  const from = params.from && params.from > src.event.historyStart ? params.from : src.event.historyStart;
  const includeExtra = params.includeNonHistorical !== false;
  const showRateAssumption = params.showRateAssumption ?? DEFAULT_SHOW_RATE_ASSUMPTION;
  const lo = startOfDay(from);
  const hi = endOfDayExclusive(asOf);
  const inWin = (ts: number) => ts >= lo && ts < hi;
  const dateInWin = (d: string) => d >= from && d <= asOf;

  const scope = resolveScope(ops.campaigns, params.filters);
  const inScope = (cid: string | null) => (cid ? scope.ids.has(cid) : !scope.filtered);
  const typeOf = new Map(src.people.map((p) => [p.id, p.type]));
  const isExt = (pid: string) => typeOf.get(pid) === "external";

  const acc = new Map<string, Acc>(scope.list.map((c) => [c.id, newAcc()]));
  const get = (cid: string | null) => (cid ? acc.get(cid) : undefined);

  // ---- anonymous marketing aggregates (platform events, NOT people)
  for (const r of src.daily) {
    if (!scope.ids.has(r.campaignId)) continue;
    const a = acc.get(r.campaignId)!;
    if (r.date <= asOf) a.cumSpend += r.spend;
    if (!dateInWin(r.date)) continue;
    a.spend += r.spend; a.impressions += r.impressions; a.clicks += r.clicks; a.reach += r.reach; a.sessions += r.sessions; a.starts += r.starts;
  }

  // ---- identified external people
  let walkInPeople = 0;
  for (const p of src.people) {
    if (p.type !== "external" || !inWin(p.ts) || !inScope(p.campaignId)) continue;
    const a = get(p.campaignId);
    if (a) a.people.add(p.id); else walkInPeople++;
  }

  // ---- registrations + latest status as of snapshot end
  const latest = new Map<string, string>();
  for (const h of src.history) { if (h.ts < hi) latest.set(h.regId, h.status); else break; }
  const regIdsInScope = new Set<string>();
  const regCampaign = new Map<string, string | null>();
  for (const r of src.registrations) {
    if (!isExt(r.personId) || !inWin(r.ts) || !inScope(r.campaignId)) continue;
    regIdsInScope.add(r.id); regCampaign.set(r.id, r.campaignId);
    const a = get(r.campaignId); if (!a) continue;
    a.regs.add(r.personId);
    const st = latest.get(r.id) ?? "interested";
    if (st === "confirmed") a.confirmed++; else if (st === "cancelled") a.cancelled++; else if (st === "waitlisted") a.waitlisted++; else a.interested++;
  }

  // ---- verified attendance (distinct external person_id)
  const verified = src.checkins.filter((c) => c.result === "admitted" && c.verification === "verified" && inWin(c.ts));
  const extVerified = verified.filter((c) => isExt(c.personId) && inScope(c.campaignId));
  const attendeesAll = new Set<string>();
  const registeredAttendees = new Set<string>();
  const walkInAttendees = new Set<string>();
  for (const c of extVerified) {
    attendeesAll.add(c.personId);
    const a = get(c.campaignId);
    if (a) a.attendees.add(c.personId);
    if (c.regId) registeredAttendees.add(c.personId); else walkInAttendees.add(c.personId);
  }

  // ---- non-historical performance entries
  const entriesUsed: OpsEntry[] = includeExtra ? ops.entries.filter((e) => scope.ids.has(e.campaignId) && e.date <= asOf) : [];
  for (const e of entriesUsed) {
    const a = acc.get(e.campaignId)!;
    a.cumSpend += e.spend;
    if (!dateInWin(e.date)) continue;
    a.spend += e.spend; a.impressions += e.impressions; a.clicks += e.clicks; a.sessions += e.sessions; a.starts += e.starts;
    a.extra.people += e.people; a.extra.regs += e.registrations; a.extra.confirmed += e.confirmed; a.extra.attendees += e.attendees;
    a.extra.entries++; a.extra.spend += e.spend;
  }

  // ---- per-campaign rows
  const eventStarted = hi > src.event.startsAt;
  const rows: CampaignMetrics[] = scope.list.map((c) => {
    const a = acc.get(c.id)!;
    const people = a.people.size + a.extra.people;
    const regs = a.regs.size + a.extra.regs;
    const confirmed = a.confirmed + a.extra.confirmed;
    const att = a.attendees.size + a.extra.attendees;
    const showRate = div(att, confirmed);
    const cpa = att > 0 ? a.spend / att : null;
    const budget = c.budgetInr;
    return {
      campaignId: c.id, name: c.name, channel: c.channel, ownerId: c.ownerId, ownerName: c.ownerName, status: c.status, audience: c.targetAudience, origin: c.origin,
      spend: a.spend, impressions: a.impressions, clicks: a.clicks, reportedReach: a.reach, sessions: a.sessions, registrationStarts: a.starts,
      identifiedPeople: people, registrations: regs, confirmed, cancelled: a.cancelled, waitlisted: a.waitlisted, interested: a.interested, verifiedAttendees: att,
      ctr: div(a.clicks, a.impressions), clickToSession: div(a.sessions, a.clicks), sessionToStart: div(a.starts, a.sessions),
      peopleToRegistration: div(regs, people), registrationToConfirmed: div(confirmed, regs), showRate: eventStarted ? showRate : null,
      registrationToAttendance: eventStarted ? div(att, regs) : null, peopleToAttendance: eventStarted ? div(att, people) : null,
      cancellationRate: div(a.cancelled, regs),
      costPerPerson: div(a.spend, people), costPerRegistration: div(a.spend, regs), costPerAttendee: cpa,
      spendShare: null, attendeeShare: null,
      budget, budgetOrigin: c.budgetOrigin, cumulativeSpend: a.cumSpend,
      budgetUsed: budget ? a.cumSpend / budget : null, budgetRemaining: budget !== null ? budget - a.cumSpend : null,
      targetCpaInr: c.targetCpaInr, minShowRate: c.minShowRate,
      signal: "insufficient_data", signalReasons: [], rankByCostPerAttendee: null, rankByAttendees: null,
      nonHistorical: { entries: a.extra.entries, spend: a.extra.spend, registrations: a.extra.regs, attendees: a.extra.attendees },
    };
  });
  const totSpend = rows.reduce((s, r) => s + r.spend, 0);
  const totAttCampaign = rows.reduce((s, r) => s + r.verifiedAttendees, 0);
  for (const r of rows) {
    r.spendShare = div(r.spend, totSpend);
    r.attendeeShare = div(r.verifiedAttendees, totAttCampaign);
    Object.assign(r, evaluateSignal(r, eventStarted, showRateAssumption));
  }
  const byCpa = rows.filter((r) => r.costPerAttendee !== null).sort((x, y) => x.costPerAttendee! - y.costPerAttendee!);
  byCpa.forEach((r, i) => (r.rankByCostPerAttendee = i + 1));
  [...rows].sort((x, y) => y.verifiedAttendees - x.verifiedAttendees).forEach((r, i) => (r.rankByAttendees = r.verifiedAttendees > 0 ? i + 1 : null));

  // ---- totals / KPIs
  const sum = (k: keyof CampaignMetrics) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const campaignPeople = sum("identifiedPeople");
  const registrations = sum("registrations");
  const confirmed = sum("confirmed");
  const cancelled = sum("cancelled"), waitlisted = sum("waitlisted"), interested = sum("interested");
  const extraAtt = rows.reduce((s, r) => s + r.nonHistorical.attendees, 0);
  const extraRegs = rows.reduce((s, r) => s + r.nonHistorical.registrations, 0);
  const verifiedAttendees = attendeesAll.size + extraAtt;
  const registeredAttendeeCount = registeredAttendees.size + extraAtt;
  const identifiedPeople = campaignPeople + walkInPeople;
  const cumulativeSpend = rows.reduce((s, r) => s + r.cumulativeSpend, 0);

  const target = activeTarget(ops, hi);
  const allocated = ops.campaigns.reduce((s, c) => s + (c.budgetInr ?? 0), 0);
  const budget = scope.filtered ? rows.reduce((s, r) => s + (r.budget ?? 0), 0) : target?.budgetInr ?? null;

  const kpis = {
    identifiedPeople, campaignAttributedPeople: campaignPeople, walkInPeople,
    registrations, confirmed, cancelled, waitlisted, interested,
    verifiedAttendees, registeredAttendees: registeredAttendeeCount, walkInAttendees: walkInAttendees.size,
    attendanceConversion: eventStarted ? div(registeredAttendeeCount, registrations) : null,
    showRate: eventStarted ? div(registeredAttendeeCount, confirmed) : null,
    confirmedNoShows: eventStarted ? Math.max(0, confirmed - registeredAttendeeCount) : null,
    spend: totSpend, cumulativeSpend, budget, budgetBasis: scope.filtered ? "sum of campaign budgets in filter" : "approved marketing budget (active target version)",
    remainingBudget: budget !== null ? budget - cumulativeSpend : null, budgetUtilization: budget ? cumulativeSpend / budget : null,
    allocatedAcrossCampaigns: allocated, approvedBudget: target?.budgetInr ?? null,
    costPerRegistration: div(totSpend, registrations),
    costPerVerifiedAttendee: eventStarted ? div(totSpend, verifiedAttendees) : null,
    costPerAttributedAttendee: eventStarted ? div(totSpend, totAttCampaign) : null,
  };

  // ---- funnel
  const agg = { impressions: sum("impressions"), clicks: sum("clicks"), sessions: sum("sessions"), starts: sum("registrationStarts") };
  const stages = [
    { key: "impressions", label: "Impressions", value: agg.impressions, kind: "aggregate" },
    { key: "clicks", label: "Clicks", value: agg.clicks, kind: "aggregate" },
    { key: "sessions", label: "Landing-page sessions", value: agg.sessions, kind: "aggregate" },
    { key: "registrationStarts", label: "Registration starts", value: agg.starts, kind: "aggregate" },
    { key: "identifiedPeople", label: "Identified people (campaign-sourced)", value: campaignPeople, kind: "unique" },
    { key: "registrations", label: "Registrations", value: registrations, kind: "unique" },
    { key: "confirmed", label: "Confirmed registrations", value: confirmed, kind: "unique" },
    { key: "attendees", label: "Verified attendees (registered)", value: eventStarted ? registeredAttendeeCount : 0, kind: "unique" },
  ].map((s, i, arr) => ({
    ...s,
    conversionFromPrevious: i === 0 ? null : div(s.value, arr[i - 1].value),
    dropOffFromPrevious: i === 0 ? null : arr[i - 1].value - s.value,
    note: i === 4 ? "Boundary: stages above are anonymous platform events; stages from here are distinct identified people. The ratio across this boundary is NOT a person-level conversion rate." : undefined,
  }));
  const uniqueStages = stages.filter((s) => s.kind === "unique");
  const personSteps = uniqueStages.slice(1).filter((s) => s.conversionFromPrevious !== null && (s.key !== "attendees" || eventStarted));
  const largestDrop = personSteps.reduce((best, s) => (s.dropOffFromPrevious! > (best?.dropOffFromPrevious ?? -1) ? s : best), null as (typeof stages)[number] | null);
  const weakest = personSteps.reduce((best, s) => (s.conversionFromPrevious! < (best?.conversionFromPrevious ?? 2) ? s : best), null as (typeof stages)[number] | null);
  const prevLabel = (s: (typeof stages)[number] | null) => (s ? stages[stages.indexOf(s) - 1].label : null);

  // ---- statuses
  const statusDistribution = { confirmed, cancelled, waitlisted, interested };

  // ---- trends
  const trend = buildTrends(src, ops, { from, asOf, lo, hi, inScope, isExt, scopeIds: scope.ids, entries: entriesUsed, regIdsInScope });

  // ---- attendance detail
  const attendance = attendanceDetail(src, verified, extVerified, isExt, inScope, inWin, typeOf, hi);

  // ---- engagement vs attendance (correlational)
  const engagement = engagementAnalysis(src, scope.ids, inWin, inScope, isExt, regIdsInScope, attendeesAll, eventStarted);

  // ---- target pace & projection
  const targetPace = buildTargetPace(src, target, { identifiedPeople, registrations: registrations, verifiedAttendees, cumulativeSpend, confirmed }, asOf, hi, trend.daily, showRateAssumption, scope.filtered, extraRegs);

  const extraEntries = entriesUsed.length;
  return {
    context: {
      event: src.event.name, asOf, from, timezone: "Asia/Kolkata", currency: "INR",
      historyStart: src.event.historyStart, historyEnd: src.event.historyEnd,
      eventStart: istDate(src.event.startsAt), eventEnd: istDate(src.event.endsAt),
      eventPhase: hi <= src.event.startsAt ? "pre-event" : hi <= src.event.endsAt + 86400000 ? "event" : "post-event",
      daysToEvent: Math.max(0, daysBetween(asOf, istDate(src.event.startsAt))),
      filters: params.filters ?? {}, filtered: scope.filtered, campaignsInScope: scope.list.map((c) => c.id),
      includesUnattributed: !scope.filtered, includeNonHistorical: includeExtra,
      activeTarget: target ? { label: target.label, effectiveAt: target.effectiveAtIso, origin: target.origin } : null,
    },
    kpis, funnel: { stages, largestPersonLevelDropOff: largestDrop ? { from: prevLabel(largestDrop), to: largestDrop.label, peopleLost: largestDrop.dropOffFromPrevious, conversion: largestDrop.conversionFromPrevious } : null,
      weakestPersonLevelConversion: weakest ? { from: prevLabel(weakest), to: weakest.label, peopleLost: weakest.dropOffFromPrevious, conversion: weakest.conversionFromPrevious } : null, walkInAttendees: walkInAttendees.size },
    campaigns: rows, statusDistribution, trend, attendance, engagement, targetPace,
    dataNotes: {
      nonHistorical: { entries: extraEntries, spend: entriesUsed.reduce((s, e) => s + e.spend, 0), origins: [...new Set(entriesUsed.map((e) => e.origin))] },
      importAudit: src.audit,
      exclusions: attendance.exclusions,
      caveats: [
        "Impressions, clicks, reach, sessions and registration starts are anonymous platform events and are not unique people.",
        "Attribution is single-touch: each person's recorded acquisition campaign. No multi-touch path data exists.",
        "Per-campaign budgets are a simulated allocation unless edited by a user; the approved total budget is sourced.",
        "Spend is net posted ledger amount (debits minus vendor credits) on posting date; it is posted in lumps, so daily cost ratios are not meaningful.",
      ],
    },
  };
}

function activeTarget(ops: OpsData, hi: number) {
  let t = null as OpsData["targets"][number] | null;
  for (const v of ops.targets) if (v.effectiveAt < hi && (!t || v.effectiveAt >= t.effectiveAt)) t = v;
  return t;
}

function evaluateSignal(r: CampaignMetrics, eventStarted: boolean, showRateAssumption: number): { signal: Signal; signalReasons: string[] } {
  const target = r.targetCpaInr, minShow = r.minShowRate;
  if (r.registrations < MIN_REGS_FOR_SIGNAL) return { signal: "insufficient_data", signalReasons: [`Fewer than ${MIN_REGS_FOR_SIGNAL} registrations; not enough evidence to decide.`] };
  if (!target || !minShow) return { signal: "insufficient_data", signalReasons: ["No decision thresholds set for this campaign."] };
  const reasons: string[] = [];
  let cost: number | null; let show: number | null; let costLabel: string; let effTarget: number;
  if (eventStarted && r.verifiedAttendees > 0) {
    cost = r.costPerAttendee; show = r.showRate; costLabel = "cost per verified attendee"; effTarget = target;
  } else {
    // pre-event proxy: cost per registration vs target CPA scaled by assumed show-through
    cost = r.costPerRegistration; show = r.registrationToConfirmed;
    costLabel = "cost per registration (pre-event proxy)"; effTarget = target * showRateAssumption;
  }
  if (cost === null) return { signal: "insufficient_data", signalReasons: ["No cost data yet."] };
  const c = Math.round(cost);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const showLabel = eventStarted ? "show rate (attended ÷ confirmed)" : "confirmation rate (pre-event proxy)";
  const showMin = eventStarted ? minShow : Math.min(0.95, minShow + 0.15);
  if (cost > 1.5 * effTarget) reasons.push(`${costLabel} ₹${c} is above 1.5× the ₹${Math.round(effTarget)} threshold`);
  if (show !== null && show < showMin - 0.1) reasons.push(`${showLabel} ${pct(show)} is more than 10 pts below the ${pct(showMin)} minimum`);
  if (reasons.length) return { signal: "stop", signalReasons: reasons };
  if (cost > effTarget) reasons.push(`${costLabel} ₹${c} is above the ₹${Math.round(effTarget)} threshold`);
  if (show !== null && show < showMin) reasons.push(`${showLabel} ${pct(show)} is below the ${pct(showMin)} minimum`);
  if (reasons.length) return { signal: "change", signalReasons: reasons };
  if (cost <= 0.8 * effTarget && show !== null && show >= showMin + 0.05)
    return { signal: "scale", signalReasons: [`${costLabel} ₹${c} is at or below 80% of the ₹${Math.round(effTarget)} threshold`, `${showLabel} ${pct(show)} is at least 5 pts above the ${pct(showMin)} minimum`] };
  return { signal: "hold", signalReasons: [`${costLabel} ₹${c} and ${showLabel} ${show !== null ? pct(show) : "n/a"} are within thresholds but not strong enough to scale`] };
}

interface TrendCtx { from: string; asOf: string; lo: number; hi: number; inScope: (c: string | null) => boolean; isExt: (p: string) => boolean; scopeIds: Set<string>; entries: OpsEntry[]; regIdsInScope: Set<string> }

function buildTrends(src: SourceData, ops: OpsData, t: TrendCtx) {
  const dates: string[] = [];
  const last = t.asOf < src.event.historyEnd ? t.asOf : src.event.historyEnd;
  for (let d = t.from; d <= last; d = addDays(d, 1)) dates.push(d);
  const idx = new Map(dates.map((d, i) => [d, i]));
  const mk = () => dates.map(() => 0);
  const s = { spend: mk(), impressions: mk(), clicks: mk(), sessions: mk(), registrationStarts: mk(), newPeople: mk(), newRegistrations: mk(), confirmations: mk(), cancellations: mk(), attendees: mk(), nonHistoricalSpend: mk() };
  for (const r of src.daily) { if (!t.scopeIds.has(r.campaignId)) continue; const i = idx.get(r.date); if (i === undefined) continue; s.spend[i] += r.spend; s.impressions[i] += r.impressions; s.clicks[i] += r.clicks; s.sessions[i] += r.sessions; s.registrationStarts[i] += r.starts; }
  for (const e of t.entries) { const i = idx.get(e.date); if (i === undefined) continue; s.spend[i] += e.spend; s.nonHistoricalSpend[i] += e.spend; s.impressions[i] += e.impressions; s.clicks[i] += e.clicks; s.sessions[i] += e.sessions; s.registrationStarts[i] += e.starts; s.newPeople[i] += e.people; s.newRegistrations[i] += e.registrations; s.attendees[i] += e.attendees; }
  for (const p of src.people) { if (p.type !== "external" || p.ts < t.lo || p.ts >= t.hi || !t.inScope(p.campaignId)) continue; const i = idx.get(istDate(p.ts)); if (i !== undefined) s.newPeople[i]++; }
  for (const r of src.registrations) { if (!t.regIdsInScope.has(r.id)) continue; const i = idx.get(istDate(r.ts)); if (i !== undefined) s.newRegistrations[i]++; }
  // status snapshot per day end (confirmed / cancelled counts in force at end of each day)
  const confirmedSnapshot = mk(); const cancelledSnapshot = mk();
  const cur = new Map<string, string>(); let conf = 0, canc = 0; let hp = 0;
  const hist = src.history;
  for (let di = 0; di < dates.length; di++) {
    const end = endOfDayExclusive(dates[di]);
    while (hp < hist.length && hist[hp].ts < end) {
      const h = hist[hp++];
      if (!t.regIdsInScope.has(h.regId)) continue;
      const prev = cur.get(h.regId);
      if (prev === "confirmed") conf--; if (prev === "cancelled") canc--;
      if (h.status === "confirmed") conf++; if (h.status === "cancelled") canc++;
      cur.set(h.regId, h.status);
      const i = idx.get(istDate(h.ts));
      if (i !== undefined) { if (h.status === "confirmed") s.confirmations[i]++; if (h.status === "cancelled") s.cancellations[i]++; }
    }
    confirmedSnapshot[di] = conf; cancelledSnapshot[di] = canc;
  }
  const seenAtt = new Set<string>(); const perDay = dates.map(() => new Set<string>());
  const cumAttendees = mk();
  const verified = src.checkins.filter((c) => c.result === "admitted" && c.verification === "verified" && c.ts >= t.lo && c.ts < t.hi && t.isExt(c.personId) && t.inScope(c.campaignId)).sort((a, b) => a.ts - b.ts);
  for (const c of verified) { const i = idx.get(istDate(c.ts)); if (i === undefined) continue; perDay[i].add(c.personId); }
  let extraCum = 0;
  for (let i = 0; i < dates.length; i++) {
    for (const p of perDay[i]) seenAtt.add(p);
    extraCum += s.attendees[i]; // non-historical attendee counts (already in s.attendees)
    s.attendees[i] += perDay[i].size;
    cumAttendees[i] = seenAtt.size + extraCum;
  }
  const cum = (arr: number[]) => { let a = 0; return arr.map((v) => (a += v)); };
  const regGoal = dates.map((d) => activeTarget(ops, endOfDayExclusive(d))?.registrationGoal ?? null);
  const visGoal = dates.map((d) => activeTarget(ops, endOfDayExclusive(d))?.visitorsGoal ?? null);
  const budgetGoal = dates.map((d) => activeTarget(ops, endOfDayExclusive(d))?.budgetInr ?? null);
  const cumSpend = cum(s.spend), cumRegs = cum(s.newRegistrations), cumPeople = cum(s.newPeople);
  const daily = dates.map((d, i) => ({
    date: d, spend: s.spend[i], nonHistoricalSpend: s.nonHistoricalSpend[i], impressions: s.impressions[i], clicks: s.clicks[i], sessions: s.sessions[i], registrationStarts: s.registrationStarts[i],
    newPeople: s.newPeople[i], newRegistrations: s.newRegistrations[i], confirmations: s.confirmations[i], cancellations: s.cancellations[i], uniqueAttendeesThatDay: s.attendees[i],
    cumulativeSpend: cumSpend[i], cumulativeRegistrations: cumRegs[i], cumulativePeople: cumPeople[i], confirmedInForce: confirmedSnapshot[i], cancelledInForce: cancelledSnapshot[i],
    cumulativeVerifiedAttendees: cumAttendees[i], registrationGoal: regGoal[i], visitorsGoal: visGoal[i], budgetGoal: budgetGoal[i],
  }));
  const wk = new Map<string, (typeof daily)[number] & { weekStart: string; days: number }>();
  for (const r of daily) {
    const w = weekStart(r.date);
    const prev = wk.get(w);
    if (!prev) wk.set(w, { ...r, weekStart: w, days: 1 });
    else {
      for (const k of ["spend", "nonHistoricalSpend", "impressions", "clicks", "sessions", "registrationStarts", "newPeople", "newRegistrations", "confirmations", "cancellations"] as const) prev[k] += r[k];
      prev.uniqueAttendeesThatDay = Math.max(prev.uniqueAttendeesThatDay, r.uniqueAttendeesThatDay);
      for (const k of ["cumulativeSpend", "cumulativeRegistrations", "cumulativePeople", "confirmedInForce", "cancelledInForce", "cumulativeVerifiedAttendees", "registrationGoal", "visitorsGoal", "budgetGoal", "date"] as const) (prev as Record<string, unknown>)[k] = r[k];
      prev.days++;
    }
  }
  return { daily, weekly: [...wk.values()] };
}

function attendanceDetail(src: SourceData, verified: SourceData["checkins"], extVerified: SourceData["checkins"], isExt: (p: string) => boolean, inScope: (c: string | null) => boolean, inWin: (ts: number) => boolean, typeOf: Map<string, string>, hi: number) {
  const byDay = new Map<string, Set<string>>();
  const perPerson = new Map<string, number>();
  const sources = new Map<string, Set<string>>();
  const first = new Map<string, number>();
  for (const c of extVerified) {
    const d = istDate(c.ts);
    if (!byDay.has(d)) byDay.set(d, new Set());
    byDay.get(d)!.add(c.personId);
    perPerson.set(c.personId, (perPerson.get(c.personId) ?? 0) + 1);
    if (!sources.has(c.personId)) sources.set(c.personId, new Set());
    sources.get(c.personId)!.add(c.source);
    if (!first.has(c.personId) || c.ts < first.get(c.personId)!) first.set(c.personId, c.ts);
  }
  const days = [...byDay.keys()].sort();
  const dayCount = new Map<string, number>();
  for (const set of byDay.values()) for (const p of set) dayCount.set(p, (dayCount.get(p) ?? 0) + 1);
  const hist: Record<string, number> = {};
  for (const n of perPerson.values()) hist[n] = (hist[n] ?? 0) + 1;
  const hourly = new Map<string, number>();
  for (const ts of first.values()) { const k = `${istDate(ts)} ${String(istHour(ts)).padStart(2, "0")}:00`; hourly.set(k, (hourly.get(k) ?? 0) + 1); }
  const scoped = src.checkins.filter((c) => inWin(c.ts) && inScope(c.campaignId));
  const admittedLater = new Set(extVerified.map((c) => c.personId));
  const failed = scoped.filter((c) => !(c.result === "admitted" && c.verification === "verified") && isExt(c.personId));
  const nonExt = verified.filter((c) => !isExt(c.personId) && inScope(c.campaignId));
  const nonExtByType: Record<string, number> = {};
  for (const c of nonExt) { const t = typeOf.get(c.personId) ?? "unknown"; nonExtByType[t] = (nonExtByType[t] ?? 0) + 1; }
  void hi;
  return {
    uniqueByDay: days.map((d) => ({ date: d, uniqueAttendees: byDay.get(d)!.size })),
    attendedBothDays: [...dayCount.values()].filter((n) => n >= 2).length,
    admissionsPerAttendee: hist,
    verifiedAdmissionEvents: extVerified.length,
    manualOnlyAttendees: [...sources.values()].filter((s) => s.size === 1 && s.has("manual")).length,
    firstArrivalsByHour: [...hourly.entries()].sort().map(([hour, arrivals]) => ({ hour, arrivals })),
    exclusions: {
      deniedEvents: failed.filter((c) => c.result === "denied").length,
      pendingOrUnverifiedEvents: failed.filter((c) => c.result !== "denied").length,
      failedPeopleLaterAdmitted: new Set(failed.filter((c) => admittedLater.has(c.personId)).map((c) => c.personId)).size,
      nonExternalVerifiedAdmissions: nonExt.length, nonExternalByType: nonExtByType,
      repeatAdmissionEvents: extVerified.length - perPerson.size,
    },
  };
}

function engagementAnalysis(src: SourceData, scopeIds: Set<string>, inWin: (ts: number) => boolean, inScope: (c: string | null) => boolean, isExt: (p: string) => boolean, regIds: Set<string>, attendees: Set<string>, eventStarted: boolean) {
  const types = ["page_visit", "brochure_download", "registration_start", "event_question_submitted", "nurture_email_sent", "nurture_email_opened", "nurture_email_clicked", "opted_out"];
  const flags = new Map<string, Set<string>>();
  const counts: Record<string, number> = {};
  const optOutByCampaign: Record<string, Set<string>> = {};
  for (const i of src.interactions) {
    if (!inWin(i.ts) || !inScope(i.campaignId) || !isExt(i.personId)) continue;
    counts[i.type] = (counts[i.type] ?? 0) + 1;
    if (!flags.has(i.personId)) flags.set(i.personId, new Set());
    flags.get(i.personId)!.add(i.type);
    if (i.type === "opted_out" && i.campaignId) (optOutByCampaign[i.campaignId] ??= new Set()).add(i.personId);
  }
  const registrants = src.registrations.filter((r) => regIds.has(r.id)).map((r) => r.personId);
  const vsAttendance = eventStarted ? types.filter((t) => t !== "page_visit" && t !== "registration_start").map((t) => {
    let wn = 0, wa = 0, on = 0, oa = 0;
    for (const p of registrants) { const has = flags.get(p)?.has(t); const a = attendees.has(p); if (has) { wn++; if (a) wa++; } else { on++; if (a) oa++; } }
    const wr = div(wa, wn), or = div(oa, on);
    return { interaction: t, registrantsWith: wn, attendanceRateWith: wr, registrantsWithout: on, attendanceRateWithout: or, differencePts: wr !== null && or !== null ? (wr - or) * 100 : null };
  }) : [];
  const peopleByCampaign: Record<string, number> = {};
  for (const p of src.people) if (p.type === "external" && p.campaignId && scopeIds.has(p.campaignId) && inWin(p.ts)) peopleByCampaign[p.campaignId] = (peopleByCampaign[p.campaignId] ?? 0) + 1;
  return {
    interactionCounts: counts,
    vsAttendance,
    optOutRateByCampaign: Object.fromEntries(Object.keys(peopleByCampaign).sort().map((c) => [c, div(optOutByCampaign[c]?.size ?? 0, peopleByCampaign[c])])),
    caveat: "Associations between engagement actions and attendance are correlational. People who engage more may already be more motivated; this does not prove the action caused attendance.",
  };
}

function buildTargetPace(src: SourceData, target: ReturnType<typeof activeTarget>, actual: { identifiedPeople: number; registrations: number; verifiedAttendees: number; cumulativeSpend: number; confirmed: number }, asOf: string, hi: number, daily: { date: string; newRegistrations: number }[], showRate: number, filtered: boolean, extraRegs: number) {
  if (!target) return null;
  const eventDay = istDate(src.event.startsAt);
  const regDeadline = addDays(eventDay, -1);
  const daysLeft = Math.max(0, daysBetween(asOf, regDeadline));
  const last14 = daily.slice(-14);
  const rate14 = last14.length ? last14.reduce((s, d) => s + d.newRegistrations, 0) / last14.length : 0;
  const pre = hi <= src.event.startsAt;
  const projectedRegs = pre ? Math.round(actual.registrations + rate14 * daysLeft) : actual.registrations;
  const projectedAtt = pre ? Math.round(projectedRegs * showRate) : actual.verifiedAttendees;
  const pct = (a: number, g: number) => (g > 0 ? a / g : null);
  void extraRegs;
  return {
    target: { label: target.label, effectiveAt: target.effectiveAtIso, origin: target.origin },
    comparableToFilter: !filtered,
    note: filtered ? "Targets are festival-wide; with a campaign filter the comparison shows the filtered slice against the full target." : undefined,
    identifiedPeople: { actual: actual.identifiedPeople, goal: target.peopleGoal, pct: pct(actual.identifiedPeople, target.peopleGoal), gap: target.peopleGoal - actual.identifiedPeople },
    registrations: { actual: actual.registrations, goal: target.registrationGoal, pct: pct(actual.registrations, target.registrationGoal), gap: target.registrationGoal - actual.registrations },
    visitors: { actual: actual.verifiedAttendees, goal: target.visitorsGoal, pct: pct(actual.verifiedAttendees, target.visitorsGoal), gap: target.visitorsGoal - actual.verifiedAttendees },
    budget: { spent: actual.cumulativeSpend, approved: target.budgetInr, pct: pct(actual.cumulativeSpend, target.budgetInr), remaining: target.budgetInr - actual.cumulativeSpend },
    pace: pre ? {
      daysUntilRegistrationDeadline: daysLeft, last14DayAvgRegistrationsPerDay: rate14,
      requiredRegistrationsPerDay: daysLeft > 0 ? Math.max(0, (target.registrationGoal - actual.registrations) / daysLeft) : null,
      projectedRegistrationsAtEvent: projectedRegs, projectedVerifiedAttendees: projectedAtt,
      projectionAssumptions: `Linear run-rate of the last 14 days until ${regDeadline}; attendees = projected registrations × ${(showRate * 100).toFixed(0)}% assumed registration-to-attendance rate (assumption, not observed at this date).`,
    } : null,
  };
}

export type MetricsResult = ReturnType<typeof computeMetrics>;
