import { handle } from "@/lib/http";
import { deleteTask, updateTask } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req: Request, ctx: Ctx) => updateTask(Number((await ctx.params).id), await req.json()));
export const DELETE = handle(async (_req: Request, ctx: Ctx) => deleteTask(Number((await ctx.params).id)));
