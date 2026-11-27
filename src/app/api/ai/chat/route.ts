import { z } from "zod";
import { handle } from "@/lib/http";
import { geminiProvider, runAnalyst } from "@/lib/ai/orchestrator";
import { getDefaultAsOf } from "@/lib/metrics";
import { isValidDate } from "@/lib/metrics/time";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).min(1).max(40),
  asOf: z.string().optional(),
  filters: z.record(z.string(), z.string().nullable().optional()).optional(),
});
export const POST = handle(async (req: Request) => {
  const parsed = body.safeParse(await req.json());
  if (!parsed.success) return Response.json({ error: "Invalid chat request" }, { status: 400 });
  const { messages, asOf, filters } = parsed.data;
  const provider = geminiProvider();
  const defaultAsOf = isValidDate(asOf) ? asOf : await getDefaultAsOf();
  return runAnalyst(messages, { defaultAsOf, uiFilters: filters }, provider);
});
