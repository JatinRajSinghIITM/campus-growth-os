import { handle } from "@/lib/http";
import { listTeam } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async () => listTeam());
