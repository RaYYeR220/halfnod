import { GET, POST } from '../src/app/api/signal/route';

/**
 * Just enough of RTCPeerConnection to run the link protocol in Node: an offer names its peer
 * connection, the answer names the other, and once both sides have each other's description and a
 * candidate their data channels open. `net.cut` drops everything in flight without closing anything,
 * like a Wi-Fi outage; nothing connects while it lasts.
 */
export interface FakeNet {
  /** One-way delay of data channel messages, ms. */
  delayMs: number;
  cut: boolean;
  peers: Map<string, FakePeer>;
  /** Peer connections ever created. */
  created: number;
}

export function fakeNet(delayMs = 1): FakeNet {
  return { delayMs, cut: false, peers: new Map(), created: 0 };
}

type Listener<E> = ((e: E) => void) | null;

class FakeChannel {
  readyState: RTCDataChannelState = 'connecting';
  onopen: Listener<Event> = null;
  onmessage: Listener<MessageEvent> = null;
  onclose: Listener<Event> = null;
  twin: FakeChannel | null = null;

  constructor(
    readonly label: string,
    private readonly net: FakeNet,
  ) {}

  send(data: string): void {
    if (this.readyState !== 'open') throw new Error('InvalidStateError: channel is not open');
    const twin = this.twin;
    if (!twin || this.net.cut) return;
    setTimeout(() => {
      if (twin.readyState === 'open' && !this.net.cut) twin.onmessage?.({ data } as MessageEvent);
    }, this.net.delayMs);
  }

  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    setTimeout(() => this.onclose?.(new Event('close')), 0);
    const twin = this.twin;
    if (twin && twin.readyState !== 'closed' && !this.net.cut) {
      setTimeout(() => twin.close(), this.net.delayMs);
    }
  }
}

export class FakePeer {
  readonly id: string;
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  connectionState: RTCPeerConnectionState = 'new';
  onicecandidate: Listener<{ candidate: { toJSON(): RTCIceCandidateInit } | null }> = null;
  onconnectionstatechange: Listener<Event> = null;
  ondatachannel: Listener<{ channel: FakeChannel }> = null;
  channels: FakeChannel[] = [];
  other: FakePeer | null = null;
  heardFromOther = false;

  constructor(private readonly net: FakeNet) {
    net.created++;
    this.id = `pc${net.created}`;
    net.peers.set(this.id, this);
  }

  createDataChannel(label: string): FakeChannel {
    const ch = new FakeChannel(label, this.net);
    this.channels.push(ch);
    return ch;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: `fake ${this.id}` };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: `fake ${this.id}` };
  }

  async setLocalDescription(d: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = d;
    setTimeout(() => {
      if (this.connectionState === 'closed') return;
      const init = { candidate: `candidate:${this.id} 1 udp 1 127.0.0.1 9 typ host`, sdpMid: '0', sdpMLineIndex: 0 };
      this.onicecandidate?.({ candidate: { toJSON: () => init } });
      this.onicecandidate?.({ candidate: null });
    }, 1);
    this.tryConnect();
  }

  async setRemoteDescription(d: RTCSessionDescriptionInit): Promise<void> {
    if (this.connectionState === 'closed') throw new Error('InvalidStateError: closed');
    this.remoteDescription = d;
    this.other = this.net.peers.get((d.sdp ?? '').split(' ')[1]) ?? null;
    this.tryConnect();
  }

  async addIceCandidate(c: RTCIceCandidateInit): Promise<void> {
    if (this.other && (c.candidate ?? '').includes(`candidate:${this.other.id} `)) this.heardFromOther = true;
    this.tryConnect();
  }

  private ready(): boolean {
    return Boolean(this.localDescription && this.remoteDescription && this.heardFromOther && this.connectionState === 'new');
  }

  private tryConnect(): void {
    const a = this;
    const b = this.other;
    if (!b || b.other !== a || !a.ready() || !b.ready()) return;
    if (this.net.cut) {
      setTimeout(() => this.tryConnect(), 5);
      return;
    }
    for (const p of [a, b]) {
      p.connectionState = 'connected';
      p.onconnectionstatechange?.(new Event('connectionstatechange'));
    }
    const offerer = a.channels.length > 0 ? a : b;
    const answerer = offerer === a ? b : a;
    for (const ch of offerer.channels) {
      const twin = new FakeChannel(ch.label, this.net);
      ch.twin = twin;
      twin.twin = ch;
      answerer.channels.push(twin);
      setTimeout(() => {
        if (offerer.connectionState === 'closed' || answerer.connectionState === 'closed') return;
        ch.readyState = 'open';
        twin.readyState = 'open';
        answerer.ondatachannel?.({ channel: twin });
        ch.onopen?.(new Event('open'));
        twin.onopen?.(new Event('open'));
      }, this.net.delayMs);
    }
  }

  close(): void {
    if (this.connectionState === 'closed') return;
    this.connectionState = 'closed';
    for (const ch of this.channels) ch.close();
    this.net.peers.delete(this.id);
  }
}

export function fakePeerClass(net: FakeNet): new () => RTCPeerConnection {
  return class extends FakePeer {
    constructor() {
      super(net);
    }
  } as unknown as new () => RTCPeerConnection;
}

export interface SignalLog {
  /** Rooms of every accepted POST, in order. */
  posts: string[];
}

/** fetch() that answers /api/signal with the real route handlers (and whatever KV the test set). */
export function signalFetch(log?: SignalLog): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input instanceof Request ? input : String(input), init);
    if (new URL(req.url).pathname !== '/api/signal') return new Response('not found', { status: 404 });
    if (req.method !== 'POST') return GET(req);
    const body = (await req.clone().json()) as { room?: string };
    const res = await POST(req);
    if (res.ok && body.room) log?.posts.push(body.room);
    return res;
  }) as typeof fetch;
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Resolves once cond() holds; fails with `what` after timeoutMs. */
export async function until(cond: () => boolean, what: string, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(3);
  }
}
