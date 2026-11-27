/** All snapshot logic is in Asia/Kolkata (UTC+05:30, no DST). */
export const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const DAY = 86400000;

/** Epoch ms of the END of the given IST day (exclusive upper bound = start of next day). */
export function endOfDayExclusive(date: string): number {
  return Date.parse(`${date}T00:00:00+05:30`) + DAY;
}
export function startOfDay(date: string): number {
  return Date.parse(`${date}T00:00:00+05:30`);
}
export function istDate(ts: number): string {
  return new Date(ts + IST_OFFSET_MS).toISOString().slice(0, 10);
}
export function istHour(ts: number): number {
  return new Date(ts + IST_OFFSET_MS).getUTCHours();
}
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}
/** ISO week start (Monday) for a YYYY-MM-DD date. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}
export function isValidDate(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}
