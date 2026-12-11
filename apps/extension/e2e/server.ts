import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import * as signal from '../../web/src/app/api/signal/route';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures');

/** The phone stand-in page's script: the site's link code, bundled for the browser. */
let phoneJs: Promise<string> | null = null;
function phoneScript(): Promise<string> {
  phoneJs ??= build({
    entryPoints: [path.join(HERE, 'phone-harness.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'chrome120',
    logLevel: 'silent',
  }).then((r) => r.outputFiles[0].text);
  return phoneJs;
}

/** Runs the site's real /api/signal handlers (with their in-memory store) behind node:http. */
async function signalRoute(req: IncomingMessage, url: URL): Promise<Response> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const init: RequestInit = { method: req.method, headers };
  if (req.method === 'POST') init.body = await body(req);
  const request = new Request(url, init);
  if (req.method === 'POST') return signal.POST(request);
  if (req.method === 'OPTIONS') return signal.OPTIONS(request);
  return signal.GET(request);
}

/** 'malformed-once': the model's first answer is unreadable (status malformed), later ones are fine. */
export type RankMode = 'ok' | 'budget' | 'malformed-once';

interface Cand {
  idx: number;
  el: { text: string; tag: string };
}

export interface RankRequest {
  goal: string | null;
  prev: string[];
  cands: Cand[];
  host: string;
}

export interface MockServer {
  url: string;
  /** Every body POSTed to /api/rank, in order. */
  requests: RankRequest[];
  /** What /api/rank answers: a ranking that puts `favour` first, or 429 budget. */
  mode: RankMode;
  favour: RegExp;
  close(): Promise<void>;
}

function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (s += c));
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

/** Serves e2e/fixtures, a stand-in for POST /api/rank, the real /api/signal and the phone stand-in. */
export async function startServer(): Promise<MockServer> {
  const state: Omit<MockServer, 'url' | 'close'> = { requests: [], mode: 'ok', favour: /add to cart/i };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (url.pathname === '/api/signal') {
      const r = await signalRoute(req, url);
      res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/phone.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(await phoneScript());
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/rank') {
      const parsed = JSON.parse(await body(req)) as RankRequest;
      state.requests.push(parsed);
      if (state.mode === 'budget') {
        res.writeHead(429, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'budget' }));
        return;
      }
      if (state.mode === 'malformed-once') {
        state.mode = 'ok';
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ order: [], probs: [], values: {}, macros: [], status: 'malformed' }));
        return;
      }
      const hit = parsed.cands.find((c) => state.favour.test(c.el.text));
      const order = hit ? [hit.idx] : parsed.cands.slice(0, 1).map((c) => c.idx);
      res
        .writeHead(200, { 'content-type': 'application/json', 'x-halfnod-ms': '5' })
        .end(JSON.stringify({ order, probs: [0.9], values: {}, macros: [], status: 'ok' }));
      return;
    }
    if (req.method === 'GET') {
      const name = path.normalize(url.pathname.replace(/^\/+/, '')).replace(/^(\.\.[/\\])+/, '');
      try {
        const file = await readFile(path.join(FIXTURES, name));
        res.writeHead(200, { 'content-type': name.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }).end(file);
      } catch {
        res.writeHead(404).end('not found');
      }
      return;
    }
    res.writeHead(405).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const mock = state as MockServer;
  mock.url = `http://127.0.0.1:${port}`;
  mock.close = () =>
    new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  return mock;
}
