import { handle } from "@/lib/http";
import { deleteNote, updateNote } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req: Request, ctx: Ctx) => updateNote(Number((await ctx.params).id), await req.json()));
export const DELETE = handle(async (_req: Request, ctx: Ctx) => deleteNote(Number((await ctx.params).id)));
