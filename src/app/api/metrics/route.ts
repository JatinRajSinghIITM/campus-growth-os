import { handle, metricsParamsFromSearch } from "@/lib/http";
import { getMetrics, getDefaultAsOf } from "@/lib/metrics";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  return getMetrics(metricsParamsFromSearch(sp, await getDefaultAsOf()));
});
