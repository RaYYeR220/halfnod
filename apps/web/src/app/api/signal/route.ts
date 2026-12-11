import { forbiddenOrigin, json, preflight } from '../../../lib/cors';
import { getKV } from '../../../lib/store';
import { readJson } from '../../../lib/validate';

/** Signaling mailbox for pairing the phone switch: one list per room and recipient. */
const ROOM_TTL_S = 600;
const MAX_ROOM_MSGS = 50;
const MAX_MSG_CHARS = 16_384;
const ROOM = /^[A-Za-z0-9_-]{16,128}$/;
const PEERS = ['ext', 'phone'] as const;
type Peer = (typeof PEERS)[number];

const isPeer = (v: unknown): v is Peer => typeof v === 'string' && (PEERS as readonly string[]).includes(v);
const isRoom = (v: unknown): v is string => typeof v === 'string' && ROOM.test(v);
const counterKey = (room: string) => `sig:${room}:n`;
const boxKey = (room: string, to: Peer) => `sig:${room}:${to}`;

function invalid(req: Request, detail: string): Response {
  return json({ error: 'invalid', detail }, 400, req);
}

function serverError(req: Request, e: unknown): Response {
  console.info(JSON.stringify({ route: 'signal', failed: e instanceof Error ? e.name : 'unknown' }));
  return json({ error: 'server' }, 500, req);
}

export function OPTIONS(req: Request): Response {
  return preflight(req);
}

/** { room, from, msg } → { ok: true, n }; n counts every message in the room, both directions. */
export async function POST(req: Request): Promise<Response> {
  if (forbiddenOrigin(req)) return json({ error: 'origin' }, 403, req);
  const raw = await readJson(req, MAX_MSG_CHARS + 1_000);
  if (!raw.ok) return invalid(req, raw.detail);
  const body = raw.value;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return invalid(req, 'body must be a JSON object');
  const { room, from } = body as Record<string, unknown>;
  if (!isRoom(room)) return invalid(req, 'room must be 16-128 letters, digits, _ or -');
  if (!isPeer(from)) return invalid(req, 'from must be ext or phone');
  if (!('msg' in body)) return invalid(req, 'msg is missing');
  const msg = (body as { msg: unknown }).msg;
  if (JSON.stringify(msg).length > MAX_MSG_CHARS) return invalid(req, `msg is larger than ${MAX_MSG_CHARS} characters`);

  try {
    const kv = getKV();
    const n = await kv.incr(counterKey(room));
    // A refused message does not keep a full room alive: it empties 600 s after the last accepted one.
    if (n > MAX_ROOM_MSGS) return json({ error: 'full' }, 429, req);
    await kv.expire(counterKey(room), ROOM_TTL_S);
    const to: Peer = from === 'ext' ? 'phone' : 'ext';
    await kv.rpush(boxKey(room, to), JSON.stringify({ n, msg }));
    await kv.expire(boxKey(room, to), ROOM_TTL_S);
    return json({ ok: true, n }, 200, req);
  } catch (e) {
    return serverError(req, e);
  }
}

/** ?room=&for=ext|phone&after=n → { msgs: {n, msg}[] } with n > after, oldest first. */
export async function GET(req: Request): Promise<Response> {
  if (forbiddenOrigin(req)) return json({ error: 'origin' }, 403, req);
  const q = new URL(req.url).searchParams;
  const room = q.get('room');
  const who = q.get('for');
  const afterRaw = q.get('after') ?? '0';
  if (!isRoom(room)) return invalid(req, 'room must be 16-128 letters, digits, _ or -');
  if (!isPeer(who)) return invalid(req, 'for must be ext or phone');
  if (!/^\d{1,9}$/.test(afterRaw)) return invalid(req, 'after must be a non-negative integer');
  const after = Number(afterRaw);

  let items: string[];
  try {
    items = await getKV().lrange(boxKey(room, who), 0, -1);
  } catch (e) {
    return serverError(req, e);
  }
  const msgs: { n: number; msg: unknown }[] = [];
  for (const item of items) {
    try {
      const m = JSON.parse(item) as { n: number; msg: unknown };
      if (m.n > after) msgs.push({ n: m.n, msg: m.msg });
    } catch {
      // skip entries that are not ours
    }
  }
  msgs.sort((a, b) => a.n - b.n);
  return json({ msgs }, 200, req);
}
