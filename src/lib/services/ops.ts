/**
 * Operational write services. The UI routes and the AI "approved action" executor both call
 * these functions, so validation and audit logging are identical for humans and the AI.
 */
import { z } from "zod";
import { query } from "@/lib/db/client";
import { ensureDb } from "@/lib/db/seed";

const d = (c: string) => `to_char(${c},'YYYY-MM-DD')`;
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const money = z.coerce.number().int().min(0).max(100_000_000);

export class ValidationError extends Error { status = 400; }
export class NotFoundError extends Error { status = 404; }

export async function audit(actor: string, action: string, entity: string, entityId: string | null, before: unknown, after: unknown) {
  await query(`INSERT INTO ops_audit_log (actor, action, entity, entity_id, before, after) VALUES ($1,$2,$3,$4,$5,$6)`,
    [actor, action, entity, entityId, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after)]);
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new ValidationError(r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  return r.data;
}

// ---------------- team ----------------
export async function listTeam() {
  await ensureDb();
  return query<{ id: string; name: string; role: string | null }>(`SELECT id, name, role FROM ops_team_members ORDER BY id`);
}
async function assertMember(id: string | null | undefined) {
  if (!id) return;
  const r = await query(`SELECT 1 FROM ops_team_members WHERE id=$1`, [id]);
  if (!r.length) throw new ValidationError(`Unknown team member id ${id}`);
}
async function assertCampaign(id: string | null | undefined) {
  if (!id) return;
  const r = await query(`SELECT 1 FROM ops_campaigns WHERE id=$1`, [id]);
  if (!r.length) throw new ValidationError(`Unknown campaign id ${id}`);
}

// ---------------- campaigns ----------------
export const CAMPAIGN_STATUSES = ["planned", "active", "paused", "completed", "cancelled"] as const;
const campaignFields = {
  name: z.string().trim().min(2).max(120),
  channel: z.string().trim().min(2).max(60),
  targetAudience: z.string().trim().max(300).nullable().optional(),
  objective: z.string().trim().max(500).nullable().optional(),
  ownerId: z.string().nullable().optional(),
  status: z.enum(CAMPAIGN_STATUSES),
  budgetInr: money.nullable().optional(),
  startDate: dateStr.nullable().optional(),
  endDate: dateStr.nullable().optional(),
  targetCpaInr: money.nullable().optional(),
  minShowRate: z.coerce.number().min(0).max(1).nullable().optional(),
};
const createCampaignSchema = z.object({ ...campaignFields, status: campaignFields.status.default("planned") });
const updateCampaignSchema = z.object(campaignFields).partial();
const colMap: Record<string, string> = { name: "name", channel: "channel", targetAudience: "target_audience", objective: "objective", ownerId: "owner_id", status: "status", budgetInr: "budget_inr", startDate: "start_date", endDate: "end_date", targetCpaInr: "target_cpa_inr", minShowRate: "min_show_rate" };

export async function getCampaignRow(id: string) {
  const r = await query(`SELECT id, name, channel, target_audience, objective, owner_id, status, budget_inr, budget_origin, ${d("start_date")} start_date, ${d("end_date")} end_date, target_cpa_inr, min_show_rate::float8 min_show_rate, data_origin FROM ops_campaigns WHERE id=$1`, [id]);
  if (!r.length) throw new NotFoundError(`Campaign ${id} not found`);
  return r[0];
}

export async function createCampaign(input: unknown, actor = "user") {
  await ensureDb();
  const v = parse(createCampaignSchema, input);
  await assertMember(v.ownerId);
  if (v.startDate && v.endDate && v.endDate < v.startDate) throw new ValidationError("endDate is before startDate");
  const [{ n }] = await query<{ n: number }>(`SELECT COALESCE(MAX(NULLIF(regexp_replace(id,'\\D','','g'),'')::int),0)+1 AS n FROM ops_campaigns`);
  const id = `C${String(n).padStart(2, "0")}`;
  await query(`INSERT INTO ops_campaigns (id, name, channel, target_audience, objective, owner_id, status, budget_inr, budget_origin, start_date, end_date, target_cpa_inr, min_show_rate, data_origin)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'simulated')`,
    [id, v.name, v.channel, v.targetAudience ?? null, v.objective ?? null, v.ownerId ?? null, v.status, v.budgetInr ?? null, v.budgetInr != null ? "user" : null, v.startDate ?? null, v.endDate ?? null, v.targetCpaInr ?? 150, v.minShowRate ?? 0.7]);
  const row = await getCampaignRow(id);
  await audit(actor, "create", "campaign", id, null, row);
  return row;
}

