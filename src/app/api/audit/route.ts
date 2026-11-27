import { handle } from "@/lib/http";
import { listAudit } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async () => listAudit(100));
