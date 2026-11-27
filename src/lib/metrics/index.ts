import { loadOps, loadSource } from "@/lib/data/load";
import type { MetricsParams } from "@/lib/data/types";
import { computeMetrics } from "./engine";

/** Load current DB state and compute metrics. Used by the dashboard API and by AI tools. */
export async function getMetrics(params: MetricsParams) {
  const [src, ops] = await Promise.all([loadSource(), loadOps()]);
  return computeMetrics(src, ops, params);
}
export async function getDefaultAsOf() {
  const src = await loadSource();
  return src.event.historyEnd;
}
