import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GOAL_MAX_CHARS,
  attemptRoom,
  clampGoalText,
  cleanGoalText,
  correctPress,
  createHost,
  createRemote,
  isPairingRoom,
  pairingUrl,
  parseLinkMsg,
  parseSignalMsg,
  randomId,
  roomFromHash,
  type Host,
  type HostPress,
  type HostStatus,
  type LinkTiming,
  type Remote,
  type RemoteStatus,
} from '../src/lib/rtc';
import { memoryKV, setKV } from '../src/lib/store';
import { fakeNet, fakePeerClass, signalFetch, sleep, until, type FakeNet, type SignalLog } from './fake-rtc';

describe('ids and pairing links', () => {
  it('makes 26-character base32 rooms from 128 random bits', () => {
    const ids = new Set(Array.from({ length: 200 }, () => randomId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(isPairingRoom(id)).toBe(true);
    expect(randomId(40)).toMatch(/^[a-z2-7]{8}$/);
  });

  it('round-trips a room through the pairing link', () => {
    const room = randomId();
    const url = pairingUrl('https://halfnod.vercel.app/', room);
    expect(url).toBe(`https://halfnod.vercel.app/switch#room=${room}`);
    expect(roomFromHash(new URL(url).hash)).toBe(room);
    expect(roomFromHash('#room=short')).toBeNull();
    expect(roomFromHash('')).toBeNull();
  });

  it('fits attempt rooms in the mailbox room limit', () => {
    expect(attemptRoom(randomId(), randomId(40), 123456)).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  });
});

describe('link messages', () => {
  it('accepts each message type as text or object', () => {
    expect(parseLinkMsg('{"type":"ping","id":3,"t0":1765400000000.25}')).toEqual({ type: 'ping', id: 3, t0: 1765400000000.25 });
    expect(parseLinkMsg({ type: 'pong', id: 3, t0: 1, t1: 2 })).toEqual({ type: 'pong', id: 3, t0: 1, t1: 2 });
    expect(parseLinkMsg({ type: 'press', t: 1765400000000.5, seq: 1, extra: 'ignored' })).toEqual({ type: 'press', t: 1765400000000.5, seq: 1 });
    expect(parseLinkMsg({ type: 'hello', role: 'phone', v: 1 })).toEqual({ type: 'hello', role: 'phone', v: 1 });
    expect(parseLinkMsg({ type: 'bye', reason: 'hidden' })).toEqual({ type: 'bye', reason: 'hidden' });
  });

  it('rejects anything malformed', () => {
    const bad: unknown[] = [
      null,
      42,
      'not json',
      '[]',
      { type: 'press' },
      { type: 'press', t: 'soon', seq: 1 },
      { type: 'press', t: Number.NaN, seq: 1 },
      { type: 'press', t: 1e16, seq: 1 },
      { type: 'press', t: 1, seq: -1 },
      { type: 'ping', id: 1.5, t0: 1 },
      { type: 'pong', id: 1, t0: 1 },
      { type: 'hello', role: 'admin', v: 1 },
      { type: 'bye', reason: 'because' },
      { type: 'click', t: 1 },
      JSON.stringify({ type: 'press', t: 1, seq: 1, pad: 'x'.repeat(600) }),
    ];
    for (const raw of bad) expect(parseLinkMsg(raw), JSON.stringify(raw)).toBeNull();
  });

  it('accepts a goal of up to 300 characters, tidied', () => {
    expect(parseLinkMsg({ type: 'goal', text: 'reserve a table in Paris for 2' })).toEqual({ type: 'goal', text: 'reserve a table in Paris for 2' });
    expect(parseLinkMsg(JSON.stringify({ type: 'goal', text: '  restaurants\n in\tParis \u0007 ' }))).toEqual({ type: 'goal', text: 'restaurants in Paris' });
    const longest = 'a'.repeat(GOAL_MAX_CHARS);
    expect(parseLinkMsg(JSON.stringify({ type: 'goal', text: longest }))).toEqual({ type: 'goal', text: longest });
    // Escaped quotes make the JSON longer than other messages may be; the text still counts.
    const quoted = '"'.repeat(GOAL_MAX_CHARS);
    expect(parseLinkMsg(JSON.stringify({ type: 'goal', text: quoted }))).toEqual({ type: 'goal', text: quoted });
  });

  it('rejects goals that are empty, too long or not text', () => {
    const bad: unknown[] = [
      { type: 'goal' },
      { type: 'goal', text: '' },
      { type: 'goal', text: '   \n ' },
      { type: 'goal', text: 42 },
      { type: 'goal', text: ['Paris'] },
      { type: 'goal', text: 'a'.repeat(GOAL_MAX_CHARS + 1) },
      JSON.stringify({ type: 'goal', text: 'b'.repeat(5000) }),
    ];
    for (const raw of bad) expect(parseLinkMsg(raw), JSON.stringify(raw).slice(0, 80)).toBeNull();
    // Only goals may be long: a press padded past 512 characters is still refused.
    expect(parseLinkMsg(JSON.stringify({ type: 'press', t: 1, seq: 1, pad: 'x'.repeat(1000) }))).toBeNull();
  });

  it('cleans and cuts goal text the same way on both ends', () => {
    expect(cleanGoalText(' a\u0000b ')).toBe('a b');
    expect(cleanGoalText(null)).toBeNull();
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const cut = clampGoalText(words);
    expect(cut.length).toBeLessThanOrEqual(GOAL_MAX_CHARS);
    expect(words.startsWith(cut)).toBe(true);
    expect(cut.endsWith(' ')).toBe(false);
    expect(words.slice(cut.length, cut.length + 1)).toBe(' ');
    expect(clampGoalText('x'.repeat(400))).toHaveLength(GOAL_MAX_CHARS);
  });

  it('checks signaling messages', () => {
    expect(parseSignalMsg({ kind: 'hello', id: 'abcdefgh.1', peer: 'abcdefgh', epoch: 0 })).toEqual({ kind: 'hello', id: 'abcdefgh.1', peer: 'abcdefgh', epoch: 0 });
    expect(parseSignalMsg({ kind: 'offer', id: 'abcdefgh.2', sdp: 'v=0' })).toEqual({ kind: 'offer', id: 'abcdefgh.2', sdp: 'v=0' });
    expect(parseSignalMsg({ kind: 'ice', id: 'abcdefgh.3', c: [{ candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0, junk: 1 }] })).toEqual({
      kind: 'ice',
      id: 'abcdefgh.3',
      c: [{ candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 }],
    });
    expect(parseSignalMsg({ kind: 'bye', id: 'abcdefgh.4', reason: 'unpair' })).toEqual({ kind: 'bye', id: 'abcdefgh.4', reason: 'unpair' });
    const bad: unknown[] = [
      { kind: 'hello', id: 'x', peer: 'abcdefgh', epoch: 0 },
      { kind: 'hello', id: 'abcdefgh.1', peer: 'ABC', epoch: 0 },
      { kind: 'offer', id: 'abcdefgh.2', sdp: '' },
      { kind: 'offer', id: 'abcdefgh.2', sdp: 'x'.repeat(20_000) },
      { kind: 'ice', id: 'abcdefgh.3', c: [{ candidate: 7 }] },
      { kind: 'ice', id: 'abcdefgh.3', c: 'candidate:1' },
      { kind: 'teleport', id: 'abcdefgh.5' },
    ];
    for (const raw of bad) expect(parseSignalMsg(raw), JSON.stringify(raw)).toBeNull();
  });
});

describe('correctPress', () => {
  const est = { offsetMs: 5000, rttMs: 40, samples: 8 };

  it('moves a phone time onto the local clock', () => {
    expect(correctPress(15_000, 10_300, est, 2000)).toEqual({ t: 10_000, lagMs: 300, clamped: false });
  });

  it('uses the arrival time when there is no estimate yet', () => {
    expect(correctPress(15_000, 10_300, null, 2000)).toEqual({ t: 10_300, lagMs: 0, clamped: false });
  });

  it('never puts a press in the future or too far back', () => {
    expect(correctPress(15_400, 10_300, est, 2000)).toEqual({ t: 10_300, lagMs: 0, clamped: true });
    expect(correctPress(5000, 10_300, est, 2000)).toEqual({ t: 8300, lagMs: 2000, clamped: true });
  });
});

/** Fast timings so a whole reconnect takes milliseconds. */
const FAST: Partial<LinkTiming> = {
  pollMs: 5,
  pollMaxMs: 20,
  fastForMs: 60_000,
  heartbeatMs: 25,
  deadMs: 150,
  syncEveryMs: 60_000,
  pingTimeoutMs: 200,
  negotiateTimeoutMs: 1500,
  helloRetryMs: 400,
  helloRetryMaxMs: 1600,
  iceBatchMs: 3,
  byeMs: 5,
};

const BASE = 'https://halfnod.test';
/** The phone's clock runs this far ahead of the computer's. */
const PHONE_AHEAD_MS = 4321.5;
const hostNow = (): number => performance.timeOrigin + performance.now();
const phoneNow = (): number => hostNow() + PHONE_AHEAD_MS;

interface Rig {
  net: FakeNet;
  log: SignalLog;
  room: string;
  hosts: { host: Host; statuses: HostStatus[]; presses: HostPress[]; goals: string[] }[];
  phones: { remote: Remote; statuses: RemoteStatus[] }[];
  host(): Rig['hosts'][number];
  phone(): Rig['phones'][number];
}

let rig: Rig;

function makeRig(): Rig {
  const net = fakeNet(1);
  const log: SignalLog = { posts: [] };
  const fetch = signalFetch(log);
  const RTCPeerConnection = fakePeerClass(net);
  const r: Rig = {
    net,
    log,
    room: randomId(),
    hosts: [],
    phones: [],
    host() {
      const entry = { host: null as unknown as Host, statuses: [] as HostStatus[], presses: [] as HostPress[], goals: [] as string[] };
      entry.host = createHost({
        base: BASE,
        room: r.room,
        fetch,
        RTCPeerConnection,
        now: hostNow,
        timing: FAST,
        onStatus: (s) => entry.statuses.push(s),
        onPress: (p) => entry.presses.push(p),
        onGoal: (text) => entry.goals.push(text),
      });
      r.hosts.push(entry);
      return entry;
    },
    phone() {
      const entry = { remote: null as unknown as Remote, statuses: [] as RemoteStatus[] };
      entry.remote = createRemote({ base: BASE, room: r.room, fetch, RTCPeerConnection, now: phoneNow, timing: FAST, onStatus: (s) => entry.statuses.push(s) });
      r.phones.push(entry);
      return entry;
    },
  };
  return r;
}

beforeEach(() => {
  setKV(memoryKV());
  rig = makeRig();
});

afterEach(async () => {
  for (const p of rig.phones) p.remote.stop();
  for (const h of rig.hosts) await h.host.stop();
  setKV(null);
});

const connected = (h: Host, p: Remote): boolean => h.status().state === 'connected' && p.status().state === 'connected';
const synced = (h: Host): boolean => h.status().offsetMs !== null;

describe('host and phone over the mailbox', () => {
  it('pairs, syncs clocks and corrects a press that arrives 300 ms late', async () => {
    const { host, presses } = rig.host();
    const { remote } = rig.phone();
    await until(() => connected(host, remote) && synced(host), 'link and clock sync');

    const s = host.status();
    expect(Math.abs((s.offsetMs ?? 0) - PHONE_AHEAD_MS)).toBeLessThan(5);
    expect(s.oneWayMs).toBeLessThan(20);

    const tPhone = phoneNow();
    await sleep(300);
    expect(remote.press(tPhone)).toBe(true);
    await until(() => presses.length === 1, 'the press');

    const p = presses[0];
    expect(p.synced).toBe(true);
    expect(p.tPhone).toBe(tPhone);
    expect(Math.abs(p.tPress - (tPhone - PHONE_AHEAD_MS))).toBeLessThan(5);
    expect(p.lagMs).toBeGreaterThanOrEqual(295);
    expect(p.lagMs).toBeLessThan(400);
  });

  it('carries a goal said on the phone, cut to the limit', async () => {
    const { host, goals, presses } = rig.host();
    const { remote } = rig.phone();
    expect(remote.goal('restaurants in Paris')).toBe(false);
    await until(() => connected(host, remote), 'link');

    expect(remote.goal('  restaurants in   Paris ')).toBe(true);
    expect(remote.goal('   ')).toBe(false);
    const long = Array.from({ length: 100 }, (_, i) => `w${i}`).join(' ');
    expect(remote.goal(long)).toBe(true);
    await until(() => goals.length === 2, 'the goals');
    expect(goals[0]).toBe('restaurants in Paris');
    expect(goals[1].length).toBeLessThanOrEqual(GOAL_MAX_CHARS);
    expect(long.startsWith(goals[1])).toBe(true);
    // A goal is not a press.
    expect(presses).toHaveLength(0);
  });

  it('works when the phone opens the link before the computer is listening', async () => {
    const { remote } = rig.phone();
    await sleep(60);
    expect(remote.status().state).toBe('connecting');
    const { host } = rig.host();
    await until(() => connected(host, remote), 'link');
  });

  it('reconnects after a network outage without pairing again', async () => {
    const { host, statuses } = rig.host();
    const { remote } = rig.phone();
    await until(() => connected(host, remote), 'first link');
    const roomPosts = () => rig.log.posts.filter((room) => room === rig.room).length;
    const before = roomPosts();

    rig.net.cut = true;
    await until(() => host.status().state === 'disconnected', 'the computer to notice');
    expect(statuses.some((st) => st.state === 'disconnected')).toBe(true);
    await until(() => remote.status().state === 'reconnecting', 'the phone to notice');

    rig.net.cut = false;
    await until(() => connected(host, remote), 'link again');
    // The pairing room only carried the phone's hellos; offers and candidates went to attempt rooms.
    expect(roomPosts() - before).toBeLessThanOrEqual(3);
    expect(rig.log.posts.length).toBeLessThan(50);
  });

  it('lets go when the phone page is hidden and comes back when it is shown', async () => {
    const { host } = rig.host();
    const { remote } = rig.phone();
    await until(() => connected(host, remote), 'link');

    remote.pause();
    expect(remote.status().state).toBe('paused');
    // The bye arrives at once: no waiting for the heartbeat to time out.
    await until(() => host.status().state === 'disconnected', 'bye', 100);
    expect(remote.press()).toBe(false);

    remote.resume();
    await until(() => connected(host, remote), 'link after resume');
    expect(remote.press()).toBe(true);
  });

  it('reconnects when the computer side restarts on the same room', async () => {
    const first = rig.host();
    const { remote } = rig.phone();
    await until(() => connected(first.host, remote), 'link');

    await first.host.stop();
    await until(() => remote.status().state !== 'connected', 'the phone to notice');
    const second = rig.host();
    await until(() => connected(second.host, remote), 'link to the new host');
  });

  it('a phone page that reloads replaces the old one', async () => {
    const { host } = rig.host();
    const old = rig.phone();
    await until(() => connected(host, old.remote), 'link');
    old.remote.stop();
    const fresh = rig.phone();
    await until(() => connected(host, fresh.remote), 'link to the reloaded page');
  });

  it('one phone at a time: a second page waits its turn instead of fighting the first', async () => {
    const { host } = rig.host();
    const first = rig.phone();
    await until(() => connected(host, first.remote), 'first phone');
    const second = rig.phone();
    await sleep(300);
    expect(first.remote.status().state).toBe('connected');
    expect(second.remote.status().state).toBe('connecting');
    // The waiting page only repeats its hello now and then (400, 800, 1600 ms here).
    expect(rig.log.posts.filter((room) => room === rig.room).length).toBeLessThanOrEqual(4);

    first.remote.pause();
    await until(() => connected(host, second.remote), 'the second phone once the first lets go');
    first.remote.resume();
    await sleep(300);
    expect(second.remote.status().state).toBe('connected');
    expect(first.remote.status().state).not.toBe('connected');
  });

  it('unpairing ends the phone page, and a stale link stays ended', async () => {
    const { host } = rig.host();
    const { remote } = rig.phone();
    await until(() => connected(host, remote), 'link');
    await host.stop('unpair');
    await until(() => remote.status().state === 'ended', 'the phone to end');

    const late = rig.phone();
    await until(() => late.remote.status().state === 'ended', 'a late phone to see the pairing is over');
  });
});
