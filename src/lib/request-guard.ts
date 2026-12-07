type Entry = { count: number; reset: number };
const buckets = new Map<string, Entry>();
export function allowResearchRequest(key: string) {
  const now = Date.now();
  for (const [bucketKey, value] of buckets) if (value.reset <= now) buckets.delete(bucketKey);
  const configuredWindow = Number(process.env.RESEARCH_RATE_WINDOW_MS || 60_000);
  const configuredMax = Number(process.env.RESEARCH_RATE_LIMIT || 5);
  const windowMs = Number.isFinite(configuredWindow) ? Math.max(10_000, Math.min(configuredWindow, 3_600_000)) : 60_000;
  const max = Number.isFinite(configuredMax) ? Math.max(1, Math.min(configuredMax, 100)) : 5;
  const safeKey = key.slice(0, 96) || "unknown";
  const entry = buckets.get(safeKey);
  if (!entry || entry.reset <= now) {
    buckets.set(safeKey, { count: 1, reset: now + windowMs });
    if (buckets.size > 10_000) buckets.delete(buckets.keys().next().value!);
    return { allowed: true, retryAfter: 0 };
  }
  if (entry.count >= max) return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.reset - now) / 1000)) };
  entry.count += 1;
  return { allowed: true, retryAfter: 0 };
}

export function allowApiRequest(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  return allowResearchRequest(ip);
}
