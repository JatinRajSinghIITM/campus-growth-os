import { handle } from "@/lib/http";
import { createTarget, listTargets } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async () => listTargets());
export const POST = handle(async (req: Request) => createTarget(await req.json()));
