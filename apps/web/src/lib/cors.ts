const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

function requestHost(req: Request): string {
  return req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host')?.trim() || new URL(req.url).host;
}

/**
 * Browsers may call the API from the Halfnod extension or from the site itself (phone switch, playground).
 * HALFNOD_ORIGINS adds comma-separated origins, e.g. a local dev server.
 */
export function originAllowed(origin: string, req: Request, env: Record<string, string | undefined> = process.env): boolean {
  if (EXTENSION_ORIGIN.test(origin)) return true;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  if (host === requestHost(req) || origin === new URL(req.url).origin) return true;
  const extra = (env.HALFNOD_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin);
}

/** CORS headers for the request's origin; empty (apart from Vary) when the origin is not allowed. */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const h: Record<string, string> = { Vary: 'Origin' };
  if (origin && originAllowed(origin, req)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Expose-Headers'] = 'x-halfnod-ms, Retry-After';
    h['Access-Control-Max-Age'] = '600';
  }
  return h;
}

/** Requests that carry an Origin must come from an allowed one; non-browser clients send none. */
export function forbiddenOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  return origin !== null && !originAllowed(origin, req);
}

export function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export function json(body: unknown, status: number, req: Request, extra: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...corsHeaders(req), 'Cache-Control': 'no-store', ...extra } });
}
