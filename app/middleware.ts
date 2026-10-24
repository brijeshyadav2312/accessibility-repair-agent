import { NextRequest, NextResponse } from "next/server";

/**
 * Simple in-process sliding-window rate limiter.
 *
 * This is intentionally lightweight — no Redis dependency — and is appropriate
 * for a local/single-process deployment. For multi-instance production use,
 * replace with a Redis-backed implementation (e.g. Upstash Ratelimit).
 *
 * Limits:
 *  - POST /api/scans → 10 requests per IP per 60 s
 *  - GET  /api/scans/[id]/events → 30 per IP per 60 s
 *  - Legacy POST /api/scan → blocked entirely (returns 410 Gone)
 */

// ---------------------------------------------------------------------------
// In-memory store
// ---------------------------------------------------------------------------
interface Window {
  count: number;
  resetAt: number;
}

const store = new Map<string, Window>();

// Clean up expired entries every 2 minutes to prevent unbounded memory growth
const CLEANUP_INTERVAL_MS = 2 * 60 * 1000;
let lastCleanup = Date.now();

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;
  for (const [key, win] of store.entries()) {
    if (win.resetAt < now) store.delete(key);
  }
}

function check(key: string, limit: number, windowMs: number): boolean {
  cleanup();
  const now = Date.now();
  const win = store.get(key);

  if (!win || win.resetAt < now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return true; // allowed
  }

  if (win.count >= limit) return false; // rate-limited

  win.count += 1;
  return true;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function getIp(request: NextRequest): string {
  // Prefer forwarded header (set by proxies), fall back to socket address.
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? "unknown";
  return request.headers.get("x-real-ip") ?? "unknown";
}

function rateLimitedResponse(retryAfterSeconds: number): NextResponse {
  return new NextResponse(
    JSON.stringify({ error: "Too many requests. Please wait before retrying." }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": String(retryAfterSeconds),
        "x-ratelimit-limit": "10",
      },
    }
  );
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method;
  const ip = getIp(request);

  // Block the legacy synchronous scan endpoint entirely (#37, #38)
  // It launches a real browser with no concurrency protection.
  if (pathname === "/api/scan") {
    return new NextResponse(
      JSON.stringify({
        error:
          "This endpoint is disabled. Use POST /api/scans to create a durable scan job.",
      }),
      {
        status: 410,
        headers: { "content-type": "application/json" },
      }
    );
  }

  // Rate limit POST /api/scans — 10 per IP per 60 s
  if (pathname === "/api/scans" && method === "POST") {
    const key = `scans:post:${ip}`;
    if (!check(key, 10, 60_000)) {
      return rateLimitedResponse(60);
    }
  }

  // Rate limit SSE streams — 30 per IP per 60 s
  // (each page load may open one stream; this gives ample headroom)
  if (/^\/api\/scans\/[^/]+\/events$/.test(pathname) && method === "GET") {
    const key = `scans:events:${ip}`;
    if (!check(key, 30, 60_000)) {
      return rateLimitedResponse(60);
    }
  }

  // Rate limit individual job reads — 60 per IP per 60 s
  if (
    /^\/api\/scans\/[^/]+$/.test(pathname) &&
    (method === "GET" || method === "DELETE")
  ) {
    const key = `scans:job:${ip}`;
    if (!check(key, 60, 60_000)) {
      return rateLimitedResponse(60);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/scan", "/api/scans", "/api/scans/:path*"],
};
