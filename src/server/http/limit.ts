import "server-only";
import { RequestError } from "./request";
const globalState = globalThis as typeof globalThis & { travelLimits?: Map<string, { count: number; until: number }> };
export function limit(key: string, maximum = 30, period = 60000) {
  const now = Date.now(); const entries = globalState.travelLimits ??= new Map();
  if (entries.size > 10000) for (const [k, v] of entries) if (v.until <= now) entries.delete(k);
  const entry = entries.get(key);
  if (!entry || entry.until <= now) { entries.set(key, { count: 1, until: now + period }); return; }
  if (++entry.count > maximum) throw new RequestError("RATE_LIMITED", "操作过于频繁，请稍后再试。", 429);
}
