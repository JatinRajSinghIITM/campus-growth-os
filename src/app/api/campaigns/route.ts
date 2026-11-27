import { handle } from "@/lib/http";
import { loadOps } from "@/lib/data/load";
import { createCampaign } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async () => (await loadOps()).campaigns);
export const POST = handle(async (req: Request) => createCampaign(await req.json()));
