/**
 * The phone switch link: a WebRTC data channel between a host (the Halfnod extension, or a page such as
 * /switch/latency) and the phone (/switch), signaled through the /api/signal mailbox.
 *
 * Signaling has two levels so a room survives many reconnects within its 50-message budget:
 * - the pairing room (the id in the QR code) carries only hellos and a final bye;
 * - each connection attempt negotiates in its own room `<room>-<phone id>-<attempt>` (offer, answer, ICE).
 * The phone drives reconnection: every time it needs a link it posts a hello, and the host answers each
 * new hello with a fresh offer. A host that (re)starts posts a hello of its own so a waiting phone asks again.
 *
 * Mailboxes are read whole and deduplicated by message id, so a room that expired and restarted its
 * counter, or a store that differs between server instances, never hides a message for good.
 *
 * Self-contained (no app imports) so the extension bundles the same code.
 */

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

// ---------- ids and pairing links ----------

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** Random lowercase base32 id; 128 bits gives the 26-character pairing room. */
export function randomId(bits = 128): string {
  const bytes = new Uint8Array(Math.ceil(bits / 8));
  crypto.getRandomValues(bytes);
  const chars = Math.ceil(bits / 5);
  let out = '';
  let buf = 0;
  let n = 0;
  for (const b of bytes) {
    buf = ((buf << 8) | b) & 0xffff;
    n += 8;
    while (n >= 5 && out.length < chars) {
      out += B32[(buf >>> (n - 5)) & 31];
      n -= 5;
    }
  }
  if (out.length < chars) out += B32[(buf << (5 - n)) & 31];
  return out;
}

export const PAIRING_ROOM = /^[a-z2-7]{26}$/;

export function isPairingRoom(v: unknown): v is string {
  return typeof v === 'string' && PAIRING_ROOM.test(v);
}

export function pairingUrl(base: string, room: string): string {
  return `${base.replace(/\/+$/, '')}/switch#room=${room}`;
}

