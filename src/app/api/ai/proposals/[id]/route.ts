import { z } from "zod";
import { handle } from "@/lib/http";
import { resolveProposal } from "@/lib/services/proposals";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const body = z.object({ decision: z.enum(["approve", "reject"]), edits: z.record(z.string(), z.unknown()).optional() });
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const p = body.safeParse(await req.json());
  if (!p.success) return Response.json({ error: "decision must be approve or reject" }, { status: 400 });
  return resolveProposal(Number((await ctx.params).id), p.data.decision, p.data.edits);
});
