import { handle } from "@/lib/http";
import { getCampaignRow, updateCampaign, listTasks, listNotes, listEntries } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const [campaign, tasks, notes, entries] = await Promise.all([getCampaignRow(id), listTasks({ campaignId: id }), listNotes(id), listEntries(id)]);
  return { campaign, tasks, notes, entries };
});
export const PATCH = handle(async (req: Request, ctx: Ctx) => updateCampaign((await ctx.params).id, await req.json()));
