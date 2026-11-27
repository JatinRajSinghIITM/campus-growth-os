import { handle } from "@/lib/http";
import { createEntry, listEntries } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async (req: Request) => listEntries(new URL(req.url).searchParams.get("campaignId")));
export const POST = handle(async (req: Request) => createEntry(await req.json()));