export async function updateCampaign(id: string, input: unknown, actor = "user") {
  await ensureDb();
  const before = await getCampaignRow(id);
  const v = parse(updateCampaignSchema, input);
  if ("ownerId" in v) await assertMember(v.ownerId);
  const sets: string[] = []; const params: unknown[] = [];
  for (const [k, val] of Object.entries(v)) { if (val === undefined) continue; params.push(val); sets.push(`${colMap[k]}=$${params.length}`); }
  if ("budgetInr" in v) { sets.push(`budget_origin='user'`); }
  if (!sets.length) return before;
  params.push(id);
  await query(`UPDATE ops_campaigns SET ${sets.join(", ")}, updated_at=now() WHERE id=$${params.length}`, params);
  const after = await getCampaignRow(id);
  if (after.end_date && after.start_date && String(after.end_date) < String(after.start_date)) {
    await query(`UPDATE ops_campaigns SET start_date=$1, end_date=$2 WHERE id=$3`, [before.start_date, before.end_date, id]);
    throw new ValidationError("endDate is before startDate");
  }
  await audit(actor, "update", "campaign", id, before, after);
  return after;
}

// ---------------- tasks ----------------
export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const taskFields = {
  campaignId: z.string().nullable().optional(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  ownerId: z.string().nullable().optional(),
  dueDate: dateStr.nullable().optional(),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(PRIORITIES),
  progress: z.coerce.number().int().min(0).max(100),
};
const createTaskSchema = z.object({ ...taskFields, status: taskFields.status.default("todo"), priority: taskFields.priority.default("medium"), progress: taskFields.progress.default(0) });
const updateTaskSchema = z.object(taskFields).partial();

const TASK_SELECT = `SELECT t.id, t.campaign_id, c.name campaign_name, t.title, t.description, t.owner_id, m.name owner_name, ${d("t.due_date")} due_date, t.status, t.priority, t.progress,
  t.created_by, t.proposal_id, t.data_origin, t.created_at, t.updated_at, t.completed_at
  FROM ops_tasks t LEFT JOIN ops_campaigns c ON c.id=t.campaign_id LEFT JOIN ops_team_members m ON m.id=t.owner_id`;

export async function listTasks(f: { campaignId?: string | null; status?: string | null; ownerId?: string | null } = {}) {
  await ensureDb();
  const w: string[] = []; const p: unknown[] = [];
  if (f.campaignId) { p.push(f.campaignId); w.push(`t.campaign_id=$${p.length}`); }
  if (f.status) { p.push(f.status); w.push(`t.status=$${p.length}`); }
  if (f.ownerId) { p.push(f.ownerId); w.push(`t.owner_id=$${p.length}`); }
  return query(`${TASK_SELECT} ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY CASE t.status WHEN 'done' THEN 1 ELSE 0 END, t.due_date NULLS LAST, t.id`, p);
}
export async function getTask(id: number) {
  const r = await query(`${TASK_SELECT} WHERE t.id=$1`, [id]);
  if (!r.length) throw new NotFoundError(`Task ${id} not found`);
  return r[0];
}
export async function createTask(input: unknown, actor = "user", meta: { createdBy?: string; proposalId?: number } = {}) {
  await ensureDb();
  const v = parse(createTaskSchema, input);
  await assertMember(v.ownerId); await assertCampaign(v.campaignId);
  const progress = v.status === "done" ? 100 : v.progress;
  const [row] = await query<{ id: number }>(`INSERT INTO ops_tasks (campaign_id, title, description, owner_id, due_date, status, priority, progress, created_by, proposal_id, data_origin, completed_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'user',$11) RETURNING id`,
    [v.campaignId ?? null, v.title, v.description ?? null, v.ownerId ?? null, v.dueDate ?? null, v.status, v.priority, progress, meta.createdBy ?? "user", meta.proposalId ?? null, v.status === "done" ? new Date().toISOString() : null]);
  const task = await getTask(Number(row.id));
  await audit(actor, "create", "task", String(row.id), null, task);
  return task;
}
export async function updateTask(id: number, input: unknown, actor = "user") {
  await ensureDb();
  const before = await getTask(id);
  const v = parse(updateTaskSchema, input);
  if ("ownerId" in v) await assertMember(v.ownerId);
  if ("campaignId" in v) await assertCampaign(v.campaignId);
  const map: Record<string, string> = { campaignId: "campaign_id", title: "title", description: "description", ownerId: "owner_id", dueDate: "due_date", status: "status", priority: "priority", progress: "progress" };
  const sets: string[] = []; const p: unknown[] = [];
  for (const [k, val] of Object.entries(v)) { if (val === undefined) continue; p.push(val); sets.push(`${map[k]}=$${p.length}`); }
  if (v.status === "done") { sets.push(`completed_at=now()`, `progress=100`); }
  else if (v.status) sets.push(`completed_at=NULL`);
  if (!sets.length) return before;
  p.push(id);
  await query(`UPDATE ops_tasks SET ${sets.join(", ")}, updated_at=now() WHERE id=$${p.length}`, p);
  const after = await getTask(id);
  await audit(actor, "update", "task", String(id), before, after);
  return after;
}
export async function deleteTask(id: number, actor = "user") {
  const before = await getTask(id);
  await query(`DELETE FROM ops_tasks WHERE id=$1`, [id]);
  await audit(actor, "delete", "task", String(id), before, null);
}

// ---------------- notes & action items ----------------
const noteSchema = z.object({ campaignId: z.string().nullable().optional(), kind: z.enum(["note", "action_item"]).default("note"), body: z.string().trim().min(2).max(2000), ownerId: z.string().nullable().optional(), dueDate: dateStr.nullable().optional() });
export async function listNotes(campaignId?: string | null) {
  await ensureDb();
  return query(`SELECT n.id, n.campaign_id, n.kind, n.body, n.done, n.owner_id, m.name owner_name, ${d("n.due_date")} due_date, n.data_origin, n.created_at FROM ops_notes n LEFT JOIN ops_team_members m ON m.id=n.owner_id ${campaignId ? "WHERE n.campaign_id=$1" : ""} ORDER BY n.created_at DESC`, campaignId ? [campaignId] : []);
}
export async function createNote(input: unknown, actor = "user") {
  await ensureDb();
  const v = parse(noteSchema, input);
  await assertCampaign(v.campaignId); await assertMember(v.ownerId);
  const [r] = await query<{ id: number }>(`INSERT INTO ops_notes (campaign_id, kind, body, owner_id, due_date) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [v.campaignId ?? null, v.kind, v.body, v.ownerId ?? null, v.dueDate ?? null]);
  await audit(actor, "create", "note", String(r.id), null, v);
  return { id: Number(r.id), ...v };
}
export async function updateNote(id: number, input: unknown, actor = "user") {
  const v = parse(z.object({ done: z.boolean().optional(), body: z.string().trim().min(2).max(2000).optional() }), input);
  const before = (await query(`SELECT * FROM ops_notes WHERE id=$1`, [id]))[0];
  if (!before) throw new NotFoundError(`Note ${id} not found`);
  await query(`UPDATE ops_notes SET done=COALESCE($1,done), body=COALESCE($2,body) WHERE id=$3`, [v.done ?? null, v.body ?? null, id]);
  await audit(actor, "update", "note", String(id), before, v);
  return { id, ...v };
}
export async function deleteNote(id: number, actor = "user") {
  await query(`DELETE FROM ops_notes WHERE id=$1`, [id]);
  await audit(actor, "delete", "note", String(id), null, null);
}

// ---------------- performance entries (non-historical) ----------------
const entrySchema = z.object({
  campaignId: z.string(), entryDate: dateStr, spendInr: z.coerce.number().int().min(-10_000_000).max(10_000_000).default(0),
  impressions: z.coerce.number().int().min(0).default(0), clicks: z.coerce.number().int().min(0).default(0), sessions: z.coerce.number().int().min(0).default(0),
  registrationStarts: z.coerce.number().int().min(0).default(0), identifiedPeople: z.coerce.number().int().min(0).default(0),
  registrations: z.coerce.number().int().min(0).default(0), confirmed: z.coerce.number().int().min(0).default(0), attendees: z.coerce.number().int().min(0).default(0),
  note: z.string().max(500).nullable().optional(), origin: z.enum(["user", "simulated"]).default("user"),
});
export async function listEntries(campaignId?: string | null) {
  await ensureDb();
  return query(`SELECT id, campaign_id, ${d("entry_date")} entry_date, spend_inr, impressions, clicks, sessions, registration_starts, identified_people, registrations, confirmed, attendees, note, data_origin, created_at FROM ops_performance_entries ${campaignId ? "WHERE campaign_id=$1" : ""} ORDER BY entry_date DESC, id DESC`, campaignId ? [campaignId] : []);
}
export async function createEntry(input: unknown, actor = "user") {
  await ensureDb();
  const v = parse(entrySchema, input);
  await assertCampaign(v.campaignId);
  if (v.confirmed > v.registrations) throw new ValidationError("confirmed cannot exceed registrations in one entry");
  const [r] = await query<{ id: number }>(`INSERT INTO ops_performance_entries (campaign_id, entry_date, spend_inr, impressions, clicks, sessions, registration_starts, identified_people, registrations, confirmed, attendees, note, data_origin)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [v.campaignId, v.entryDate, v.spendInr, v.impressions, v.clicks, v.sessions, v.registrationStarts, v.identifiedPeople, v.registrations, v.confirmed, v.attendees, v.note ?? null, v.origin]);
  await audit(actor, "create", "performance_entry", String(r.id), null, v);
  return { id: Number(r.id), ...v };
}
export async function deleteEntry(id: number, actor = "user") {
  const before = (await query(`SELECT * FROM ops_performance_entries WHERE id=$1`, [id]))[0];
  if (!before) throw new NotFoundError(`Entry ${id} not found`);
  await query(`DELETE FROM ops_performance_entries WHERE id=$1`, [id]);
  await audit(actor, "delete", "performance_entry", String(id), before, null);
}

// ---------------- targets ----------------
const targetSchema = z.object({ label: z.string().trim().min(2).max(120), effectiveAt: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/), identifiedPeopleGoal: money, registrationGoal: money, visitorsGoal: money, budgetInr: money });
export async function listTargets() {
  await ensureDb();
  return query(`SELECT id, label, to_char(effective_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD"T"HH24:MI') effective_at, identified_people_goal, registration_goal, visitors_goal, budget_inr, data_origin FROM ops_target_versions ORDER BY effective_at, id`);
}
export async function createTarget(input: unknown, actor = "user") {
  await ensureDb();
  const v = parse(targetSchema, input);
  const ts = v.effectiveAt.length === 10 ? `${v.effectiveAt}T00:00:00+05:30` : `${v.effectiveAt}:00+05:30`;
  const [r] = await query<{ id: number }>(`INSERT INTO ops_target_versions (label, effective_at, identified_people_goal, registration_goal, visitors_goal, budget_inr, data_origin) VALUES ($1,$2,$3,$4,$5,$6,'user') RETURNING id`,
    [v.label, ts, v.identifiedPeopleGoal, v.registrationGoal, v.visitorsGoal, v.budgetInr]);
  await audit(actor, "create", "target_version", String(r.id), null, v);
  return { id: Number(r.id), ...v };
}
export async function deleteTarget(id: number, actor = "user") {
  const before = (await query(`SELECT * FROM ops_target_versions WHERE id=$1`, [id]))[0];
  if (!before) throw new NotFoundError(`Target ${id} not found`);
  if (before.data_origin === "historical") throw new ValidationError("Historical target versions cannot be deleted; add a new version instead.");
  await query(`DELETE FROM ops_target_versions WHERE id=$1`, [id]);
  await audit(actor, "delete", "target_version", String(id), before, null);
}

export async function listAudit(limit = 50) {
  await ensureDb();
  return query(`SELECT id, actor, action, entity, entity_id, before, after, created_at FROM ops_audit_log ORDER BY id DESC LIMIT $1`, [limit]);
}
