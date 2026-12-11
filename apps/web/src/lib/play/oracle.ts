import {
  keyboardCost,
  keyboardWithCompletionCost,
  pages,
  rowColCost,
  type Cost,
  type ScanItem,
} from '@halfnod/engine';
import { CMD, ITEM, chipsFor, isVisibleOption, normValue, selectOptions, typeable, type DeckCard } from './menus';
import { leavesOf, type PlaySession } from './session';

/**
 * The perfect presser: which item to press now, given what the session shows. Drives the "Watch it"
 * autoplay, the unit tests that check the benchmark's costs, and the page's test hook.
 */
export type Move = { kind: 'press'; index: number } | { kind: 'resume' } | { kind: 'wait' };

function chipCost(chips: string[], value: string, fallback: Cost): number {
  const v = normValue(value);
  const i = chips.findIndex((c) => normValue(c) === v);
  return i >= 0 ? i + 1 : chips.length + 1 + fallback.steps;
}

/** Steps to reach leaf `id` through nested groups, or Infinity. */
function pathCost(items: ScanItem[], id: string): number {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.id === id) return i + 1;
    if (it.children && leavesOf(it).some((l) => l.id === id)) return i + 1 + pathCost(it.children, id);
  }
  return Infinity;
}

/**
 * The target a perfect presser goes for when a step has several: the cheapest one counting the scan and
 * the entry (the benchmark's `cheapest`, first on ties).
 */
export function bestTarget(s: PlaySession, menu: ScanItem[]): number {
  const m = s.stepModel;
  let best = m.targets[0];
  let bestCost = Infinity;
  for (const t of m.targets) {
    const el = m.cands[t];
    let reach: number;
    let entry = 0;
    if (s.mode === 'halfnod') {
      reach = pathCost(menu, `el:${el.id}`);
      if (m.op !== 'CLICK') {
        let chips = chipsFor(m.values[t], s.goal);
        if (m.op === 'SELECT') chips = chips.filter((c) => isVisibleOption(el.text, c));
        const fallback =
          m.op === 'TYPE' ? keyboardWithCompletionCost(m.value, s.vocabulary) : { steps: selectOptions(el.text, m.value).findIndex((o) => normValue(o) === normValue(m.value)) + 1, presses: 1 };
        entry = chipCost(chips, m.value, fallback);
      }
    } else {
      reach = rowColCost(m.cands, el.id).steps;
      if (m.op === 'TYPE') entry = keyboardCost(m.value).steps;
      if (m.op === 'SELECT') entry = selectOptions(el.text, m.value).findIndex((o) => normValue(o) === normValue(m.value)) + 1;
    }
    if (reach + entry < bestCost) {
      bestCost = reach + entry;
      best = t;
    }
  }
  return best;
}

function indexOfLeaf(level: ScanItem[], id: string): number {
  return level.findIndex((it) => it.id === id || (it.children !== undefined && leavesOf(it).some((l) => l.id === id)));
}

function keyIndex(level: ScanItem[], key: string): number {
  return level.findIndex(
    (it) =>
      (it.payload as { key?: string } | undefined)?.key === key ||
      (it.children !== undefined && it.children.some((c) => (c.payload as { key?: string } | undefined)?.key === key)),
  );
}

function keyboardMove(s: PlaySession, level: ScanItem[], path: string[]): number {
  const gold = typeable(s.stepModel.value);
  const buf = s.typed;
  const onTrack = gold.startsWith(buf) || (buf.endsWith(' ') && buf.trimEnd() === gold);
  if (!onTrack) return path.length === 0 ? level.findIndex((it) => it.id === ITEM.kbDelete) : -1;
  if (path.length === 0) {
    const start = buf.lastIndexOf(' ') + 1;
    if (buf.length > start) {
      const end = gold.indexOf(' ', start);
      const word = gold.slice(start, end < 0 ? gold.length : end);
      const c = level.findIndex((it) => (it.payload as { complete?: string } | undefined)?.complete === word);
      if (c >= 0) return c;
    }
  }
  const key = buf.length >= gold.length ? '\n' : gold[buf.length];
  if (path.length === 0) {
    const letters = level.findIndex((it) => it.id === ITEM.kbLetters);
    if (letters >= 0) return letters;
  }
  return keyIndex(level, key);
}

export function nextMove(s: PlaySession): Move {
  if (!s.interactive) return { kind: 'wait' };
  const st = s.scanState();
  if (st.paused) return { kind: 'resume' };
  const level = st.level;
  const m = s.stepModel;
  let index = -1;
  switch (s.flowKind) {
    case 'main': {
      if (st.path.length === 0) {
        index = level.findIndex((it) => it.kind === 'value' && s.cardMatches(it.payload as DeckCard));
        if (index >= 0) break;
      }
      const t = bestTarget(s, s.mode === 'halfnod' ? s.mainMenuItems : level);
      const id = `el:${m.cands[t].id}`;
      if (s.mode === 'rowcol' && st.path.length === 0) {
        const pageOf = pages(m.cands).findIndex((p) => p.some((el) => el.id === m.cands[t].id));
        if (pageOf !== s.page) {
          index = level.findIndex((it) => it.id === CMD.nextPage);
          break;
        }
      }
      index = indexOfLeaf(level, id);
      break;
    }
    case 'chips':
    case 'options': {
      const v = normValue(m.value);
      index = level.findIndex((it) => it.kind === 'chip' && normValue((it.payload as { value?: string } | undefined)?.value ?? it.label) === v);
      if (index < 0) index = level.findIndex((it) => it.id === ITEM.chipsKeyboard || it.id === ITEM.chipsOptions);
      break;
    }
    case 'keyboard':
      index = keyboardMove(s, level, st.path);
      break;
    default:
      return { kind: 'wait' };
  }
  return index >= 0 ? { kind: 'press', index } : { kind: 'wait' };
}
