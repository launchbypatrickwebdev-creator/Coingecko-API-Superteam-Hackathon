import { createHash } from "node:crypto";
type Entry = { count: number; reset: number };
const buckets = new Map<string, Entry>();

function localLimit(key: string) {
  const now = Date.now();
  for (const [bucketKey, value] of buckets) if (value.reset <= now) buckets.delete(bucketKey);
  const configuredWindow = Number(process.env.RESEARCH_RATE_WINDOW_MS || 60_000);
  const configuredMax = Number(process.env.RESEARCH_RATE_LIMIT || 5);
  const windowMs = Number.isFinite(configuredWindow) ? Math.max(10_000, Math.min(configuredWindow, 3_600_000)) : 60_000;
  const max = Number.isFinite(configuredMax) ? Math.max(1, Math.min(configuredMax, 100)) : 5;
  const safeKey = key.slice(0, 180) || "unknown";
  const entry = buckets.get(safeKey);
  if (!entry || entry.reset <= now) {
    buckets.set(safeKey, { count: 1, reset: now + windowMs });
    if (buckets.size > 10_000) buckets.delete(buckets.keys().next().value!);
    return { allowed: true, retryAfter: 0, shared: false, mode: "process-local" as const };
  }
  if (entry.count >= max) return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.reset - now) / 1000)), shared: false, mode: "process-local" as const };
  entry.count += 1;
  return { allowed: true, retryAfter: 0, shared: false, mode: "process-local" as const };
}

export async function allowResearchRequest(key: string) {
  const rawWindow = Number(process.env.RESEARCH_RATE_WINDOW_MS || 60_000);
  const rawMax = Number(process.env.RESEARCH_RATE_LIMIT || 5);
  const windowMs = Number.isFinite(rawWindow) ? Math.max(10_000, Math.min(rawWindow, 3_600_000)) : 60_000;
  const max = Number.isFinite(rawMax) ? Math.max(1, Math.min(rawMax, 100)) : 5;
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!redisUrl || !redisToken) {
    if (process.env.RATE_LIMIT_REQUIRE_SHARED === "true") return { allowed: false, retryAfter: 60, shared: false, mode: "shared-store-required" as const };
    return localLimit(key);
  }
  const bucket = Math.floor(Date.now() / windowMs);
  const redisKey = `jasnyx:rate:${bucket}:${key.slice(0, 180) || "unknown"}`;
  const script = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; local ttl=redis.call('PTTL',KEYS[1]); return {n,ttl}";
  try {
    const response = await fetch(redisUrl.replace(/\/$/, ""), {
      method: "POST",
      headers: { authorization: `Bearer ${redisToken}`, "content-type": "application/json" },
      body: JSON.stringify(["EVAL", script, "1", redisKey, String(windowMs)]),
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    const payload = await response.json() as { result?: unknown; error?: string };
    if (!response.ok || payload.error) throw new Error(payload.error || `Redis HTTP ${response.status}`);
    const result = payload.result as unknown[];
    const count = Number(result?.[0]);
    const ttl = Number(result?.[1]);
    if (!Number.isFinite(count)) throw new Error("Redis rate-limit response was malformed.");
    return { allowed: count <= max, retryAfter: count <= max ? 0 : Math.max(1, Math.ceil((Number.isFinite(ttl) && ttl > 0 ? ttl : windowMs) / 1000)), shared: true, mode: "upstash-redis" as const };
  } catch {
    if (process.env.RATE_LIMIT_REQUIRE_SHARED === "true") return { allowed: false, retryAfter: 60, shared: false, mode: "shared-store-unavailable" as const };
    return { ...localLimit(key), mode: "process-local-fallback" as const };
  }
}

export async function allowApiRequest(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "unknown";
  const path = new URL(request.url).pathname;
  const ipResult = await allowResearchRequest(`${path}:ip:${ip}`);
  if (!ipResult.allowed) return ipResult;
  const apiCredential = request.headers.get("x-api-key") || request.headers.get("authorization");
  if (apiCredential) {
    const fingerprint = createHash("sha256").update(apiCredential).digest("hex").slice(0, 24);
    const keyResult = await allowResearchRequest(`${path}:credential:${fingerprint}`);
    if (!keyResult.allowed) return keyResult;
    return { ...keyResult, shared: ipResult.shared && keyResult.shared, mode: ipResult.mode === keyResult.mode ? ipResult.mode : "mixed" as const };
  }
  return ipResult;
}
