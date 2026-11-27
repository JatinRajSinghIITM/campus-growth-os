/**
 * Controlled tools exposed to the AI analyst. Each tool is a typed function over the same
 * metrics engine and services the dashboard uses. The model cannot run SQL or write data;
 * write tools only create pending proposals that a human must approve.
 */
import { getMetrics } from "@/lib/metrics";
import { loadOps } from "@/lib/data/load";
import { DATA_DICTIONARY } from "@/lib/data/dictionary";
import { listTasks, listTeam, listTargets } from "@/lib/services/ops";
import { createProposal } from "@/lib/services/proposals";
import { isValidDate } from "@/lib/metrics/time";
import type { CampaignMetrics } from "@/lib/metrics/engine";

export interface ToolContext { defaultAsOf: string; uiFilters?: Record<string, string | null | undefined> }
type Args = Record<string, unknown>;

const r1 = (x: number | null | undefined) => (x === null || x === undefined ? null : Math.round(x * 10) / 10);
const pct = (x: number | null | undefined) => (x === null || x === undefined ? null : Math.round(x * 1000) / 10);
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function asOfArg(a: Args, ctx: ToolContext) {
  const v = a.as_of;
  if (v === undefined || v === null || v === "") return ctx.defaultAsOf;
  if (!isValidDate(v)) throw new Error(`as_of must be YYYY-MM-DD, got ${String(v)}`);
  return v;
}
function filtersArg(a: Args) {
  return { campaignId: s(a.campaign_id), channel: s(a.channel), ownerId: s(a.owner_id), audience: s(a.audience) };
}

function compactCampaign(c: CampaignMetrics) {
  return {
    campaign_id: c.campaignId, name: c.name, channel: c.channel, owner: c.ownerName, status: c.status,
    spend_inr: c.spend, budget_inr: c.budget, budget_used_pct: pct(c.budgetUsed), budget_remaining_inr: c.budgetRemaining,
    impressions: c.impressions, clicks: c.clicks, ctr_pct: pct(c.ctr), sessions: c.sessions, click_to_session_pct: pct(c.clickToSession),
    registration_starts: c.registrationStarts, session_to_start_pct: pct(c.sessionToStart),
    identified_people: c.identifiedPeople, registrations: c.registrations, people_to_registration_pct: pct(c.peopleToRegistration),
    confirmed: c.confirmed, cancelled: c.cancelled, waitlisted: c.waitlisted, cancellation_rate_pct: pct(c.cancellationRate),
    verified_attendees: c.verifiedAttendees, show_rate_pct_attended_over_confirmed: pct(c.showRate), registration_to_attendance_pct: pct(c.registrationToAttendance),
    cost_per_person_inr: r1(c.costPerPerson), cost_per_registration_inr: r1(c.costPerRegistration), cost_per_verified_attendee_inr: r1(c.costPerAttendee),
    spend_share_pct: pct(c.spendShare), attendee_share_pct: pct(c.attendeeShare),
    rank_by_cost_per_attendee: c.rankByCostPerAttendee, rank_by_attendees: c.rankByAttendees,
    decision_signal: c.signal, signal_reasons: c.signalReasons, thresholds: { target_cost_per_attendee_inr: c.targetCpaInr, min_show_rate: c.minShowRate },
    non_historical_entries: c.nonHistorical.entries ? c.nonHistorical : undefined,
  };
}

type Decl = { name: string; description: string; parameters: Record<string, unknown> };
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: "STRING", description, ...extra });
const commonScope = {
  as_of: str("Snapshot date YYYY-MM-DD (end of day IST). Omit to use the date the user is viewing."),
  from: str("Optional window start YYYY-MM-DD for flow metrics. Omit for full history."),
  campaign_id: str("Optional campaign id filter, e.g. C02."),
  channel: str("Optional channel filter, e.g. paid_social."),
  owner_id: str("Optional owner id filter, e.g. T04."),
};

