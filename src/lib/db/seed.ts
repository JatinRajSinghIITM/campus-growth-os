import fs from "node:fs";
import path from "node:path";
import { exec, query } from "./client";
import { DDL, SCHEMA_VERSION } from "./schema";

type Rec = Record<string, unknown>;

function readSource(name: string): Rec[] {
  const p = path.join(process.cwd(), "data", "source", `${name}.json`);
  return JSON.parse(fs.readFileSync(p, "utf8")) as Rec[];
}

/** Deduplicate by stable source id. Exact repeats are import retries and count once. */
export function dedupeById(rows: Rec[], idField: string) {
  const seen = new Map<string, Rec>();
  const dupIds: string[] = [];
  const conflicts: string[] = [];
  for (const r of rows) {
    const id = String(r[idField]);
    const prev = seen.get(id);
    if (prev) {
      dupIds.push(id);
      if (JSON.stringify(prev) !== JSON.stringify(r)) conflicts.push(id);
    } else seen.set(id, r);
  }
  return { unique: [...seen.values()], dupIds, conflicts };
}

async function insertMany(table: string, cols: string[], rows: unknown[][], chunk = 400) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const params: unknown[] = [];
    const values = part
      .map((r) => `(${r.map((v) => { params.push(v); return `$${params.length}`; }).join(",")})`)
      .join(",");
    await query(`INSERT INTO ${table} (${cols.join(",")}) VALUES ${values} ON CONFLICT DO NOTHING`, params);
  }
}

async function importTable(name: string, table: string, idField: string, cols: string[]) {
  const raw = readSource(name);
  const { unique, dupIds, conflicts } = dedupeById(raw, idField);
  if (conflicts.length) throw new Error(`${name}: non-identical rows share a stable id: ${conflicts.slice(0, 5).join(",")}`);
  await insertMany(table, cols, unique.map((r) => cols.map((c) => r[c] ?? null)));
  await query(
    `INSERT INTO src_import_audit (table_name, raw_rows, unique_rows, duplicates_removed, duplicate_ids)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (table_name) DO UPDATE SET raw_rows=EXCLUDED.raw_rows, unique_rows=EXCLUDED.unique_rows,
     duplicates_removed=EXCLUDED.duplicates_removed, duplicate_ids=EXCLUDED.duplicate_ids, imported_at=now()`,
    [table, raw.length, unique.length, dupIds.length, dupIds.join(",")],
  );
}

export const SIMULATED_THRESHOLDS = { target_cpa_inr: 150, min_show_rate: 0.7 };

export async function seedSource() {
  await importTable("event", "src_event", "event_name",
    ["event_name", "history_start", "history_end", "event_starts_at", "event_ends_at", "timezone", "currency", "fictional"]);
  await importTable("targets", "src_targets", "target_version",
    ["target_version", "effective_at", "identified_external_people_goal", "registration_goal", "unique_external_visitors_goal", "marketing_budget_inr"]);
  await importTable("campaigns", "src_campaigns", "campaign_id",
    ["campaign_id", "campaign_name", "channel", "target_audience", "objective", "owner_id", "owner_name", "created_at", "planned_start_at", "planned_end_at"]);
  await importTable("daily_marketing", "src_daily_marketing", "activity_id",
    ["activity_id", "campaign_id", "owner_id", "activity_date", "impressions", "clicks", "reported_reach", "landing_page_sessions", "registration_starts", "marketing_spend_inr", "platform"]);
  await importTable("people", "src_people", "person_id",
    ["person_id", "person_name", "person_type", "first_seen_at", "first_touch_source", "first_campaign_id", "owner_id"]);
  await importTable("interactions", "src_interactions", "interaction_id",
    ["interaction_id", "person_id", "campaign_id", "owner_id", "occurred_at", "event_type", "detail"]);
  await importTable("registrations", "src_registrations", "registration_id",
    ["registration_id", "person_id", "campaign_id", "owner_id", "registered_at"]);
  await importTable("registration_history", "src_registration_history", "history_id",
    ["history_id", "registration_id", "person_id", "campaign_id", "owner_id", "effective_at", "status"]);
  await importTable("checkins", "src_checkins", "event_id",
    ["event_id", "person_id", "registration_id", "campaign_id", "owner_id", "occurred_at", "result", "verification", "source"]);
}

/** Per-campaign budgets do not exist in the source. We seed a SIMULATED allocation of the sourced
 *  ₹3,00,000 approved budget, proportional to each campaign's actual net spend share. */
export function allocateBudget(spendByCampaign: Record<string, number>, total: number, step = 500) {
  const ids = Object.keys(spendByCampaign).sort();
  const spendTotal = ids.reduce((a, id) => a + spendByCampaign[id], 0);
  const alloc: Record<string, number> = {};
  for (const id of ids) alloc[id] = Math.round((spendByCampaign[id] / spendTotal) * total / step) * step;
  const diff = total - ids.reduce((a, id) => a + alloc[id], 0);
  const biggest = ids.reduce((a, b) => (alloc[a] >= alloc[b] ? a : b));
  alloc[biggest] += diff;
  return alloc;
}

