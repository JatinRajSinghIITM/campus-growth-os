import { handle } from "@/lib/http";
import { createTask, listTasks } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  return listTasks({ campaignId: sp.get("campaignId"), status: sp.get("status"), ownerId: sp.get("ownerId") });
});
export const POST = handle(async (req: Request) => createTask(await req.json()));
