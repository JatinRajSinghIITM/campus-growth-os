import { handle } from "@/lib/http";
import { resetOps } from "@/lib/db/seed";
export const dynamic = "force-dynamic";
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  if (body?.confirm !== "RESET") return Response.json({ error: "Send {\"confirm\":\"RESET\"}" }, { status: 400 });
  await resetOps();
  return { ok: true, message: "Operational data restored to seeded state. Historical source data was not touched." };
});
