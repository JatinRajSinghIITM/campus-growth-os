/**
 * End-to-end workflow test with a scripted model provider (no network).
 * Proves: tools read live DB state, proposals don't write until approved, approved actions
 * persist via the same services as the UI, and answers change after data changes.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { runAnalyst, type ModelProvider, type Content } from "@/lib/ai/orchestrator";
import { executeTool } from "@/lib/ai/tools";
import { resolveProposal } from "@/lib/services/proposals";
import { listTasks, updateCampaign, createEntry, createTarget, createTask, updateTask, createCampaign, ValidationError } from "@/lib/services/ops";
import { getMetrics } from "@/lib/metrics";
import { loadSource } from "@/lib/data/load";

/** A fake model: each step inspects the conversation and returns the next scripted reply. */
function scripted(steps: ((contents: Content[]) => Content)[]): ModelProvider {
  let i = 0;
  return { name: "scripted", async generate(req) { const f = steps[Math.min(i++, steps.length - 1)]; return f(req.contents); } };
}
const call = (name: string, args: Record<string, unknown> = {}): Content => ({ role: "model", parts: [{ functionCall: { name, args } }] });
const lastToolResult = (contents: Content[]) => {
  const last = contents[contents.length - 1];
  return (last.parts[0].functionResponse!.response as { result?: unknown; error?: string });
};
const ctx = { defaultAsOf: "2025-04-20" };

describe("insight-to-action workflow", () => {
  beforeAll(async () => { await loadSource(); });

  it("diagnoses Paid Social from live data, proposes a task, and only writes after approval", async () => {
    let seenCpa: number | null = null;
    const provider = scripted([
      () => call("get_campaign_performance", { campaign_ids: ["C02"] }),
      (c) => {
        const r = lastToolResult(c).result as { campaigns: { cost_per_verified_attendee_inr: number }[] };
        seenCpa = r.campaigns[0].cost_per_verified_attendee_inr;
        return call("propose_task", { campaign_id: "C02", title: "Test 30% Paid Social budget cut and reallocate to College Partnerships", owner_id: "T04", due_date: "2025-05-05", priority: "high", rationale: `Cost per verified attendee ₹${seenCpa}` });
      },
      (c) => ({ role: "model", parts: [{ text: `Paid Social costs ₹${seenCpa} per verified attendee. Proposal ${(lastToolResult(c).result as { proposalId: number }).proposalId} is ready for approval.` }] }),
    ]);
    const before = (await listTasks()).length;
    const out = await runAnalyst([{ role: "user", content: "Why is Paid Social underperforming? Create a task to fix it." }], ctx, provider);
    expect(seenCpa).toBe(273.5);
    expect(out.toolCalls.map((t) => t.name)).toEqual(["get_campaign_performance", "propose_task"]);
    expect(out.proposals).toHaveLength(1);
    expect((await listTasks()).length).toBe(before); // nothing written yet

    const pid = (out.proposals[0] as { proposalId: number }).proposalId;
    const res = await resolveProposal(pid, "approve");
    expect(res.status).toBe("approved");
    const tasks = await listTasks({ campaignId: "C02" });
    const t = tasks.find((x) => x.proposal_id === pid)!;
    expect(t).toBeTruthy();
    expect(t.created_by).toBe("ai_analyst");
    expect(t.owner_id).toBe("T04");
    expect(t.due_date).toBe("2025-05-05");
    await expect(resolveProposal(pid, "approve")).rejects.toThrow(/already approved/);
  });

  it("rejects proposals with unknown owners before they reach the user", async () => {
    const r = await executeTool("propose_task", { title: "Do something", owner_id: "T99", due_date: "2025-05-01", rationale: "x" }, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Unknown owner/);
  });

  it("recalculates after a budget change and after a new spend entry", async () => {
    const m0 = await getMetrics({ asOf: "2025-04-20" });
    const c02 = m0.campaigns.find((c) => c.campaignId === "C02")!;
    await updateCampaign("C02", { budgetInr: 60000 });
    const m1 = await getMetrics({ asOf: "2025-04-20" });
    const c02b = m1.campaigns.find((c) => c.campaignId === "C02")!;
    expect(c02b.budget).toBe(60000);
    expect(c02b.budgetRemaining).toBe(60000 - 93000);
    expect(m1.kpis.allocatedAcrossCampaigns).toBe(m0.kpis.allocatedAcrossCampaigns - (c02.budget! - 60000));

    const r0 = await executeTool("get_overview", {}, ctx);
    const cpa0 = (r0 as { data: { kpis: { cost_per_verified_attendee_inr_blended: number } } }).data.kpis.cost_per_verified_attendee_inr_blended;
    await createEntry({ campaignId: "C02", entryDate: "2025-04-19", spendInr: 20000, note: "test spend", origin: "simulated" });
    const r1 = await executeTool("get_overview", {}, ctx);
    const d1 = (r1 as { data: { kpis: { cost_per_verified_attendee_inr_blended: number; cumulative_spend_inr: number }; non_historical_data_included: { entries: number } } }).data;
    expect(d1.kpis.cumulative_spend_inr).toBe(294000);
    expect(d1.kpis.cost_per_verified_attendee_inr_blended).toBeGreaterThan(cpa0);
    expect(d1.kpis.cost_per_verified_attendee_inr_blended).toBe(Math.round((294000 / 2050) * 10) / 10);
    expect(d1.non_historical_data_included.entries).toBe(1);
    const hist = await getMetrics({ asOf: "2025-04-20", includeNonHistorical: false });
    expect(hist.kpis.spend).toBe(274000); // historical view unaffected
  });

  it("uses user-created target versions from their effective date", async () => {
    await createTarget({ label: "Stretch test", effectiveAt: "2025-04-01", identifiedPeopleGoal: 4000, registrationGoal: 3500, visitorsGoal: 2600, budgetInr: 320000 });
    const m = await getMetrics({ asOf: "2025-04-20" });
    expect(m.targetPace?.target.label).toBe("Stretch test");
    expect(m.targetPace?.visitors.goal).toBe(2600);
    const before = await getMetrics({ asOf: "2025-03-31" });
    expect(before.targetPace?.target.label).toBe("Attendee revised plan");
  });

  it("answers unavailable-data questions from the data dictionary", async () => {
    const r = await executeTool("get_data_dictionary", {}, ctx);
    expect(JSON.stringify(r)).toMatch(/Demographics/);
  });

  it("validates task and campaign inputs", async () => {
    await expect(createTask({ title: "x" })).rejects.toBeInstanceOf(ValidationError);
    const t = await createTask({ title: "Valid task", ownerId: "T03", dueDate: "2025-05-01" });
    const done = await updateTask(Number(t.id), { status: "done" });
    expect(done.progress).toBe(100);
    expect(done.completed_at).toBeTruthy();
    const c = await createCampaign({ name: "Bengaluru Club Passes", channel: "college_partners", ownerId: "T03", budgetInr: 50000 });
    expect(c.id).toBe("C08");
    expect(c.data_origin).toBe("simulated");
    await expect(updateCampaign("C08", { startDate: "2025-05-10", endDate: "2025-05-01" })).rejects.toThrow(/before/);
  });

  it("handles unknown tools and bad arguments gracefully", async () => {
    expect((await executeTool("drop_tables", {}, ctx)).ok).toBe(false);
    expect((await executeTool("get_overview", { as_of: "April" }, ctx)).ok).toBe(false);
  });
});

