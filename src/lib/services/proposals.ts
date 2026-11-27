/**
 * AI action proposals. The AI can only CREATE a pending proposal (validated up-front).
 * Nothing changes in the operational data until a human approves it in the UI.
 */
import { z } from "zod";
import { query } from "@/lib/db/client";
import { ensureDb } from "@/lib/db/seed";
import { createTask, updateCampaign, ValidationError, NotFoundError, PRIORITIES, CAMPAIGN_STATUSES } from "./ops";

const taskPayload = z.object({
  campaignId: z.string().nullable().optional(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional(),
  ownerId: z.string(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  priority: z.enum(PRIORITIES).default("medium"),
});
const campaignPayload = z.object({
  campaignId: z.string(),
  changes: z.object({
    budgetInr: z.coerce.number().int().min(0).max(100_000_000).optional(),
    status: z.enum(CAMPAIGN_STATUSES).optional(),
    ownerId: z.string().optional(),
    targetCpaInr: z.coerce.number().int().min(1).max(100000).optional(),
    minShowRate: z.coerce.number().min(0).max(1).optional(),
  }).refine((c) => Object.keys(c).length > 0, "At least one change is required"),
});

export type ProposalKind = "create_task" | "update_campaign";

async function exists(table: string, id: string) {
  return (await query(`SELECT 1 FROM ${table} WHERE id=$1`, [id])).length > 0;
}

export async function createProposal(kind: ProposalKind, payload: unknown, rationale: string, evidence?: string) {
  await ensureDb();
  let clean: unknown; let summary: string;
  if (kind === "create_task") {
    const r = taskPayload.safeParse(payload);
    if (!r.success) throw new ValidationError(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    if (!(await exists("ops_team_members", r.data.ownerId))) throw new ValidationError(`Unknown owner id ${r.data.ownerId}. Call list_team_members.`);
    if (r.data.campaignId && !(await exists("ops_campaigns", r.data.campaignId))) throw new ValidationError(`Unknown campaign id ${r.data.campaignId}.`);
    clean = r.data; summary = `Create task "${r.data.title}" for ${r.data.ownerId}, due ${r.data.dueDate}`;
  } else if (kind === "update_campaign") {
    const r = campaignPayload.safeParse(payload);
    if (!r.success) throw new ValidationError(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    if (!(await exists("ops_campaigns", r.data.campaignId))) throw new ValidationError(`Unknown campaign id ${r.data.campaignId}.`);
    if (r.data.changes.ownerId && !(await exists("ops_team_members", r.data.changes.ownerId))) throw new ValidationError(`Unknown owner id ${r.data.changes.ownerId}.`);
    clean = r.data; summary = `Update campaign ${r.data.campaignId}: ${Object.entries(r.data.changes).map(([k, v]) => `${k} → ${v}`).join(", ")}`;
  } else throw new ValidationError(`Unsupported proposal kind ${kind}`);
  const [row] = await query<{ id: number }>(`INSERT INTO ops_ai_proposals (kind, payload, rationale) VALUES ($1,$2,$3) RETURNING id`,
    [kind, JSON.stringify({ ...(clean as object), evidence: evidence ?? null }), rationale]);
  return { proposalId: Number(row.id), kind, summary, status: "pending", payload: clean, rationale, evidence: evidence ?? null };
}

export async function getProposal(id: number) {
  const r = await query<{ id: number; kind: ProposalKind; payload: Record<string, unknown>; rationale: string; status: string; result: unknown }>(
    `SELECT id, kind, payload, rationale, status, result FROM ops_ai_proposals WHERE id=$1`, [id]);
  if (!r.length) throw new NotFoundError(`Proposal ${id} not found`);
  const p = r[0];
  return { ...p, payload: typeof p.payload === "string" ? JSON.parse(p.payload) : p.payload };
}

export async function resolveProposal(id: number, decision: "approve" | "reject", edits?: Record<string, unknown>) {
  await ensureDb();
  const p = await getProposal(id);
  if (p.status !== "pending") throw new ValidationError(`Proposal ${id} is already ${p.status}`);
  if (decision === "reject") {
    await query(`UPDATE ops_ai_proposals SET status='rejected', resolved_at=now() WHERE id=$1`, [id]);
    return { proposalId: id, status: "rejected" };
  }
  const actor = `user (approved AI proposal #${id})`;
  const payload = { ...p.payload, ...(edits ?? {}) } as Record<string, unknown>;
  let result: unknown;
  if (p.kind === "create_task") {
    result = await createTask({ campaignId: payload.campaignId ?? null, title: payload.title, description: payload.description ?? null, ownerId: payload.ownerId, dueDate: payload.dueDate, priority: payload.priority ?? "medium", status: "todo" }, actor, { createdBy: "ai_analyst", proposalId: id });
  } else {
    result = await updateCampaign(String(payload.campaignId), payload.changes, actor);
  }
  await query(`UPDATE ops_ai_proposals SET status='approved', resolved_at=now(), result=$2 WHERE id=$1`, [id, JSON.stringify(result)]);
  return { proposalId: id, status: "approved", result };
}
