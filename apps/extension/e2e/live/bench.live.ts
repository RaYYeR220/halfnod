import { chromium, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {} from '../harness';
import { EXTENSION_DIR } from '../harness';
import { Oracle, type GoldAction } from './oracle';
import { TASKS, type LiveTask } from './tasks';

/**
 * Live benchmark: each task on its live site, once in row-column mode and once in Halfnod mode (page tree
 * with value cards, goal given through the phone's goal message), driven by the oracle presser. Steps,
 * presses and time come from the extension's own session log. Results go to field/live-bench.{json,md}.
 *
 *   pnpm bench:live                      all tasks, both modes
 *   pnpm bench:live -- --grep wikipedia  one task
 *   DRY=1 pnpm bench:live                only check the gold paths on the live sites (no extension)
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const FIELD = path.resolve(here, '../../../../field');
const SHOTS = path.resolve(here, '../../test-results/live');
const INTERVAL_MS = Number(process.env.HN_INTERVAL_MS ?? 1000);
const VIEWPORT = { width: 1440, height: 800 };
const MODES = (process.env.HN_MODES ?? 'rowcol,halfnod').split(',') as ('rowcol' | 'halfnod')[];
const ACTION_LIMIT_MS = { rowcol: 8 * 60_000, halfnod: 5 * 60_000 };
const LABEL = 'oracle presser on live sites, Dec 11/12';

type LogEvent = { t: number; kind: string; task?: string; [k: string]: unknown };

interface ActionResult {
  name: string;
  op: string;
  steps: number;
  presses: number;
  seconds: number;
  /** How the last press of the action was made: value card, chip, keyboard, option, or the element itself. */
  via: string;
  notes: string[];
}

interface RunResult {
  mode: 'rowcol' | 'halfnod';
  completed: boolean;
  /** From Start task to the last gold action (the Finish task presses are left out). */
  steps: number | null;
  presses: number | null;
  seconds: number | null;
  /** Including opening the Goal menu and pressing Finish task, as the exported session summary counts. */
  withFinish: { steps: number; presses: number; seconds: number } | null;
  actions: ActionResult[];
  ai: { calls: number; ok: number; failed: Record<string, number>; medianMs: number | null; maxMs: number | null };
  valueCards: number;
  chips: number;
  /** Presses on Next page (the target was below what is scanned). */
  nextPages: number;
  extraActions: number;
  intervalMs: number;
  at: string;
  error?: string;
}

let context: BrowserContext;
let worker: Worker;

if (!process.env.DRY) test.describe.configure({ mode: 'serial' });

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
  mkdirSync(FIELD, { recursive: true });
});

/**
 * A fresh browser profile for every run: sites remember things (arXiv keeps the last sort order, weather
 * sites the last city), and the second run of a task must not start where the first one ended.
 */
