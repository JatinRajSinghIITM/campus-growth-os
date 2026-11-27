import { query } from "@/lib/db/client";
import { ensureDb } from "@/lib/db/seed";
import type { OpsData, SourceData, Origin } from "./types";

const ms = (col: string) => `(extract(epoch from ${col})*1000)::float8`;
const d = (col: string) => `to_char(${col},'YYYY-MM-DD')`;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

type G = typeof globalThis & { __cgosSource?: Promise<SourceData> };

/** Historical source records are immutable, so they are cached per server instance. */
export function loadSource(): Promise<SourceData> {
  const g = globalThis as G;
  if (!g.__cgosSource) g.__cgosSource = readSource().catch((e) => { g.__cgosSource = undefined; throw e; });
  return g.__cgosSource;
}

async function readSource(): Promise<SourceData> {
  await ensureDb();
  const [ev] = await query(`SELECT event_name, ${d("history_start")} hs, ${d("history_end")} he, ${ms("event_starts_at")} s, ${ms("event_ends_at")} e, timezone, currency FROM src_event`);
  const [people, interactions, registrations, history, checkins, daily, audit] = await Promise.all([
    query(`SELECT person_id, person_type, ${ms("first_seen_at")} ts, first_touch_source, first_campaign_id FROM src_people`),
    query(`SELECT person_id, campaign_id, ${ms("occurred_at")} ts, event_type FROM src_interactions`),
    query(`SELECT registration_id, person_id, campaign_id, ${ms("registered_at")} ts FROM src_registrations`),
    query(`SELECT history_id, registration_id, person_id, campaign_id, ${ms("effective_at")} ts, status FROM src_registration_history ORDER BY effective_at, history_id`),
    query(`SELECT event_id, person_id, registration_id, campaign_id, ${ms("occurred_at")} ts, result, verification, source FROM src_checkins`),
    query(`SELECT activity_id, campaign_id, ${d("activity_date")} dt, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform FROM src_daily_marketing`),
    query(`SELECT table_name, raw_rows, unique_rows, duplicates_removed, duplicate_ids FROM src_import_audit ORDER BY table_name`),
  ]);
  return {
    event: { name: String(ev.event_name), historyStart: String(ev.hs), historyEnd: String(ev.he), startsAt: num(ev.s), endsAt: num(ev.e), timezone: String(ev.timezone), currency: String(ev.currency) },
    people: people.map((r) => ({ id: String(r.person_id), type: String(r.person_type), ts: num(r.ts), touch: String(r.first_touch_source), campaignId: str(r.first_campaign_id) })),
    interactions: interactions.map((r) => ({ personId: String(r.person_id), campaignId: str(r.campaign_id), ts: num(r.ts), type: String(r.event_type) })),
    registrations: registrations.map((r) => ({ id: String(r.registration_id), personId: String(r.person_id), campaignId: str(r.campaign_id), ts: num(r.ts) })),
    history: history.map((r) => ({ id: String(r.history_id), regId: String(r.registration_id), personId: String(r.person_id), campaignId: str(r.campaign_id), ts: num(r.ts), status: String(r.status) })),
    checkins: checkins.map((r) => ({ id: String(r.event_id), personId: String(r.person_id), regId: str(r.registration_id), campaignId: str(r.campaign_id), ts: num(r.ts), result: String(r.result), verification: String(r.verification), source: String(r.source) })),
    daily: daily.map((r) => ({ id: String(r.activity_id), campaignId: String(r.campaign_id), date: String(r.dt), impressions: num(r.impressions), clicks: num(r.clicks), reach: num(r.reported_reach), sessions: num(r.landing_page_sessions), starts: num(r.registration_starts), spend: num(r.marketing_spend_inr), platform: String(r.platform) })),
    audit: audit.map((r) => ({ table: String(r.table_name), raw: num(r.raw_rows), unique: num(r.unique_rows), duplicates: num(r.duplicates_removed), duplicateIds: String(r.duplicate_ids ?? "") })),
  };
}

/** Operational records are read fresh on every request so edits are reflected immediately. */
export async function loadOps(): Promise<OpsData> {
  await ensureDb();
  const [campaigns, targets, entries, team] = await Promise.all([
    query(`SELECT c.*, ${d("c.start_date")} sd, ${d("c.end_date")} ed, m.name AS owner_name FROM ops_campaigns c LEFT JOIN ops_team_members m ON m.id=c.owner_id ORDER BY c.id`),
    query(`SELECT id, label, ${ms("effective_at")} ts, to_char(effective_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD"T"HH24:MI') iso, identified_people_goal, registration_goal, visitors_goal, budget_inr, data_origin FROM ops_target_versions ORDER BY effective_at, id`),
    query(`SELECT *, ${d("entry_date")} dt FROM ops_performance_entries ORDER BY entry_date, id`),
    query(`SELECT id, name, role FROM ops_team_members ORDER BY id`),
  ]);
  return {
    campaigns: campaigns.map((r) => ({
      id: String(r.id), name: String(r.name), channel: String(r.channel), targetAudience: str(r.target_audience), objective: str(r.objective),
      ownerId: str(r.owner_id), ownerName: str(r.owner_name), status: String(r.status), budgetInr: r.budget_inr === null ? null : num(r.budget_inr),
      budgetOrigin: str(r.budget_origin), startDate: str(r.sd), endDate: str(r.ed),
      targetCpaInr: r.target_cpa_inr === null ? null : num(r.target_cpa_inr), minShowRate: r.min_show_rate === null ? null : num(r.min_show_rate),
      origin: String(r.data_origin) as Origin,
    })),
    targets: targets.map((r) => ({ id: num(r.id), label: String(r.label), effectiveAt: num(r.ts), effectiveAtIso: String(r.iso), peopleGoal: num(r.identified_people_goal), registrationGoal: num(r.registration_goal), visitorsGoal: num(r.visitors_goal), budgetInr: num(r.budget_inr), origin: String(r.data_origin) as Origin })),
    entries: entries.map((r) => ({ id: num(r.id), campaignId: String(r.campaign_id), date: String(r.dt), spend: num(r.spend_inr), impressions: num(r.impressions), clicks: num(r.clicks), sessions: num(r.sessions), starts: num(r.registration_starts), people: num(r.identified_people), registrations: num(r.registrations), confirmed: num(r.confirmed), attendees: num(r.attendees), note: str(r.note), origin: String(r.data_origin) as Origin })),
    team: team.map((r) => ({ id: String(r.id), name: String(r.name), role: str(r.role) })),
  };
}
