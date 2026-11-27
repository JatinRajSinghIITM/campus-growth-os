import { handle } from "@/lib/http";
import { loadOps, loadSource } from "@/lib/data/load";
import { DATA_DICTIONARY } from "@/lib/data/dictionary";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = handle(async () => {
  const [src, ops] = await Promise.all([loadSource(), loadOps()]);
  const uniq = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean) as string[])].sort();
  return {
    event: src.event,
    defaultAsOf: src.event.historyEnd,
    options: {
      campaigns: ops.campaigns.map((c) => ({ id: c.id, name: c.name })),
      channels: uniq(ops.campaigns.map((c) => c.channel)),
      owners: ops.team.map((t) => ({ id: t.id, name: t.name })),
      audiences: uniq(ops.campaigns.map((c) => c.targetAudience)),
    },
    importAudit: src.audit,
    counts: { people: src.people.length, interactions: src.interactions.length, registrations: src.registrations.length, history: src.history.length, checkins: src.checkins.length, daily: src.daily.length },
    dictionary: DATA_DICTIONARY,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    aiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    database: process.env.DATABASE_URL || process.env.POSTGRES_URL ? "postgres" : "pglite (local embedded)",
  };
});