export const TOOL_DECLARATIONS: Decl[] = [
  { name: "get_overview", description: "Headline KPIs (identified people, registrations, statuses, verified unique attendees, conversion, spend, budget, cost per registration/attendee), funnel summary, target pace and data caveats for a snapshot.", parameters: { type: "OBJECT", properties: { ...commonScope } } },
  { name: "get_campaign_performance", description: "Per-campaign metrics table: spend, budget, platform funnel (impressions→clicks→sessions→starts), people→registrations→confirmed→verified attendees, all conversion rates with explicit denominators, cost per registration / verified attendee, shares, ranks, decision signal (scale/hold/change/stop) and reasons.", parameters: { type: "OBJECT", properties: { as_of: commonScope.as_of, from: commonScope.from, campaign_ids: { type: "ARRAY", items: { type: "STRING" }, description: "Optional subset of campaign ids." }, sort_by: str("Optional sort key", { enum: ["cost_per_verified_attendee_inr", "verified_attendees", "spend_inr", "registrations", "show_rate_pct_attended_over_confirmed", "cost_per_registration_inr"] }) } } },
  { name: "get_funnel", description: "Full funnel with stage values, stage-to-stage conversion and drop-off, marking which stages are anonymous aggregates vs unique people. Also returns largest absolute drop-off and weakest conversion step.", parameters: { type: "OBJECT", properties: { ...commonScope } } },
  { name: "get_trend", description: "Daily or weekly time series of one metric.", parameters: { type: "OBJECT", properties: { metric: str("Metric", { enum: ["spend", "impressions", "clicks", "sessions", "registrationStarts", "newPeople", "newRegistrations", "confirmations", "cancellations", "uniqueAttendeesThatDay", "cumulativeRegistrations", "confirmedInForce", "cumulativeVerifiedAttendees", "cumulativeSpend"] }), granularity: str("day or week", { enum: ["day", "week"] }), ...commonScope }, required: ["metric"] } },
  { name: "get_attendance_details", description: "Attendance detail: unique attendees by day, both-day attendees, re-entries, manual-only admissions, hourly first arrivals, excluded denied/pending/internal admissions, walk-ins, confirmed no-shows.", parameters: { type: "OBJECT", properties: { ...commonScope } } },
  { name: "get_engagement_analysis", description: "Correlational analysis of engagement actions (brochure download, questions, nurture emails, opt-outs) vs attendance among registrants, and opt-out rate by campaign.", parameters: { type: "OBJECT", properties: { ...commonScope } } },
  { name: "get_targets", description: "All target versions (historical and user-created) and actual-vs-target pace at the snapshot, including projection assumptions before the event.", parameters: { type: "OBJECT", properties: { as_of: commonScope.as_of } } },
  { name: "compare_snapshots", description: "Compare headline KPIs between two as-of dates (e.g. to explain what changed).", parameters: { type: "OBJECT", properties: { as_of_a: str("Earlier date YYYY-MM-DD"), as_of_b: str("Later date YYYY-MM-DD"), campaign_id: commonScope.campaign_id }, required: ["as_of_a", "as_of_b"] } },
  { name: "estimate_budget_shift", description: "Scenario estimate of moving budget from one campaign to another using observed cost per verified attendee and an explicit diminishing-returns assumption. Output is an assumption-based estimate, not a causal prediction.", parameters: { type: "OBJECT", properties: { from_campaign_id: str("Campaign losing budget"), to_campaign_id: str("Campaign gaining budget"), amount_inr: { type: "INTEGER", description: "Amount to move in INR" }, marginal_cost_premium: { type: "NUMBER", description: "Assumed % increase in cost per attendee for incremental spend on the receiving campaign (default 0.5 = +50%)." }, as_of: commonScope.as_of }, required: ["from_campaign_id", "to_campaign_id", "amount_inr"] } },
  { name: "list_campaigns", description: "Campaign configuration records: id, name, channel, audience, objective, owner, status, budget, dates, thresholds, origin.", parameters: { type: "OBJECT", properties: {} } },
  { name: "list_tasks", description: "Tasks in the campaign manager with owner, due date, status, priority, progress.", parameters: { type: "OBJECT", properties: { campaign_id: commonScope.campaign_id, status: str("todo | in_progress | blocked | done"), owner_id: commonScope.owner_id } } },
  { name: "list_team_members", description: "Team members (ids and names) who can own campaigns and tasks.", parameters: { type: "OBJECT", properties: {} } },
  { name: "get_data_dictionary", description: "What data exists, metric definitions, attribution rules, and an explicit list of information that is NOT available. Call this whenever a question may need data the app might not have.", parameters: { type: "OBJECT", properties: {} } },
  { name: "propose_task", description: "Propose a new task. This does NOT create it: it creates a pending proposal the user must approve in the UI. Use a real owner id and a due date.", parameters: { type: "OBJECT", properties: { campaign_id: str("Campaign id or omit for a general task"), title: str("Short imperative title"), description: str("What to do and the success criterion"), owner_id: str("Team member id, e.g. T04"), due_date: str("YYYY-MM-DD"), priority: str("low | medium | high | urgent", { enum: ["low", "medium", "high", "urgent"] }), rationale: str("Why, with the supporting metrics"), evidence: str("Key numbers backing it") }, required: ["title", "owner_id", "due_date", "rationale"] } },
  { name: "propose_campaign_update", description: "Propose changing a campaign's budget, status, owner or decision thresholds. Creates a pending proposal only; the user must approve it.", parameters: { type: "OBJECT", properties: { campaign_id: str("Campaign id"), budget_inr: { type: "INTEGER", description: "New total budget INR" }, status: str("planned | active | paused | completed | cancelled", { enum: ["planned", "active", "paused", "completed", "cancelled"] }), owner_id: str("New owner id"), target_cpa_inr: { type: "INTEGER", description: "New target cost per verified attendee threshold" }, min_show_rate: { type: "NUMBER", description: "New minimum show rate threshold 0-1" }, rationale: str("Why, with the supporting metrics") }, required: ["campaign_id", "rationale"] } },
];

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