test.beforeEach(async () => {
  const args = process.env.DRY ? [] : [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`];
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: !process.env.HEADED,
    viewport: VIEWPORT,
    locale: 'en-GB',
    timezoneId: 'Europe/Warsaw',
    args,
  });
  if (process.env.DRY) return;
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
});

test.afterEach(async () => {
  await context?.close();
});

async function setSettings(patch: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (s) => {
    const cur = ((await chrome.storage.local.get('settings')).settings ?? {}) as Record<string, unknown>;
    await chrome.storage.local.set({ settings: { ...cur, ...s } });
  }, patch);
}

async function open(task: LiveTask): Promise<Page> {
  const page = await context.newPage();
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(task.startUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      break;
    } catch (e) {
      if (i === 2) throw e;
    }
  }
  await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(2500);
  await task.setup?.(page);
  await page.waitForTimeout(800);
  return page;
}

/** Does what Halfnod's perform() does, without the extension: checks that the gold path works on the live site. */
async function dryAct(page: Page, a: GoldAction): Promise<void> {
  const el = a.target(page).first();
  await el.waitFor({ state: 'attached', timeout: 15_000 });
  await el.evaluate(
    (node, { op, value }) => {
      node.scrollIntoView({ block: 'center' });
      const setValue = (v: string) => {
        for (let p = Object.getPrototypeOf(node); p; p = Object.getPrototypeOf(p)) {
          const d = Object.getOwnPropertyDescriptor(p, 'value');
          if (d?.set) {
            d.set.call(node, v);
            return;
          }
        }
      };
      if (op === 'CLICK') {
        // The same events Halfnod's click sends.
        const r = node.getBoundingClientRect();
        const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
        const ptr = (t: string) => new PointerEvent(t, { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: t === 'pointerdown' ? 1 : 0 });
        node.dispatchEvent(ptr('pointerover'));
        node.dispatchEvent(new MouseEvent('mouseover', init));
        node.dispatchEvent(ptr('pointerdown'));
        node.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
        (node as HTMLElement).focus?.({ preventScroll: true });
        node.dispatchEvent(ptr('pointerup'));
        node.dispatchEvent(new MouseEvent('mouseup', init));
        (node as HTMLElement).click();
        return;
      }
      (node as HTMLElement).focus?.();
      if (op === 'SELECT') {
        const opt = Array.from((node as HTMLSelectElement).options).find((o) => o.text.trim().toLowerCase() === value.toLowerCase());
        if (!opt) throw new Error(`no option ${value}`);
        setValue(opt.value);
      } else setValue(value);
      node.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value, inputType: 'insertText' }));
      node.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { op: a.op, value: a.value ?? '' },
  );
  const end = Date.now() + 20_000;
  while (Date.now() < end) {
    if (await a.done(page).catch(() => false)) {
      // A person (or Halfnod's scan) never acts on a page that is still loading.
      await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      return;
    }
    await page.waitForTimeout(300);
  }
  throw new Error(`${a.name}: not done`);
}

async function tabIdOf(page: Page): Promise<number> {
  for (let i = 0; i < 20; i++) {
    const id = await worker.evaluate(async (url) => {
      const tabs = await chrome.tabs.query({});
      return (tabs.find((t) => t.url === url) ?? tabs.find((t) => t.active))?.id ?? null;
    }, page.url());
    if (id !== null) return id;
    await page.waitForTimeout(250);
  }
  throw new Error('tab not found');
}

async function activate(page: Page, tabId: number): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const st = await worker
      .evaluate((id) => chrome.tabs.sendMessage(id, { type: 'set-active', active: true }).catch(() => null), tabId)
      .catch(() => null);
    if (st && (st as { active?: boolean }).active) return;
    await page.waitForTimeout(500);
  }
  throw new Error('Halfnod did not turn on');
}

function panelFlow(page: Page): Promise<string> {
  return page.evaluate(() => (document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector<HTMLElement>('.hn-panel')?.dataset.flow ?? ''));
}

function taskRunning(page: Page): Promise<boolean> {
  return page.evaluate(() => Boolean(document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector('.hn-task')));
}

async function readLog(): Promise<LogEvent[]> {
  return worker.evaluate(async () => ((await chrome.storage.local.get('sessionLog')).sessionLog ?? []) as LogEvent[]);
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function metrics(events: LogEvent[], gold: GoldAction[], notes: string[][], vias: string[]): Omit<RunResult, 'mode' | 'completed' | 'intervalMs' | 'at'> {
  const start = events.find((e) => e.kind === 'task-start');
  const stop = events.find((e) => e.kind === 'task-stop');
  const acts = events.filter((e) => e.kind === 'action');
  const t0 = start?.t ?? events[0]?.t ?? 0;
  const count = (kind: string, from: number, to: number) => events.filter((e) => e.kind === kind && e.t > from && e.t <= to).length;
  const actions: ActionResult[] = [];
  let from = t0;
  // Each gold action ends at its own action event; extra action events (mistakes) would shift this.
  for (let i = 0; i < gold.length; i++) {
    const end = acts[i]?.t;
    if (end === undefined) break;
    actions.push({
      name: gold[i].name,
      op: gold[i].op,
      steps: count('step', from, end),
      presses: count('press', from, end),
      seconds: Math.round((end - from) / 100) / 10,
      via: vias[i] ?? '',
      notes: notes[i] ?? [],
    });
    from = end;
  }
  const last = acts[gold.length - 1]?.t ?? null;
  const ai = events.filter((e) => e.kind === 'ai');
  const failed: Record<string, number> = {};
  for (const e of ai.filter((x) => x.ok === false)) failed[String(e.reason ?? 'unknown')] = (failed[String(e.reason ?? 'unknown')] ?? 0) + 1;
  const ms = ai.filter((e) => e.ok === true && typeof e.ms === 'number').map((e) => e.ms as number);
  const selects = events.filter((e) => e.kind === 'select');
  return {
    steps: last === null ? null : count('step', t0, last),
    presses: last === null ? null : count('press', t0, last),
    seconds: last === null ? null : Math.round((last - t0) / 100) / 10,
    withFinish: stop ? { steps: count('step', t0, stop.t), presses: count('press', t0, stop.t), seconds: Math.round((stop.t - t0) / 100) / 10 } : null,
    actions,
    ai: { calls: ai.length, ok: ai.length - Object.values(failed).reduce((s, n) => s + n, 0), failed, medianMs: median(ms), maxMs: ms.length ? Math.max(...ms) : null },
    valueCards: selects.filter((e) => /^(value|deck):/.test(String(e.id))).length,
    chips: selects.filter((e) => e.flow === 'chips' && String(e.id).startsWith('chip:')).length,
    nextPages: selects.filter((e) => e.id === 'cmd:next-page' && (last === null || e.t <= last)).length,
    extraActions: Math.max(0, acts.length - gold.length),
  };
}

function viaOf(o: Oracle, from: number): string {
  const last = [...o.presses.slice(from)].reverse().find((p) => p.final);
  if (!last) return '';
  if (last.itemKind === 'value' || last.itemKind === 'deck') return 'value card';
  if (last.flow === 'keyboard') return 'keyboard';
  if (last.flow === 'chips') return last.id.startsWith('opt:') ? 'option' : 'chip';
  return 'element';
}

function load(): { label: string; setup: Record<string, unknown>; tasks: Record<string, unknown>[] } {
  const file = path.join(FIELD, 'live-bench.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  return { label: LABEL, setup: {}, tasks: [] };
}

function save(task: LiveTask, run: RunResult): void {
  const doc = load();
  doc.label = LABEL;
  doc.setup = {
    browser: 'Playwright Chromium (headless), 1440×800 viewport, en-GB, Europe/Warsaw',
    extension: 'apps/extension e2e build (same code as release; its panel also says which elements each item holds)',
    rankingApi: 'https://halfnod.vercel.app/api/rank (production, model openai-gpt-6-luna)',
    presser:
      'oracle: knows the gold path, presses the moment the item leading to the next gold action is lit (two frames), through the tab press message phone presses use, stamped with that moment',
    oneSwitch: true,
    halfnod: 'ui tree (value cards only when confident), goal sent as a phone goal message right after Start task',
    rowcol: 'standard row-column scanning, scanning keyboard for typing, option lists in page order',
    loopsBeforePause: 3,
    counting: 'steps and presses from the session log, Start task to the last gold action; withFinish adds Goal… → Finish task',
  };
  let entry = doc.tasks.find((t) => t.id === task.id) as Record<string, unknown> | undefined;
  if (!entry) {
    entry = { id: task.id };
    doc.tasks.push(entry);
  }
  Object.assign(entry, {
    site: task.site,
    task: task.task,
    startUrl: task.startUrl,
    goal: task.goal,
    gold: task.gold().map((a) => ({ name: a.name, op: a.op, ...(a.value !== undefined ? { value: a.value } : {}) })),
  });
  const runs = ((entry.runs as Record<string, RunResult> | undefined) ?? {}) as Record<string, RunResult>;
  runs[run.mode] = run;
  entry.runs = runs;
  doc.tasks.sort((a, b) => TASKS.findIndex((t) => t.id === a.id) - TASKS.findIndex((t) => t.id === b.id));
  writeFileSync(path.join(FIELD, 'live-bench.json'), `${JSON.stringify(doc, null, 2)}\n`);
  writeFileSync(path.join(FIELD, 'live-bench.md'), table(doc));
}

function table(doc: { tasks: Record<string, unknown>[] }): string {
  const fmt = (r: RunResult | undefined, k: 'steps' | 'presses' | 'seconds') => (r && r.completed && r[k] !== null ? String(r[k]) : r ? '—' : '');
  const lines = [
    `# Live benchmark: ${LABEL}`,
    '',
    `A perfect single-switch user (it always presses at the right moment) on six live websites, one run per mode, ${INTERVAL_MS / 1000} s per item. Steps are highlight moves, presses are switch presses, both read from the extension's own session log from Start task to the last action. Halfnod got the goal as a phone goal message. These complement the Mind2Web benchmark; they are not user results.`,
    '',
    'Each run starts from a fresh browser profile (sites remember sort orders and recent searches). One run per mode on live pages that change: an earlier set of runs gave 90 instead of 64 row-column steps on Wikipedia, so read single-task differences with care. Model latency is the time to a usable answer from the production ranking API.',
    '',
    '| Task | Site | Actions | Row-column steps | Halfnod steps | Row-column presses | Halfnod presses | Row-column s | Halfnod s |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ];
  const tot = { rs: 0, hs: 0, rp: 0, hp: 0, rt: 0, ht: 0, n: 0 };
  for (const t of doc.tasks) {
    const runs = (t.runs ?? {}) as Record<string, RunResult>;
    const r = runs.rowcol;
    const h = runs.halfnod;
    lines.push(
      `| ${t.id} | ${t.site} | ${(t.gold as unknown[]).length} | ${fmt(r, 'steps')} | ${fmt(h, 'steps')} | ${fmt(r, 'presses')} | ${fmt(h, 'presses')} | ${fmt(r, 'seconds')} | ${fmt(h, 'seconds')} |`,
    );
    if (r?.completed && h?.completed && r.steps !== null && h.steps !== null) {
      tot.n++;
      tot.rs += r.steps;
      tot.hs += h.steps;
      tot.rp += r.presses ?? 0;
      tot.hp += h.presses ?? 0;
      tot.rt += r.seconds ?? 0;
      tot.ht += h.seconds ?? 0;
    }
  }
  if (tot.n > 0) {
    lines.push(
      `| **Total (${tot.n} tasks done in both)** | | | **${tot.rs}** | **${tot.hs}** | **${tot.rp}** | **${tot.hp}** | **${Math.round(tot.rt)}** | **${Math.round(tot.ht)}** |`,
    );
  }
  lines.push('', '## Per task', '');
  for (const t of doc.tasks) {
    const runs = (t.runs ?? {}) as Record<string, RunResult>;
    const h = runs.halfnod;
    const r = runs.rowcol;
    const bits: string[] = [];
    if (h) {
      bits.push(
        `Halfnod: ${h.completed ? 'done' : `not done (${h.error ?? 'stopped'})`}; ${h.valueCards} value card${h.valueCards === 1 ? '' : 's'}, ${h.chips} chip${h.chips === 1 ? '' : 's'}, ${h.nextPages} Next page; model ${h.ai.ok}/${h.ai.calls} answers used${h.ai.medianMs !== null ? `, median ${(h.ai.medianMs / 1000).toFixed(1)} s` : ''}${Object.keys(h.ai.failed).length ? ` (unused: ${Object.entries(h.ai.failed).map(([k, n]) => `${n} ${k}`).join(', ')})` : ''}.`,
      );
    }
    if (r) bits.push(`Row-column: ${r.completed ? 'done' : `not done (${r.error ?? 'stopped'})`}; ${r.nextPages} Next page.`);
    lines.push(`- **${t.id}** (${(t.gold as { name: string }[]).map((g) => g.name).join(' → ')}). ${bits.join(' ')}`);
  }
  lines.push('', 'Per-action steps, presses and seconds are in `live-bench.json`.', '');
  return `${lines.join('\n')}\n`;
}

for (const task of TASKS) {
  if (process.env.DRY) {
    test(`dry ${task.id}`, async () => {
      const page = await open(task);
      for (const a of task.gold()) await dryAct(page, a);
      await page.screenshot({ path: path.join(SHOTS, `dry-${task.id}.png`) });
      await page.close();
    });
    continue;
  }
  for (const mode of MODES) {
    test(`${task.id} ${mode}`, async () => {
      const run: RunResult = {
        mode,
        completed: false,
        steps: null,
        presses: null,
        seconds: null,
        withFinish: null,
        actions: [],
        ai: { calls: 0, ok: 0, failed: {}, medianMs: null, maxMs: null },
        valueCards: 0,
        chips: 0,
        nextPages: 0,
        extraActions: 0,
        intervalMs: INTERVAL_MS,
        at: new Date().toISOString(),
      };
      await setSettings({ mode, ui: 'tree', switches: 1, intervalMs: INTERVAL_MS, loopsBeforePause: 3, ai: true });
      const page = await open(task);
      const tabId = await tabIdOf(page);
      await activate(page, tabId);
      const oracle = new Oracle(page, worker, tabId);
      const gold = task.gold();
      const notes: string[][] = [];
      const vias: string[] = [];
      let taskId: string | null = null;
      try {
        await oracle.idle();
        await oracle.choose('cmd:goal', async () => (await panelFlow(page)) === 'goal');
        await oracle.choose('task:start', () => taskRunning(page));
        taskId = await worker.evaluate(async (id) => {
          const st = (await chrome.storage.session.get(`tab:${id}`))[`tab:${id}`] as { task?: { id: string } } | undefined;
          return st?.task?.id ?? null;
        }, tabId);
        if (mode === 'halfnod') {
          await worker.evaluate(({ id, text }) => chrome.tabs.sendMessage(id, { type: 'goal', text, src: 'voice' }), { id: tabId, text: task.goal });
        }
        for (let i = 0; i < gold.length; ) {
          const from = oracle.presses.length;
          await page.screenshot({ path: path.join(SHOTS, `${task.id}-${mode}-${i + 1}.png`) }).catch(() => undefined);
          const r = await oracle.perform(gold.slice(i), ACTION_LIMIT_MS[mode]);
          const via = viaOf(oracle, from);
          for (let k = 0; k < r.done; k++) {
            notes.push(k === 0 ? r.notes : ['done by the same card as the action before']);
            vias.push(r.done > 1 ? 'value card (several actions)' : via);
          }
          i += r.done;
        }
        await page.screenshot({ path: path.join(SHOTS, `${task.id}-${mode}-end.png`) }).catch(() => undefined);
        await oracle.choose('cmd:goal', async () => (await panelFlow(page)) === 'goal');
        await oracle.choose('task:stop', async () => !(await taskRunning(page)));
        run.completed = true;
      } catch (e) {
        run.error = e instanceof Error ? e.message.split('\n')[0] : String(e);
        await page.screenshot({ path: path.join(SHOTS, `${task.id}-${mode}-fail.png`) }).catch(() => undefined);
      }
      // The page and the background each hold events for up to a few seconds before writing them.
      await page.waitForTimeout(4500);
      const all = await readLog();
      const events = all.filter((e) => taskId !== null && e.task === taskId);
      if (process.env.HN_DEBUG) writeFileSync(path.join(SHOTS, `${task.id}-${mode}-log.json`), JSON.stringify({ taskId, all: all.slice(-400) }, null, 1));
      Object.assign(run, metrics(events, gold, notes, vias));
      if (run.completed && run.steps === null) run.completed = false;
      save(task, run);
      console.log(
        `${task.id} ${mode}: ${run.completed ? 'done' : `FAILED (${run.error})`} steps=${run.steps} presses=${run.presses} s=${run.seconds} ai=${JSON.stringify(run.ai)} cards=${run.valueCards} chips=${run.chips}`,
      );
      await page.close();
    });
  }
}

