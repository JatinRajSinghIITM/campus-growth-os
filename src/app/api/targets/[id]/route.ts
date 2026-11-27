import { handle } from "@/lib/http";
import { deleteTarget } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
export const DELETE = handle(async (_req: Request, ctx: Ctx) => deleteTarget(Number((await ctx.params).id)));
