import { NextResponse } from "next/server";
import { isValidDate } from "@/lib/metrics/time";
import type { MetricsParams } from "@/lib/data/types";

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      const out = await fn(...args);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      const err = e as Error & { status?: number };
      const status = err.status ?? 500;
      if (status === 500) console.error(err);
      return NextResponse.json({ error: err.message ?? "Unexpected error" }, { status });
    }
  };
}

export function metricsParamsFromSearch(sp: URLSearchParams, defaultAsOf: string): MetricsParams {
  const asOf = sp.get("asOf");
  const from = sp.get("from");
  const v = (k: string) => sp.get(k) || null;
  return {
    asOf: isValidDate(asOf) ? asOf : defaultAsOf,
    from: isValidDate(from) ? from : null,
    filters: { campaignId: v("campaignId"), channel: v("channel"), ownerId: v("ownerId"), audience: v("audience") },
    includeNonHistorical: sp.get("includeSimulated") !== "false",
  };
}
