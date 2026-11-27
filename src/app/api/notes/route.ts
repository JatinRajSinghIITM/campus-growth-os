import { handle } from "@/lib/http";
import { createNote, listNotes } from "@/lib/services/ops";
export const dynamic = "force-dynamic";
export const GET = handle(async (req: Request) => listNotes(new URL(req.url).searchParams.get("campaignId")));
export const POST = handle(async (req: Request) => createNote(await req.json()));