describe("seeding", () => {
  it("is idempotent (safe if two instances seed concurrently)", async () => {
    const { seedOps } = await import("@/lib/db/seed");
    const { query } = await import("@/lib/db/client");
    const before = await query<{ n: number }>(`SELECT (SELECT COUNT(*) FROM ops_campaigns)::int + (SELECT COUNT(*) FROM ops_target_versions WHERE data_origin='historical')::int AS n`);
    await seedOps();
    const after = await query<{ n: number }>(`SELECT (SELECT COUNT(*) FROM ops_campaigns)::int + (SELECT COUNT(*) FROM ops_target_versions WHERE data_origin='historical')::int AS n`);
    expect(after[0].n).toBe(before[0].n);
    const t = await createTask({ title: "After reseed", ownerId: "T03" });
    expect(Number(t.id)).toBeGreaterThan(5);
  });
});

describe("live snapshot in the analyst prompt", () => {
  it("contains current campaign metrics and reflects edits immediately", async () => {
    const { buildSnapshot } = await import("@/lib/ai/orchestrator");
    const s1 = await buildSnapshot("2025-04-20");
    expect(s1).toMatch(/C02 \| Paid Social \| T04\/Arjun Verma/);
    expect(s1).toMatch(/verified unique external attendees 2050/);
    await updateCampaign("C04", { budgetInr: 77777 });
    const s2 = await buildSnapshot("2025-04-20");
    expect(s2).toMatch(/C04 \| College Partnerships \| [^|]+\| [^|]+\| 77777/);
  });
  it("returns pending proposals even if the model times out afterwards", async () => {
    let n = 0;
    const provider: ModelProvider = { name: "flaky", async generate() { if (n++ === 0) return call("propose_task", { campaign_id: "C02", title: "Test budget shift", owner_id: "T04", due_date: "2026-12-05", rationale: "r" }); throw new Error("Time budget exhausted"); } };
    const out = await runAnalyst([{ role: "user", content: "create a task" }], ctx, provider);
    expect(out.proposals).toHaveLength(1);
    expect(out.answer).toMatch(/Approve & save/);
  });
});