export async function executeTool(name: string, a: Args, ctx: ToolContext): Promise<ToolResult> {
  try {
    return { ok: true, data: await run(name, a ?? {}, ctx) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function run(name: string, a: Args, ctx: ToolContext): Promise<unknown> {
  switch (name) {
    case "get_overview": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx), from: s(a.from), filters: filtersArg(a) });
      const k = m.kpis;
      return {
        context: m.context,
        kpis: {
          identified_external_people: k.identifiedPeople, of_which_campaign_sourced: k.campaignAttributedPeople, of_which_walk_ins: k.walkInPeople,
          registrations: k.registrations, confirmed: k.confirmed, cancelled: k.cancelled, waitlisted: k.waitlisted, still_interested: k.interested,
          verified_unique_external_attendees: k.verifiedAttendees, registered_attendees: k.registeredAttendees, walk_in_attendees: k.walkInAttendees,
          attendance_conversion_pct_registered_attendees_over_registrations: pct(k.attendanceConversion), show_rate_pct_registered_attendees_over_confirmed: pct(k.showRate),
          confirmed_no_shows: k.confirmedNoShows, spend_in_window_inr: k.spend, cumulative_spend_inr: k.cumulativeSpend, budget_inr: k.budget, budget_basis: k.budgetBasis,
          remaining_budget_inr: k.remainingBudget, budget_utilization_pct: pct(k.budgetUtilization), allocated_across_campaigns_inr: k.allocatedAcrossCampaigns,
          cost_per_registration_inr: r1(k.costPerRegistration), cost_per_verified_attendee_inr_blended: r1(k.costPerVerifiedAttendee), cost_per_campaign_attributed_attendee_inr: r1(k.costPerAttributedAttendee),
        },
        funnel_summary: { largest_absolute_drop: m.funnel.largestPersonLevelDropOff, weakest_conversion_step: m.funnel.weakestPersonLevelConversion },
        target_pace: m.targetPace, status_distribution: m.statusDistribution,
        non_historical_data_included: m.dataNotes.nonHistorical, caveats: m.dataNotes.caveats,
      };
    }
    case "get_campaign_performance": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx), from: s(a.from) });
      let rows = m.campaigns.map(compactCampaign);
      const ids = Array.isArray(a.campaign_ids) ? (a.campaign_ids as string[]) : null;
      if (ids?.length) rows = rows.filter((r) => ids.includes(r.campaign_id));
      const key = s(a.sort_by) as keyof (typeof rows)[number] | null;
      if (key) rows.sort((x, y) => ((x[key] as number) ?? Infinity) - ((y[key] as number) ?? Infinity));
      return {
        as_of: m.context.asOf, event_phase: m.context.eventPhase, campaigns: rows,
        totals: { spend_inr: m.kpis.spend, registrations: m.kpis.registrations, verified_attendees_all: m.kpis.verifiedAttendees, walk_in_attendees_unattributed: m.kpis.walkInAttendees },
        denominators: "ctr=clicks/impressions; click_to_session=sessions/clicks; session_to_start=starts/sessions (platform events). people_to_registration=registrations/identified people; show_rate=verified attendees/confirmed; registration_to_attendance=verified attendees/registrations (unique people). cost_per_x = campaign net spend / x.",
      };
    }
    case "get_funnel": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx), from: s(a.from), filters: filtersArg(a) });
      return { as_of: m.context.asOf, filters: m.context.filters, stages: m.funnel.stages.map((x) => ({ ...x, conversionFromPrevious: pct(x.conversionFromPrevious) })), largest_absolute_drop: m.funnel.largestPersonLevelDropOff, weakest_conversion_step: m.funnel.weakestPersonLevelConversion, walk_in_attendees_outside_funnel: m.funnel.walkInAttendees };
    }
    case "get_trend": {
      const metric = String(a.metric);
      const m = await getMetrics({ asOf: asOfArg(a, ctx), from: s(a.from), filters: filtersArg(a) });
      const g = a.granularity === "day" ? "day" : "week";
      if (m.trend.daily.length && !(metric in m.trend.daily[0])) throw new Error(`Unknown metric ${metric}`);
      const rows = (g === "day" ? m.trend.daily : m.trend.weekly) as unknown as Record<string, unknown>[];
      const series = rows.map((r) => ({ period: String(g === "day" ? r.date : r.weekStart), value: r[metric] ?? null }));
      return { metric, granularity: g, as_of: m.context.asOf, series, note: metric === "spend" ? "Spend is posted in lumps on ledger dates; weekly view is more meaningful." : undefined };
    }
    case "get_attendance_details": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx), from: s(a.from), filters: filtersArg(a) });
      return { as_of: m.context.asOf, event_phase: m.context.eventPhase, ...m.attendance, walk_in_attendees: m.kpis.walkInAttendees, confirmed_no_shows: m.kpis.confirmedNoShows, show_rate_pct: pct(m.kpis.showRate) };
    }
    case "get_engagement_analysis": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx), from: s(a.from), filters: filtersArg(a) });
      return { as_of: m.context.asOf, ...m.engagement, vsAttendance: m.engagement.vsAttendance.map((x) => ({ ...x, attendanceRateWith: pct(x.attendanceRateWith), attendanceRateWithout: pct(x.attendanceRateWithout), differencePts: r1(x.differencePts) })), optOutRateByCampaign: Object.fromEntries(Object.entries(m.engagement.optOutRateByCampaign).map(([k, v]) => [k, pct(v)])) };
    }
    case "get_targets": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx) });
      return { versions: await listTargets(), active_at_as_of: m.context.activeTarget, pace: m.targetPace };
    }
    case "compare_snapshots": {
      const A = s(a.as_of_a), B = s(a.as_of_b);
      if (!isValidDate(A) || !isValidDate(B)) throw new Error("as_of_a and as_of_b must be YYYY-MM-DD");
      const f = { campaignId: s(a.campaign_id) };
      const [ma, mb] = await Promise.all([getMetrics({ asOf: A, filters: f }), getMetrics({ asOf: B, filters: f })]);
      const keys = ["identifiedPeople", "registrations", "confirmed", "cancelled", "waitlisted", "verifiedAttendees", "cumulativeSpend", "costPerRegistration", "costPerVerifiedAttendee"] as const;
      return { a: A, b: B, campaign_id: f.campaignId, metrics: keys.map((k) => ({ metric: k, a: r1(ma.kpis[k] as number | null), b: r1(mb.kpis[k] as number | null), change: ma.kpis[k] !== null && mb.kpis[k] !== null ? r1((mb.kpis[k] as number) - (ma.kpis[k] as number)) : null })) };
    }
    case "estimate_budget_shift": {
      const m = await getMetrics({ asOf: asOfArg(a, ctx) });
      const fromC = m.campaigns.find((c) => c.campaignId === s(a.from_campaign_id));
      const toC = m.campaigns.find((c) => c.campaignId === s(a.to_campaign_id));
      if (!fromC || !toC) throw new Error("Unknown campaign id(s). Call list_campaigns.");
      const amount = Number(a.amount_inr);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("amount_inr must be a positive number");
      if (!fromC.costPerAttendee || !toC.costPerAttendee) return { possible: false, reason: "Cost per verified attendee is unavailable for one of the campaigns at this date (e.g. before the event or zero attendees)." };
      const premium = typeof a.marginal_cost_premium === "number" ? a.marginal_cost_premium : 0.5;
      const lost = amount / fromC.costPerAttendee;
      const gained = amount / (toC.costPerAttendee * (1 + premium));
      return {
        from: { id: fromC.campaignId, name: fromC.name, observed_cost_per_verified_attendee_inr: r1(fromC.costPerAttendee) },
        to: { id: toC.campaignId, name: toC.name, observed_cost_per_verified_attendee_inr: r1(toC.costPerAttendee), assumed_marginal_cost_inr: r1(toC.costPerAttendee * (1 + premium)) },
        amount_inr: amount, estimated_attendees_lost: Math.round(lost), estimated_attendees_gained: Math.round(gained), estimated_net_change: Math.round(gained - lost),
        assumptions: [
          `Attendees lost on the source campaign are estimated at its observed AVERAGE cost per attendee (₹${Math.round(fromC.costPerAttendee)}); if the cut removes its least efficient spend, the true loss is smaller.`,
          `Incremental spend on the receiving campaign is assumed to cost ${Math.round(premium * 100)}% more per attendee than its historical average (diminishing returns). This premium is an assumption, not observed data.`,
          "Historical single-touch attribution; results are correlational. Validate with a holdout or staged budget test before full reallocation.",
        ],
      };
    }
    case "list_campaigns": {
      const ops = await loadOps();
      return ops.campaigns;
    }
    case "list_tasks": return listTasks({ campaignId: s(a.campaign_id), status: s(a.status), ownerId: s(a.owner_id) });
    case "list_team_members": return listTeam();
    case "get_data_dictionary": return DATA_DICTIONARY;
    case "propose_task":
      return createProposal("create_task", { campaignId: s(a.campaign_id), title: a.title, description: s(a.description) ?? undefined, ownerId: s(a.owner_id), dueDate: s(a.due_date), priority: s(a.priority) ?? "medium" }, String(a.rationale ?? ""), s(a.evidence) ?? undefined);
    case "propose_campaign_update": {
      const changes: Record<string, unknown> = {};
      if (a.budget_inr !== undefined && a.budget_inr !== null) changes.budgetInr = a.budget_inr;
      if (s(a.status)) changes.status = s(a.status);
      if (s(a.owner_id)) changes.ownerId = s(a.owner_id);
      if (a.target_cpa_inr !== undefined && a.target_cpa_inr !== null) changes.targetCpaInr = a.target_cpa_inr;
      if (a.min_show_rate !== undefined && a.min_show_rate !== null) changes.minShowRate = a.min_show_rate;
      return createProposal("update_campaign", { campaignId: s(a.campaign_id), changes }, String(a.rationale ?? ""));
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}