/** The room in a pairing link's fragment ("#room=…"), or null. */
export function roomFromHash(hash: string): string | null {
  const room = new URLSearchParams(hash.replace(/^#/, '')).get('room');
  return isPairingRoom(room) ? room : null;
}

// ---------- data channel messages ----------

export type Role = 'ext' | 'phone';
export type ByeReason = 'unpair' | 'hidden' | 'closed' | 'replaced';

export type LinkMsg =
  /** t0: sender's clock when sent. */
  | { type: 'ping'; id: number; t0: number }
  /** t1: responder's clock when the ping arrived. */
  | { type: 'pong'; id: number; t0: number; t1: number }
  /** t: phone clock (performance.timeOrigin + performance.now()) at the press. */
  | { type: 'press'; t: number; seq: number }
  | { type: 'hello'; role: Role; v: number }
  | { type: 'bye'; reason: ByeReason }
  /** What the person wants to do, said on the phone (dictation), as a short text. */
  | { type: 'goal'; text: string };

const LINK_MAX_CHARS = 512;
/** Longest goal text, in characters. */
export const GOAL_MAX_CHARS = 300;
/** A goal message may carry escaped characters, so its JSON can be longer than the text. */
const GOAL_LINK_MAX_CHARS = 4096;
const BYE_REASONS: readonly ByeReason[] = ['unpair', 'hidden', 'closed', 'replaced'];

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e15;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 2 ** 31;
const isRole = (v: unknown): v is Role => v === 'ext' || v === 'phone';
const isBye = (v: unknown): v is ByeReason => typeof v === 'string' && (BYE_REASONS as readonly string[]).includes(v);

function record(raw: unknown, maxChars: number): Record<string, unknown> | null {
  let v = raw;
  if (typeof raw === 'string') {
    if (raw.length > maxChars) return null;
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * A goal as it may travel and be used: a string of at most GOAL_MAX_CHARS characters, control characters
 * and runs of whitespace turned into single spaces, trimmed; null when nothing is left or it is too long.
 */
export function cleanGoalText(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > GOAL_MAX_CHARS) return null;
  const text = raw.replace(/[\u0000-\u001f\u007f\s]+/gu, ' ').trim();
  return text ? text : null;
}

/** Cuts a dictated text to GOAL_MAX_CHARS, at a word boundary when there is one. */
export function clampGoalText(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= GOAL_MAX_CHARS) return t;
  const cut = t.slice(0, GOAL_MAX_CHARS);
  const space = cut.lastIndexOf(' ');
  return (space > GOAL_MAX_CHARS / 2 ? cut.slice(0, space) : cut).trim();
}

/** A data channel message (JSON text or object) checked field by field; null when it is not one of ours. */
export function parseLinkMsg(raw: unknown): LinkMsg | null {
  const r = record(raw, GOAL_LINK_MAX_CHARS);
  if (!r) return null;
  // Only a goal carries text: every other message stays small.
  if (r.type !== 'goal' && typeof raw === 'string' && raw.length > LINK_MAX_CHARS) return null;
  switch (r.type) {
    case 'ping':
      return isCount(r.id) && isTime(r.t0) ? { type: 'ping', id: r.id, t0: r.t0 } : null;
    case 'pong':
      return isCount(r.id) && isTime(r.t0) && isTime(r.t1) ? { type: 'pong', id: r.id, t0: r.t0, t1: r.t1 } : null;
    case 'press':
      return isTime(r.t) && isCount(r.seq) ? { type: 'press', t: r.t, seq: r.seq } : null;
    case 'hello':
      return isRole(r.role) && isCount(r.v) ? { type: 'hello', role: r.role, v: r.v } : null;
    case 'bye':
      return isBye(r.reason) ? { type: 'bye', reason: r.reason } : null;
    case 'goal': {
      const text = cleanGoalText(r.text);
      return text ? { type: 'goal', text } : null;
    }
    default:
      return null;
  }
}

// ---------- signaling messages ----------

export interface IceCand {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type SignalMsg =
  /** peer: the sender's instance id; epoch: its connection attempt (phone) or 0 (host). */
  | { kind: 'hello'; id: string; peer: string; epoch: number }
  | { kind: 'offer'; id: string; sdp: string }
  | { kind: 'answer'; id: string; sdp: string }
  | { kind: 'ice'; id: string; c: IceCand[] }
  | { kind: 'bye'; id: string; reason: ByeReason };

const MSG_ID = /^[a-z2-7]{4,16}\.\d{1,9}$/;
const PEER_ID = /^[a-z2-7]{8}$/;
const SDP_MAX = 12_000;
const MAX_CANDS = 32;

function parseCand(v: unknown): IceCand | null {
  const r = record(v, 0);
  if (!r || typeof r.candidate !== 'string' || r.candidate.length > 512) return null;
  const c: IceCand = { candidate: r.candidate };
  if (typeof r.sdpMid === 'string' && r.sdpMid.length <= 32) c.sdpMid = r.sdpMid;
  if (isCount(r.sdpMLineIndex) && r.sdpMLineIndex < 64) c.sdpMLineIndex = r.sdpMLineIndex;
  if (typeof r.usernameFragment === 'string' && r.usernameFragment.length <= 256) c.usernameFragment = r.usernameFragment;
  return c;
}

export function parseSignalMsg(raw: unknown): SignalMsg | null {
  const r = record(raw, 0);
  if (!r || typeof r.id !== 'string' || !MSG_ID.test(r.id)) return null;
  const id = r.id;
  switch (r.kind) {
    case 'hello':
      return typeof r.peer === 'string' && PEER_ID.test(r.peer) && isCount(r.epoch) ? { kind: 'hello', id, peer: r.peer, epoch: r.epoch } : null;
    case 'offer':
    case 'answer':
      return typeof r.sdp === 'string' && r.sdp.length > 0 && r.sdp.length <= SDP_MAX ? { kind: r.kind, id, sdp: r.sdp } : null;
    case 'ice': {
      if (!Array.isArray(r.c) || r.c.length > MAX_CANDS) return null;
      const c = r.c.map(parseCand);
      return c.every((x): x is IceCand => x !== null) ? { kind: 'ice', id, c } : null;
    }
    case 'bye':
      return isBye(r.reason) ? { kind: 'bye', id, reason: r.reason } : null;
    default:
      return null;
  }
}

/** Room for one connection attempt of one phone page. */
export function attemptRoom(room: string, peer: string, epoch: number): string {
  return `${room}-${peer}-${epoch}`;
}

// ---------- mailbox ----------

export type Peer = Role;
export type SendResult = { ok: true; n: number } | { ok: false; reason: 'full' | 'offline' | 'invalid' };

export interface Mailbox {
  readonly room: string;
  /** Posts a message; sends go out one at a time in call order, retrying network failures. */
  send(msg: SignalMsg): Promise<SendResult>;
  /** Messages for me not returned before (by id), oldest first; throws when the service is unreachable. */
  fetchNew(): Promise<{ n: number; msg: SignalMsg }[]>;
}

export interface MailboxOptions {
  base: string;
  room: string;
  me: Peer;
  fetch?: typeof fetch;
  /** Waits between send attempts after a network failure. */
  retryMs?: readonly number[];
}

const REQUEST_TIMEOUT_MS = 8000;

function abortAfter(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;
}

export function createMailbox(opts: MailboxOptions): Mailbox {
  const doFetch = opts.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const url = `${opts.base.replace(/\/+$/, '')}/api/signal`;
  const retry = opts.retryMs ?? [250, 750, 2000];
  const seen = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();

  const post = async (msg: SignalMsg): Promise<SendResult> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await doFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ room: opts.room, from: opts.me, msg }),
          credentials: 'omit',
          cache: 'no-store',
          signal: abortAfter(REQUEST_TIMEOUT_MS),
        });
        if (res.ok) {
          const j = (await res.json()) as { n?: unknown };
          if (isCount(j.n)) return { ok: true, n: j.n };
        } else if (res.status === 429) return { ok: false, reason: 'full' };
        else if (res.status >= 400 && res.status < 500) return { ok: false, reason: 'invalid' };
      } catch {
        // network failure or timeout: retry below
      }
      if (attempt >= retry.length) return { ok: false, reason: 'offline' };
      await sleep(retry[attempt]);
    }
  };

  return {
    room: opts.room,
    send(msg) {
      const next = queue.then(() => post(msg));
      queue = next.catch(() => undefined);
      return next;
    },
    async fetchNew() {
      const q = new URLSearchParams({ room: opts.room, for: opts.me, after: '0' });
      const res = await doFetch(`${url}?${q}`, { credentials: 'omit', cache: 'no-store', signal: abortAfter(REQUEST_TIMEOUT_MS) });
      if (!res.ok) throw new Error(`signal ${res.status}`);
      const j = (await res.json()) as { msgs?: unknown };
      const out: { n: number; msg: SignalMsg }[] = [];
      for (const item of Array.isArray(j.msgs) ? j.msgs : []) {
        const it = record(item, 0);
        const msg = parseSignalMsg(it?.msg);
        if (!it || !msg || !isCount(it.n) || seen.has(msg.id)) continue;
        seen.add(msg.id);
        out.push({ n: it.n, msg });
      }
      return out.sort((a, b) => a.n - b.n);
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------- polling ----------

export interface Poller {
  /** Polls now and keeps the fast pace for a while. */
  kick(): void;
  stop(): void;
}

export interface PollOptions {
  fastMs: number;
  /** Slowest pace once fastForMs has passed without a kick. */
  maxMs: number;
  /** How long after a kick polling stays at fastMs before slowing down. */
  fastForMs: number;
  /** After this long without a kick, polling may slow further, to idleMs. */
  idleAfterMs?: number;
  idleMs?: number;
  onError?(e: unknown): void;
}

export type Batch = { n: number; msg: SignalMsg }[];

/**
 * Polls a mailbox (fastMs while fresh, then backing off) and hands each batch of new messages to
 * `handle`, one batch at a time; `first` marks the first successful read.
 */
export function startPolling(box: Mailbox, handle: (msgs: Batch, first: boolean) => void | Promise<void>, opts: PollOptions): Poller {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  let first = true;
  let kickedAt = Date.now();
  let delay = opts.fastMs;
  let failures = 0;

  const schedule = (ms: number): void => {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(run, ms);
  };

  const ceiling = (): number => {
    const quiet = Date.now() - kickedAt;
    if (quiet < opts.fastForMs) return opts.fastMs;
    if (opts.idleAfterMs !== undefined && opts.idleMs !== undefined && quiet >= opts.idleAfterMs) return opts.idleMs;
    return opts.maxMs;
  };

  async function run(): Promise<void> {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      const msgs = await box.fetchNew();
      failures = 0;
      const wasFirst = first;
      first = false;
      if (!stopped) await handle(msgs, wasFirst);
      const top = ceiling();
      delay = top === opts.fastMs ? top : Math.min(top, Math.round(Math.max(delay, opts.fastMs) * 1.5));
    } catch (e) {
      failures++;
      opts.onError?.(e);
      delay = Math.min(Math.max(opts.maxMs, ceiling()), opts.fastMs * 2 ** Math.min(failures, 6));
    } finally {
      running = false;
    }
    if (again) {
      again = false;
      schedule(0);
    } else schedule(delay);
  }

  schedule(0);
  return {
    kick() {
      kickedAt = Date.now();
      delay = opts.fastMs;
      schedule(0);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

// ---------- clock sync ----------

/** One ping: sent at t0 and answered at t1 on the local clock; tRemote is the remote clock at the pong. */
export interface PingSample {
  t0: number;
  t1: number;
  tRemote: number;
}

export interface ClockEstimate {
  /** remote clock − local clock, ms. */
  offsetMs: number;
  /** Median round trip of the samples used. */
  rttMs: number;
  samples: number;
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * NTP-style offset: the median of tRemote − (t0 + t1) / 2 over the `best` lowest-RTT samples. Queueing
 * delay is one-sided, so the quickest round trips are the most symmetric ones.
 */
export function estimateOffset(samples: readonly PingSample[], best = 4): ClockEstimate | null {
  const ok = samples.filter((s) => isTime(s.t0) && isTime(s.t1) && isTime(s.tRemote) && s.t1 >= s.t0);
  if (ok.length === 0) return null;
  const quick = [...ok].sort((a, b) => a.t1 - a.t0 - (b.t1 - b.t0)).slice(0, Math.max(1, best));
  return {
    offsetMs: median(quick.map((s) => s.tRemote - (s.t0 + s.t1) / 2)),
    rttMs: median(quick.map((s) => s.t1 - s.t0)),
    samples: ok.length,
  };
}

/**
 * A remote press time on the local clock. Without an estimate the arrival time stands in. The result
 * never lies in the future nor more than maxLagMs before arrival, so a bad estimate cannot reach back
 * to a menu that is long gone.
 */
export function correctPress(tRemote: number, arrival: number, est: ClockEstimate | null, maxLagMs: number): { t: number; lagMs: number; clamped: boolean } {
  const raw = est ? tRemote - est.offsetMs : arrival;
  const t = Math.min(arrival, Math.max(arrival - maxLagMs, raw));
  return { t, lagMs: arrival - t, clamped: t !== raw };
}

// ---------- peer connection ----------

export type PeerCtor = new (config?: RTCConfiguration) => RTCPeerConnection;

export function createPeer(iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS, Ctor?: PeerCtor): RTCPeerConnection {
  const C = Ctor ?? (globalThis.RTCPeerConnection as PeerCtor | undefined);
  if (!C) throw new Error('WebRTC is not available here');
  return new C({ iceServers });
}

/** Collects ICE candidates for a moment so one connection costs a few mailbox messages, not dozens. */
function iceBatcher(send: (c: IceCand[]) => void, delayMs: number): { push(c: IceCand | null): void; stop(): void } {
  let batch: IceCand[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (batch.length === 0 || stopped) return;
    const out = batch.slice(0, MAX_CANDS);
    batch = batch.slice(MAX_CANDS);
    send(out);
    if (batch.length > 0) flush();
  };
  return {
    push(c) {
      if (stopped) return;
      if (!c) {
        flush();
        return;
      }
      batch.push(c);
      if (timer === undefined) timer = setTimeout(flush, delayMs);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

function candidateJson(c: RTCIceCandidate): IceCand {
  const j = (typeof c.toJSON === 'function' ? c.toJSON() : c) as RTCIceCandidateInit;
  const out: IceCand = { candidate: j.candidate ?? '' };
  if (j.sdpMid !== undefined) out.sdpMid = j.sdpMid;
  if (j.sdpMLineIndex !== undefined) out.sdpMLineIndex = j.sdpMLineIndex;
  if (j.usernameFragment !== undefined) out.usernameFragment = j.usernameFragment;
  return out;
}

// ---------- the live link ----------

export interface LinkTiming {
  pollMs: number;
  /** Polling slows to this a minute after the last activity… */
  pollMaxMs: number;
  fastForMs: number;
  /** …and to this after ten quiet minutes (a host left waiting all day costs little). */
  pollIdleMs: number;
  idleAfterMs: number;
  heartbeatMs: number;
  /** Silence after which the link counts as dead. */
  deadMs: number;
  syncEveryMs: number;
  syncPings: number;
  pingTimeoutMs: number;
  negotiateTimeoutMs: number;
  /** First wait before an unanswered phone hello is repeated; doubles up to helloRetryMaxMs. */
  helloRetryMs: number;
  helloRetryMaxMs: number;
  maxLagMs: number;
  iceBatchMs: number;
  /** Grace for a bye to leave before the channel closes. */
  byeMs: number;
}

export const DEFAULT_TIMING: LinkTiming = {
  pollMs: 500,
  pollMaxMs: 5000,
  fastForMs: 60_000,
  pollIdleMs: 15_000,
  idleAfterMs: 600_000,
  heartbeatMs: 2000,
  deadMs: 7000,
  syncEveryMs: 30_000,
  syncPings: 8,
  pingTimeoutMs: 1500,
  negotiateTimeoutMs: 30_000,
  helloRetryMs: 10_000,
  helloRetryMaxMs: 120_000,
  maxLagMs: 2000,
  iceBatchMs: 100,
  byeMs: 150,
};

interface Link {
  send(m: LinkMsg): boolean;
  ping(timeoutMs: number): Promise<PingSample | null>;
  /** Half the median of the last few heartbeat round trips. */
  oneWayMs(): number | null;
  isOpen(): boolean;
  /** Stops listening without telling anyone (the owner is already handling the loss). */
  detach(): void;
}

function openLink(
  dc: RTCDataChannel,
  now: () => number,
  timing: LinkTiming,
  on: { msg(m: LinkMsg, at: number): void; dead(reason: string): void },
): Link {
  let open = true;
  let lastHeard = now();
  let nextId = 1;
  const pending = new Map<number, { t0: number; done: (s: PingSample | null) => void; timer: ReturnType<typeof setTimeout> }>();
  const rtts: number[] = [];

  const send = (m: LinkMsg): boolean => {
    if (!open || dc.readyState !== 'open') return false;
    try {
      dc.send(JSON.stringify(m));
      return true;
    } catch {
      return false;
    }
  };

  const detach = (): boolean => {
    if (!open) return false;
    open = false;
    clearInterval(beat);
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.done(null);
    }
    pending.clear();
    dc.onmessage = null;
    dc.onclose = null;
    return true;
  };
  const die = (reason: string): void => {
    if (detach()) on.dead(reason);
  };

  const ping = (timeoutMs: number): Promise<PingSample | null> =>
    new Promise((resolve) => {
      const id = nextId++;
      const t0 = now();
      if (!send({ type: 'ping', id, t0 })) {
        resolve(null);
        return;
      }
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve(null);
      }, timeoutMs);
      pending.set(id, { t0, done: resolve, timer });
    });

  dc.onmessage = (e: MessageEvent) => {
    const at = now();
    const m = parseLinkMsg(e.data);
    if (!m) return;
    lastHeard = at;
    if (m.type === 'ping') {
      send({ type: 'pong', id: m.id, t0: m.t0, t1: at });
      return;
    }
    if (m.type === 'pong') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      clearTimeout(p.timer);
      rtts.push(at - p.t0);
      if (rtts.length > 5) rtts.shift();
      p.done({ t0: p.t0, t1: at, tRemote: m.t1 });
      return;
    }
    on.msg(m, at);
  };
  dc.onclose = () => die('closed');

  const beat = setInterval(() => {
    if (now() - lastHeard > timing.deadMs) die('timeout');
    else void ping(timing.deadMs);
  }, timing.heartbeatMs);

  return {
    send,
    ping,
    oneWayMs: () => (rtts.length ? Math.round(median(rtts) / 2) : null),
    isOpen: () => open,
    detach: () => void detach(),
  };
}

/** One connection attempt: its peer connection, its mailbox poller and, once open, its link. */
interface Attempt {
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  poller: Poller | null;
  ice: ReturnType<typeof iceBatcher>;
  remoteSet: boolean;
  queued: IceCand[];
  timer: ReturnType<typeof setTimeout> | undefined;
  link: Link | null;
}

function newAttempt(pc: RTCPeerConnection, ice: ReturnType<typeof iceBatcher>): Attempt {
  return { pc, dc: null, poller: null, ice, remoteSet: false, queued: [], timer: undefined, link: null };
}

/** Lets go of an attempt; with a bye, the channel stays open a moment so the bye can leave. */
function closeAttempt(a: Attempt | null, bye: ByeReason | null, byeMs: number): void {
  if (!a) return;
  a.poller?.stop();
  a.ice.stop();
  clearTimeout(a.timer);
  const said = bye !== null && a.link?.send({ type: 'bye', reason: bye }) === true;
  a.link?.detach();
  a.pc.onicecandidate = null;
  a.pc.onconnectionstatechange = null;
  a.pc.ondatachannel = null;
  if (a.dc) a.dc.onopen = null;
  const shut = (): void => {
    try {
      a.dc?.close();
      a.pc.close();
    } catch {
      // already closed
    }
  };
  if (said) setTimeout(shut, byeMs);
  else shut();
}

async function addCandidates(a: Attempt, cands: IceCand[]): Promise<void> {
  if (!a.remoteSet) {
    a.queued.push(...cands);
    return;
  }
  for (const c of cands) {
    try {
      await a.pc.addIceCandidate(c);
    } catch {
      // a candidate this browser cannot use; the others may still work
    }
  }
}

interface Common {
  base: string;
  room: string;
  iceServers?: RTCIceServer[];
  fetch?: typeof fetch;
  RTCPeerConnection?: PeerCtor;
  /** Epoch ms on this context's clock; defaults to performance.timeOrigin + performance.now(). */
  now?: () => number;
  timing?: Partial<LinkTiming>;
}

const defaultNow = (): number => performance.timeOrigin + performance.now();

export type LinkError = 'full' | 'offline' | 'unsupported' | null;

function pollOptions(timing: LinkTiming, onError: () => void): PollOptions {
  return {
    fastMs: timing.pollMs,
    maxMs: timing.pollMaxMs,
    fastForMs: timing.fastForMs,
    idleAfterMs: timing.idleAfterMs,
    idleMs: timing.pollIdleMs,
    onError,
  };
}

/** Attempt rooms are polled fast for the whole negotiation window. */
function attemptPollOptions(timing: LinkTiming): PollOptions {
  return { fastMs: timing.pollMs, maxMs: timing.pollMs * 4, fastForMs: timing.negotiateTimeoutMs };
}

// ---------- host (offer side) ----------

export type HostState = 'waiting' | 'connecting' | 'connected' | 'disconnected' | 'stopped';

export interface HostStatus {
  state: HostState;
  /** Estimated one-way delay to the phone. */
  oneWayMs: number | null;
  /** phone clock − host clock, from the last sync. */
  offsetMs: number | null;
  syncedAt: number | null;
  error: LinkError;
}

export interface HostPress {
  /** The press on the host's clock (epoch ms). */
  tPress: number;
  tPhone: number;
  arrival: number;
  /** arrival − tPress. */
  lagMs: number;
  seq: number;
  synced: boolean;
  clamped: boolean;
  offsetMs: number | null;
  rttMs: number | null;
}

export interface HostOptions extends Common {
  onStatus?(s: HostStatus): void;
  onPress?(p: HostPress): void;
  /** A goal said on the phone, already checked by cleanGoalText. */
  onGoal?(text: string): void;
}

export interface Host {
  status(): HostStatus;
  /** Re-runs clock sync now; null when not connected. */
  sync(): Promise<ClockEstimate | null>;
  /** unpair: also tells a phone that is waiting that this pairing is over. */
  stop(reason?: 'unpair' | 'closed'): Promise<void>;
}

export function createHost(opts: HostOptions): Host {
  const timing = { ...DEFAULT_TIMING, ...opts.timing };
  const now = opts.now ?? defaultNow;
  const me = randomId(40);
  let seq = 0;
  const mid = (): string => `${me}.${++seq}`;
  const box = (room: string) => createMailbox({ base: opts.base, room, me: 'ext', fetch: opts.fetch });
  const base = box(opts.room);

  let stopped = false;
  let everConnected = false;
  /** n of our own hello: phone hellos already in the box before it predate this host. */
  let baseline = 0;
  let attempt: Attempt | null = null;
  let clock: ClockEstimate | null = null;
  let syncedAt: number | null = null;
  let syncTimer: ReturnType<typeof setInterval> | undefined;
  let error: LinkError = null;
  let state: HostState = 'waiting';
  let poller: Poller | null = null;
  let served: { peer: string; epoch: number } | null = null;

  const link = (): Link | null => attempt?.link ?? null;
  const status = (): HostStatus => ({
    state,
    oneWayMs: clock ? Math.round(clock.rttMs / 2) : (link()?.oneWayMs() ?? null),
    offsetMs: clock ? Math.round(clock.offsetMs * 10) / 10 : null,
    syncedAt,
    error,
  });
  const emit = (): void => opts.onStatus?.(status());
  const setState = (s: HostState): void => {
    state = s;
    emit();
  };
  const setError = (e: LinkError): void => {
    if (e === error) return;
    error = e;
    emit();
  };

  const drop = (bye: ByeReason | null): void => {
    clearInterval(syncTimer);
    syncTimer = undefined;
    closeAttempt(attempt, bye, timing.byeMs);
    attempt = null;
    clock = null;
    syncedAt = null;
  };

  /** Hellos from the phone, read whenever there is no live link. */
  const listen = (): void => {
    if (stopped) return;
    if (poller) {
      poller.kick();
      return;
    }
    poller = startPolling(
      base,
      (msgs, first) => {
        if (error === 'offline') setError(null);
        // Each new hello is a phone asking for a link; only the newest matters. Hellos older than the
        // attempt last served for the same phone page were overtaken by it.
        const hellos = msgs.filter(
          ({ n, msg }) => msg.kind === 'hello' && !(first && n <= baseline) && !(served && msg.peer === served.peer && msg.epoch <= served.epoch),
        );
        const last = hellos.at(-1)?.msg;
        if (last?.kind === 'hello' && !stopped) {
          served = { peer: last.peer, epoch: last.epoch };
          negotiate(last.peer, last.epoch);
        }
      },
      pollOptions(timing, () => setError('offline')),
    );
  };

  const lost = (a: Attempt): void => {
    if (stopped || attempt !== a) return;
    drop(null);
    setState(everConnected ? 'disconnected' : 'waiting');
    listen();
  };

  async function sync(): Promise<ClockEstimate | null> {
    const a = attempt;
    const l = a?.link;
    if (!a || !l) return null;
    const samples: PingSample[] = [];
    for (let i = 0; i < timing.syncPings; i++) {
      const s = await l.ping(timing.pingTimeoutMs);
      if (attempt !== a) return null;
      if (s) samples.push(s);
    }
    const est = estimateOffset(samples);
    if (est && attempt === a) {
      clock = est;
      syncedAt = now();
      emit();
    }
    return est;
  }

  function connected(a: Attempt, dc: RTCDataChannel): void {
    if (attempt !== a || a.link) return;
    a.poller?.stop();
    clearTimeout(a.timer);
    // The phone asks again whenever it needs a link, so there is nothing to read while this one lives.
    poller?.stop();
    poller = null;
    a.link = openLink(dc, now, timing, {
      msg: (m, at) => {
        if (attempt !== a) return;
        if (m.type === 'press') {
          const c = correctPress(m.t, at, clock, timing.maxLagMs);
          opts.onPress?.({
            tPress: c.t,
            tPhone: m.t,
            arrival: at,
            lagMs: c.lagMs,
            seq: m.seq,
            synced: clock !== null,
            clamped: c.clamped,
            offsetMs: clock?.offsetMs ?? null,
            rttMs: clock?.rttMs ?? null,
          });
        } else if (m.type === 'goal') opts.onGoal?.(m.text);
        else if (m.type === 'bye') lost(a);
      },
      dead: () => lost(a),
    });
    everConnected = true;
    a.link.send({ type: 'hello', role: 'ext', v: 1 });
    setState('connected');
    void sync();
    syncTimer = setInterval(() => void sync(), timing.syncEveryMs);
  }

  function negotiate(peer: string, epoch: number): void {
    drop('replaced');
    let pc: RTCPeerConnection;
    try {
      pc = createPeer(opts.iceServers, opts.RTCPeerConnection);
    } catch {
      setError('unsupported');
      return;
    }
    const sub = box(attemptRoom(opts.room, peer, epoch));
    const a = newAttempt(
      pc,
      iceBatcher((c) => void sub.send({ kind: 'ice', id: mid(), c }), timing.iceBatchMs),
    );
    attempt = a;
    setState('connecting');
    const dc = pc.createDataChannel('halfnod', { ordered: true });
    a.dc = dc;
    dc.onopen = () => connected(a, dc);
    pc.onicecandidate = (e) => a.ice.push(e.candidate ? candidateJson(e.candidate) : null);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') lost(a);
    };
    a.timer = setTimeout(() => {
      if (!a.link) lost(a);
    }, timing.negotiateTimeoutMs);
    a.poller = startPolling(
      sub,
      async (msgs) => {
        for (const { msg } of msgs) {
          if (attempt !== a) return;
          if (msg.kind === 'answer' && !a.remoteSet) {
            try {
              await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
            } catch {
              lost(a);
              return;
            }
            a.remoteSet = true;
            await addCandidates(a, a.queued.splice(0));
          } else if (msg.kind === 'ice') await addCandidates(a, msg.c);
        }
      },
      attemptPollOptions(timing),
    );
    void (async () => {
      try {
        const offer = await pc.createOffer();
        // The offer goes out before any candidate batch: sends on one mailbox keep their order.
        const sent = sub.send({ kind: 'offer', id: mid(), sdp: offer.sdp ?? '' });
        await pc.setLocalDescription(offer);
        const r = await sent;
        if (!r.ok) {
          if (attempt === a) setError(r.reason === 'full' ? 'full' : 'offline');
          lost(a);
        }
      } catch {
        lost(a);
      }
    })();
  }

  void (async () => {
    const r = await base.send({ kind: 'hello', id: mid(), peer: me, epoch: 0 });
    if (r.ok) baseline = r.n;
    else setError(r.reason === 'full' ? 'full' : 'offline');
    listen();
    emit();
  })();

  return {
    status,
    sync,
    async stop(reason = 'closed') {
      if (stopped) return;
      stopped = true;
      poller?.stop();
      poller = null;
      drop(reason);
      state = 'stopped';
      emit();
      if (reason === 'unpair') await base.send({ kind: 'bye', id: mid(), reason: 'unpair' });
    },
  };
}

// ---------- remote (the phone, answer side) ----------

export type RemoteState = 'connecting' | 'connected' | 'reconnecting' | 'paused' | 'ended';

export interface RemoteStatus {
  state: RemoteState;
  oneWayMs: number | null;
  error: LinkError;
}

export interface RemoteOptions extends Common {
  onStatus?(s: RemoteStatus): void;
}

export interface Remote {
  /** Sends a press made at t (this clock, epoch ms); false when there is no link right now. */
  press(t?: number): boolean;
  /** Sends a goal (cut to GOAL_MAX_CHARS); false when there is no link right now or nothing to send. */
  goal(text: string): boolean;
  /** The page is hidden: say bye and let go of the link. */
  pause(): void;
  /** The page is visible again: reconnect. */
  resume(): void;
  /** The page is going away. */
  stop(): void;
  status(): RemoteStatus;
}

export function createRemote(opts: RemoteOptions): Remote {
  const timing = { ...DEFAULT_TIMING, ...opts.timing };
  const now = opts.now ?? defaultNow;
  const me = randomId(40);
  let seq = 0;
  const mid = (): string => `${me}.${++seq}`;
  const box = (room: string) => createMailbox({ base: opts.base, room, me: 'phone', fetch: opts.fetch });
  const base = box(opts.room);

  let state: RemoteState = 'connecting';
  let error: LinkError = null;
  let epoch = -1;
  /** n of our first hello: host hellos before it are not news. */
  let baseline = Infinity;
  let everConnected = false;
  let attempt: Attempt | null = null;
  let poller: Poller | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = timing.helloRetryMs;
  let pressSeq = 0;
  let statusTimer: ReturnType<typeof setInterval> | undefined;

  const link = (): Link | null => attempt?.link ?? null;
  const status = (): RemoteStatus => ({ state, oneWayMs: link()?.oneWayMs() ?? null, error });
  const emit = (): void => opts.onStatus?.(status());
  const setState = (s: RemoteState): void => {
    state = s;
    emit();
  };
  const setError = (e: LinkError): void => {
    if (e === error) return;
    error = e;
    emit();
  };
  const idle = (): boolean => state === 'ended' || state === 'paused';

  const drop = (bye: ByeReason | null): void => {
    clearTimeout(retryTimer);
    retryTimer = undefined;
    clearInterval(statusTimer);
    statusTimer = undefined;
    closeAttempt(attempt, bye, timing.byeMs);
    attempt = null;
  };

  const stopListening = (): void => {
    poller?.stop();
    poller = null;
  };

  /** The pairing room: a host that (re)starts says hello, an unpairing host says bye. */
  const listen = (): void => {
    if (poller) {
      poller.kick();
      return;
    }
    poller = startPolling(
      base,
      (msgs, first) => {
        if (error === 'offline') setError(null);
        if (idle()) return;
        if (msgs.some(({ msg }) => msg.kind === 'bye' && msg.reason === 'unpair')) {
          end();
          return;
        }
        if (msgs.some(({ n, msg }) => msg.kind === 'hello' && !(first && n <= baseline))) void hello();
      },
      pollOptions(timing, () => setError('offline')),
    );
  };

  function end(): void {
    drop(null);
    stopListening();
    setState('ended');
  }

  const lost = (a: Attempt): void => {
    if (idle() || attempt !== a) return;
    drop(null);
    setState(everConnected ? 'reconnecting' : 'connecting');
    void hello();
  };

  function connected(a: Attempt, dc: RTCDataChannel): void {
    if (attempt !== a || a.link) return;
    a.poller?.stop();
    clearTimeout(a.timer);
    clearTimeout(retryTimer);
    stopListening();
    a.link = openLink(dc, now, timing, {
      msg: (m) => {
        if (attempt !== a || m.type !== 'bye') return;
        if (m.reason === 'unpair') end();
        else lost(a);
      },
      dead: () => lost(a),
    });
    everConnected = true;
    error = null;
    retryMs = timing.helloRetryMs;
    a.link.send({ type: 'hello', role: 'phone', v: 1 });
    void a.link.ping(timing.pingTimeoutMs).then(() => {
      if (attempt === a) emit();
    });
    statusTimer = setInterval(() => {
      if (attempt === a) emit();
    }, timing.heartbeatMs);
    setState('connected');
  }

  async function answer(a: Attempt, sub: Mailbox, sdp: string): Promise<void> {
    clearTimeout(retryTimer);
    clearTimeout(a.timer);
    a.timer = setTimeout(() => {
      if (!a.link) lost(a);
    }, timing.negotiateTimeoutMs);
    try {
      await a.pc.setRemoteDescription({ type: 'offer', sdp });
      a.remoteSet = true;
      await addCandidates(a, a.queued.splice(0));
      const ans = await a.pc.createAnswer();
      const sent = sub.send({ kind: 'answer', id: mid(), sdp: ans.sdp ?? '' });
      await a.pc.setLocalDescription(ans);
      const r = await sent;
      if (!r.ok) {
        if (attempt === a) setError(r.reason === 'full' ? 'full' : 'offline');
        lost(a);
      }
    } catch {
      lost(a);
    }
  }

  /** Asks the host for a link: a hello in the pairing room, then an offer in this attempt's own room. */
  async function hello(): Promise<void> {
    if (idle()) return;
    drop(null);
    if (state === 'connected') setState('reconnecting');
    const e = ++epoch;
    let pc: RTCPeerConnection;
    try {
      pc = createPeer(opts.iceServers, opts.RTCPeerConnection);
    } catch {
      setError('unsupported');
      return;
    }
    const sub = box(attemptRoom(opts.room, me, e));
    const a = newAttempt(
      pc,
      iceBatcher((c) => void sub.send({ kind: 'ice', id: mid(), c }), timing.iceBatchMs),
    );
    attempt = a;
    pc.onicecandidate = (ev) => a.ice.push(ev.candidate ? candidateJson(ev.candidate) : null);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') lost(a);
    };
    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      a.dc = dc;
      if (dc.readyState === 'open') connected(a, dc);
      else dc.onopen = () => connected(a, dc);
    };
    a.poller = startPolling(
      sub,
      async (msgs) => {
        for (const { msg } of msgs) {
          if (attempt !== a) return;
          if (msg.kind === 'offer' && !a.remoteSet) await answer(a, sub, msg.sdp);
          else if (msg.kind === 'ice') await addCandidates(a, msg.c);
        }
      },
      attemptPollOptions(timing),
    );

    const r = await base.send({ kind: 'hello', id: mid(), peer: me, epoch: e });
    if (attempt !== a) return;
    if (r.ok) {
      if (baseline === Infinity) baseline = r.n;
      if (error === 'full') setError(null);
    } else setError(r.reason === 'full' ? 'full' : 'offline');
    listen();
    // No offer for a while: the host may have missed the hello or be away. Ask again, less often each time.
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (attempt === a && !a.remoteSet && !a.link) {
        retryMs = Math.min(timing.helloRetryMaxMs, retryMs * 2);
        void hello();
      }
    }, retryMs);
  }

  void hello();

  return {
    press(t = now()) {
      const l = link();
      return l !== null && l.isOpen() && l.send({ type: 'press', t, seq: ++pressSeq });
    },
    goal(text) {
      const l = link();
      const clean = cleanGoalText(clampGoalText(text));
      return clean !== null && l !== null && l.isOpen() && l.send({ type: 'goal', text: clean });
    },
    pause() {
      if (idle()) return;
      drop('hidden');
      stopListening();
      setState('paused');
    },
    resume() {
      if (state !== 'paused') return;
      retryMs = timing.helloRetryMs;
      setState(everConnected ? 'reconnecting' : 'connecting');
      void hello();
    },
    stop() {
      if (state === 'ended') return;
      drop('closed');
      stopListening();
      state = 'ended';
    },
    status,
  };
}