export async function seedOps() {
  const team: [string, string, string][] = [
    ["T01", "Riya Kapoor", "Sponsorship owner (sponsor dataset)"],
    ["T02", "Kabir Shah", "Sponsorship owner (sponsor dataset)"],
    ["T03", "Meera Iyer", "Campaign owner"],
    ["T04", "Arjun Verma", "Campaign owner"],
    ["T05", "Nisha Rao", "Campaign owner"],
    ["T06", "Dev Malhotra", "Campaign owner"],
  ];
  await insertMany("ops_team_members", ["id", "name", "role", "data_origin"], team.map((t) => [...t, "historical"]));

  const spendRows = await query<{ campaign_id: string; spend: number }>(
    `SELECT campaign_id, SUM(marketing_spend_inr)::int AS spend FROM src_daily_marketing GROUP BY campaign_id`);
  const spend = Object.fromEntries(spendRows.map((r) => [r.campaign_id, Number(r.spend)]));
  const latestBudget = await query<{ marketing_budget_inr: number }>(
    `SELECT marketing_budget_inr FROM src_targets ORDER BY effective_at DESC LIMIT 1`);
  const alloc = allocateBudget(spend, Number(latestBudget[0].marketing_budget_inr));

  const camps = await query<Rec>(
    `SELECT campaign_id, campaign_name, channel, target_audience, objective, owner_id,
            to_char(planned_start_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS s,
            to_char(planned_end_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS e
     FROM src_campaigns ORDER BY campaign_id`);
  await insertMany(
    "ops_campaigns",
    ["id", "name", "channel", "target_audience", "objective", "owner_id", "status", "budget_inr", "budget_origin",
      "start_date", "end_date", "target_cpa_inr", "min_show_rate", "data_origin"],
    camps.map((c) => [c.campaign_id, c.campaign_name, c.channel, c.target_audience, c.objective, c.owner_id, "completed",
      alloc[c.campaign_id as string], "simulated: share of ₹3,00,000 approved budget proportional to actual net spend",
      c.s, c.e, SIMULATED_THRESHOLDS.target_cpa_inr, SIMULATED_THRESHOLDS.min_show_rate, "historical"]),
  );

  await query(
    `INSERT INTO ops_target_versions (id, label, effective_at, identified_people_goal, registration_goal, visitors_goal, budget_inr, data_origin)
     SELECT ROW_NUMBER() OVER (ORDER BY effective_at), target_version, effective_at, identified_external_people_goal, registration_goal, unique_external_visitors_goal, marketing_budget_inr, 'historical'
     FROM src_targets ORDER BY effective_at ON CONFLICT (id) DO NOTHING`);

  const due = (days: number) => new Date(Date.now() + days * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
  const tasks: [string | null, string, string, string, string, string, string][] = [
    ["C02", "Reconcile Paid Social vendor credit of 10 Apr", "Confirm the ₹3,000 credit posted on 10 Apr is reflected in the final ledger.", "T04", due(3), "todo", "medium"],
    ["C04", "Collect club-organizer feedback on group passes", "Short call with 5 club organizers who brought groups; capture what drove confirmed attendance.", "T03", due(5), "in_progress", "high"],
    ["C05", "Draft referral reward structure for next edition", "Propose a tiered 'bring your squad' reward; include cost per verified attendee guardrail.", "T06", due(10), "todo", "high"],
    ["C03", "Review creator contracts for pay-per-attendee terms", "Creator Partners delivered the highest cost per verified attendee; evaluate performance-based terms.", "T05", due(14), "todo", "medium"],
    [null, "Post-event retrospective deck", "Summarise funnel, campaign economics and lessons for the Bengaluru edition.", "T03", due(7), "todo", "medium"],
  ];
  // Explicit ids + ON CONFLICT DO NOTHING keep seeding idempotent if two server instances start at once.
  await insertMany("ops_tasks", ["id", "campaign_id", "title", "description", "owner_id", "due_date", "status", "priority", "created_by", "data_origin"],
    tasks.map((t, i) => [i + 1, ...t, "seed", "simulated"]));
  await insertMany("ops_notes", ["id", "campaign_id", "kind", "body", "data_origin"], [
    [1, "C02", "note", "Simulated note: Paid Social opt-out rate was the highest of all campaigns; review audience targeting.", "simulated"],
    [2, "C04", "action_item", "Simulated action item: shortlist 20 Bengaluru college clubs for group-pass pilot.", "simulated"],
  ]);
  for (const t of ["ops_tasks", "ops_notes", "ops_target_versions"])
    await query(`SELECT setval(pg_get_serial_sequence('${t}','id'), GREATEST((SELECT COALESCE(MAX(id),0) FROM ${t}), 1))`);
}

export async function migrateAndSeed() {
  await exec(DDL);
  const meta = await query<{ value: string }>(`SELECT value FROM app_meta WHERE key='seeded'`);
  if (meta.length && meta[0].value === String(SCHEMA_VERSION)) return { seeded: false };
  await seedSource();
  const hasCampaigns = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ops_campaigns`);
  if (Number(hasCampaigns[0].n) < 7) await seedOps();
  await query(`INSERT INTO app_meta (key, value) VALUES ('seeded',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [String(SCHEMA_VERSION)]);
  return { seeded: true };
}

type GlobalSeed = typeof globalThis & { __cgosReady?: Promise<unknown> };
/** Idempotent: creates tables and imports data on first use (local or production). */
export function ensureDb() {
  const g = globalThis as GlobalSeed;
  if (!g.__cgosReady) g.__cgosReady = migrateAndSeed().catch((e) => { g.__cgosReady = undefined; throw e; });
  return g.__cgosReady;
}

/** Dangerous: wipes operational edits and restores the seeded state. Source tables are untouched. */
export async function resetOps() {
  await exec(`TRUNCATE ops_audit_log, ops_ai_proposals, ops_notes, ops_tasks, ops_performance_entries, ops_target_versions, ops_campaigns, ops_team_members RESTART IDENTITY CASCADE`);
  await seedOps();
}
