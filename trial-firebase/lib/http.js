const buckets = new Map();

export function clientIp(headers = {}) {
  const forwarded = headers["x-forwarded-for"] || headers["X-Forwarded-For"] || "";
  if (forwarded) return String(forwarded).split(",")[0].trim();
  return headers["client-ip"] || headers["x-nf-client-connection-ip"] || "unknown";
}

export function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const bucket = buckets.get(key) || [];
  const recent = bucket.filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);
  return true;
}

export function json(status, body, extraHeaders = {}) {
  return {
    statusCode: status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}
