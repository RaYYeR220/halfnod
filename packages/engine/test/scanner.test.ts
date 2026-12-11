import { describe, expect, it } from 'vitest';
import type { Cost, El, ScanItem, Scanner, ScannerOptions, TreeNode } from '../src/index';
import {
  COMMAND,
  SCAN_HISTORY_MS,
  SOMETHING_ELSE_ID,
  buildHalfnodMenu,
  buildRowColMenu,
  createScanner,
  deckCost,
  defaultCommands,
  optimalTree,
  rowBands,
  rowColCost,
  treeCost,
  treeToItems,
} from '../src/index';

const INTERVAL = 1000;

function item(id: string): ScanItem {
  return { id, kind: 'element', label: id, elId: id };
}

function group(id: string, children: ScanItem[]): ScanItem {
  return { id, kind: 'group', label: id, children };
}

function items(...ids: string[]): ScanItem[] {
  return ids.map(item);
}

function setup(root: ScanItem[], opts: Partial<ScannerOptions> = {}) {
  let t = 0;
  const s = createScanner({ intervalMs: INTERVAL, loopsBeforePause: 3, now: () => t, ...opts });
  s.load(root);
  return {
    s,
    /** Move the fake clock to `to` and tick the scanner there. */
    at(to: number) {
      t = to;
      return s.tick(to);
    },
    /** Move the fake clock without ticking (a press arriving late, a long press ending...). */
    set(to: number) {
      t = to;
    },
  };
}

function highlighted(s: Scanner): string | null {
  const st = s.state();
  return st.paused || st.index < 0 ? null : st.level[st.index].id;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('createScanner: timing', () => {
  it('highlights one item per interval and wraps around', () => {
    const { at } = setup(items('a', 'b', 'c'));
    expect(at(0).index).toBe(0);
    expect(at(999).index).toBe(0);
    expect(at(1000).index).toBe(1);
    expect(at(2500).index).toBe(2);
    expect(at(3000).index).toBe(0);
    expect(at(4100).index).toBe(1);
  });

  it('starts unpaused at the top level', () => {
    const { s } = setup(items('a', 'b'));
    expect(s.state()).toEqual({ path: [], level: items('a', 'b'), index: 0, paused: false, startedAt: 0 });
  });

  it('never goes back in time', () => {
    const { s, at } = setup(items('a', 'b', 'c'));
    at(2100);
    expect(s.tick(1100).index).toBe(2);
  });

  it('rejects a non-positive interval', () => {
    expect(() => createScanner({ intervalMs: 0, loopsBeforePause: 3, now: () => 0 })).toThrow(RangeError);
    expect(() => createScanner({ intervalMs: Number.NaN, loopsBeforePause: 3, now: () => 0 })).toThrow(RangeError);
  });
});

describe('createScanner: press resolution', () => {
  it('selects the highlighted leaf', () => {
    const { s, at } = setup(items('a', 'b', 'c'));
    at(1500);
    expect(s.press(1500)).toEqual({ selected: item('b'), descended: false });
  });

  it('gives a press exactly on a boundary to the item that starts there', () => {
    const early = setup(items('a', 'b', 'c'));
    early.at(1000);
    expect(early.s.press(999.9).selected?.id).toBe('a');

    const exact = setup(items('a', 'b', 'c'));
    exact.at(1000);
    expect(exact.s.press(1000).selected?.id).toBe('b');
  });

  it('resolves a press that arrives 300 ms late to the item highlighted at press time', () => {
    const { s, at, set } = setup(items('a', 'b', 'c'));
    at(2900);
    expect(highlighted(s)).toBe('c');
    at(3200);
    expect(highlighted(s)).toBe('a');
    set(3200);
    expect(s.press(2900)).toEqual({ selected: item('c'), descended: false });
  });

  it('with an injected 300 ms one-way delay always selects what was highlighted at press time', () => {
    for (let tPress = 0; tPress < 9000; tPress += 37) {
      const { s, at } = setup(items('a', 'b', 'c', 'd'));
      at(tPress);
      const shown = highlighted(s);
      at(tPress + 300);
      expect(s.press(tPress).selected?.id).toBe(shown);
    }
  });

  it('descends with a late press into the group that was highlighted at press time', () => {
    const g = group('G', items('x', 'y'));
    const { s, at, set } = setup([item('a'), g, item('c')]);
    at(1950);
    set(2250);
    expect(s.press(1950)).toEqual({ selected: g, descended: true });
    expect(s.state()).toMatchObject({ path: ['G'], index: 0, startedAt: 2250 });
  });

  it('counts a late press even when the scanner paused before it arrived', () => {
    const { s, at, set } = setup(items('a', 'b', 'c'), { loopsBeforePause: 1 });
    at(2900);
    expect(at(3100).paused).toBe(true);
    set(3200);
    expect(s.press(2900).selected?.id).toBe('c');
    expect(s.state().paused).toBe(false);
  });

  it('clamps a press time from the future to now', () => {
    const { s, at } = setup(items('a', 'b', 'c'));
    at(1990);
    expect(s.press(2010).selected?.id).toBe('b');
  });

  it('treats a non-finite press time as now', () => {
    const { s, at } = setup(items('a', 'b', 'c'));
    at(2500);
    expect(s.press(Number.NaN).selected?.id).toBe('c');
  });

  it('drops a press that happened before the current level started', () => {
    const g = group('G', items('x', 'y'));
    const { s, at, set } = setup([item('a'), g]);
    at(1500);
    s.press(1500);
    set(1700);
    expect(s.press(1400)).toEqual({ selected: null, descended: false });
    expect(s.state()).toMatchObject({ path: ['G'], index: 0, startedAt: 1500, paused: false });
  });

  it('drops a press that happened before load replaced the menu', () => {
    const { s, at, set } = setup(items('a', 'b'));
    at(1200);
    s.load(items('p', 'q'));
    set(1400);
    expect(s.press(1100)).toEqual({ selected: null, descended: false });
    expect(s.state()).toMatchObject({ index: 0, startedAt: 1200 });
  });

  it('returns to the top level after a leaf is selected', () => {
    const { s, at } = setup([item('a'), group('G', items('x', 'y', 'z')), item('c')]);
    at(1500);
    s.press(1500);
    at(2600);
    expect(s.press(2600)).toEqual({ selected: item('y'), descended: false });
    expect(s.state()).toMatchObject({ path: [], index: 0, startedAt: 2600, paused: false });
    expect(s.state().level.map((i) => i.id)).toEqual(['a', 'G', 'c']);
  });

  it('reports a command like any other leaf, with its id and kind', () => {
    const menu = buildHalfnodMenu(items('d1'), items('p1', 'p2'), defaultCommands());
    const { s, at } = setup(menu);
    const pauseAt = menu.findIndex((i) => i.id === COMMAND.pause);
    at(pauseAt * INTERVAL + 10);
    const { selected, descended } = s.press(pauseAt * INTERVAL + 10);
    expect(descended).toBe(false);
    expect(selected).toMatchObject({ id: COMMAND.pause, kind: 'command', label: 'Pause' });
  });

  it('selects nothing on an empty level', () => {
    const { s, at } = setup([]);
    expect(at(500)).toMatchObject({ index: -1, paused: false, level: [] });
    expect(s.press(500)).toEqual({ selected: null, descended: false });
    expect(at(60_000).paused).toBe(false);
  });

  it('does not descend into a group without children', () => {
    const { s, at } = setup([item('a'), group('E', [])]);
    at(1500);
    expect(s.press(1500)).toEqual({ selected: null, descended: false });
    expect(s.state().path).toEqual([]);
  });
});

describe('createScanner: levels', () => {
  const g = group('G', items('x', 'y', 'z'));
  const root = [item('a'), g, item('c')];

  it('restarts the scan at index 0 when descending into a group', () => {
    const { s, at } = setup(root);
    at(1500);
    expect(s.press(1500)).toEqual({ selected: g, descended: true });
    expect(s.state()).toEqual({ path: ['G'], level: g.children, index: 0, paused: false, startedAt: 1500 });
    expect(at(2499).index).toBe(0);
    expect(at(2500).index).toBe(1);
    expect(at(4500).index).toBe(0);
  });

  it('back returns to the parent with the group highlighted, then scans on', () => {
    const { s, at } = setup(root);
    at(1500);
    s.press(1500);
    at(2700);
    expect(s.back()).toBe('up');
    expect(s.state()).toEqual({ path: [], level: root, index: 1, paused: false, startedAt: 2700 });
    expect(at(3699).index).toBe(1);
    expect(at(3700).index).toBe(2);
    expect(at(4700).index).toBe(0);
  });

  it('back walks up one level at a time through nested groups', () => {
    const inner = group('I', items('i1', 'i2'));
    const outer = group('O', [item('o1'), inner]);
    const { s, at } = setup([item('a'), outer]);
    at(1100);
    s.press(1100);
    at(2200);
    s.press(2200);
    expect(s.state().path).toEqual(['O', 'I']);
    at(2300);
    expect(s.back()).toBe('up');
    expect(s.state()).toMatchObject({ path: ['O'], index: 1 });
    expect(s.back()).toBe('up');
    expect(s.state()).toMatchObject({ path: [], index: 1 });
  });

  it('back at the top level is an undo marker and restarts the scan', () => {
    const { s, at } = setup(root);
    at(2500);
    expect(s.back()).toBe('undo');
    expect(s.state()).toEqual({ path: [], level: root, index: 0, paused: false, startedAt: 2500 });
  });

  it('load resets the path and restarts at index 0', () => {
    const { s, at } = setup(root);
    at(1500);
    s.press(1500);
    at(1800);
    s.load(items('p', 'q'));
    expect(s.state()).toEqual({ path: [], level: items('p', 'q'), index: 0, paused: false, startedAt: 1800 });
  });
});

describe('createScanner: pausing', () => {
  it('pauses after loopsBeforePause full loops without a press', () => {
    const { at } = setup(items('a', 'b', 'c'), { loopsBeforePause: 3 });
    expect(at(8999)).toMatchObject({ paused: false, index: 2 });
    expect(at(9000)).toMatchObject({ paused: true, index: 0 });
    expect(at(20_000).paused).toBe(true);
  });

  it('the next press after the pause only unpauses and selects nothing', () => {
    const { s, at } = setup(items('a', 'b', 'c'), { loopsBeforePause: 3 });
    at(9500);
    expect(s.press(9500)).toEqual({ selected: null, descended: false });
    expect(s.state()).toMatchObject({ paused: false, index: 0, startedAt: 9500, path: [] });
    expect(at(10_500).index).toBe(1);
  });

  it('defaults loopsBeforePause to 3', () => {
    let t = 0;
    const s = createScanner({ intervalMs: INTERVAL, now: () => t });
    s.load(items('a', 'b'));
    expect(s.tick(5999).paused).toBe(false);
    expect(s.tick(6000).paused).toBe(true);
  });

  it('counts loops in the current level only', () => {
    const { s, at } = setup([item('a'), group('G', items('x', 'y'))], { loopsBeforePause: 2 });
    at(3500);
    s.press(3500);
    expect(at(7499).paused).toBe(false);
    expect(at(7500).paused).toBe(true);
    expect(s.state().path).toEqual(['G']);
  });

  it('pause() stops the highlight until the next press, which only unpauses', () => {
    const { s, at, set } = setup(items('a', 'b', 'c'));
    at(1500);
    s.pause();
    expect(s.state().paused).toBe(true);
    expect(s.historyAt(1400)).toEqual({ itemId: 'b', level: [] });
    expect(s.historyAt(1600)).toBeNull();
    set(1700);
    expect(s.press(1650)).toEqual({ selected: null, descended: false });
    expect(s.state()).toMatchObject({ paused: false, index: 0, startedAt: 1700 });
  });

  it('a press while paused unpauses even if it happened before a reload', () => {
    const { s, at, set } = setup(items('a', 'b'));
    at(1000);
    s.pause();
    at(2000);
    s.load(items('p', 'q'));
    expect(s.state().paused).toBe(true);
    set(2300);
    expect(s.press(1900)).toEqual({ selected: null, descended: false });
    expect(s.state().paused).toBe(false);
  });

  it('load keeps the paused flag as it was', () => {
    const { s, at } = setup(items('a', 'b'), { loopsBeforePause: 1 });
    expect(at(2000).paused).toBe(true);
    s.load(items('p'));
    expect(s.state()).toMatchObject({ paused: true, level: items('p') });
    expect(at(10_000).paused).toBe(true);
  });

  it('never pauses when loopsBeforePause is 0 or Infinity', () => {
    for (const loops of [0, Number.POSITIVE_INFINITY]) {
      const { at } = setup(items('a', 'b'), { loopsBeforePause: loops });
      expect(at(1_000_000).paused).toBe(false);
    }
  });

  it('back unpauses', () => {
    const { s, at } = setup(items('a', 'b'), { loopsBeforePause: 1 });
    expect(at(2500).paused).toBe(true);
    expect(s.back()).toBe('undo');
    expect(s.state()).toMatchObject({ paused: false, index: 0, startedAt: 2500 });
  });
});

describe('createScanner: history', () => {
  it('reports the highlight and level path at a past time', () => {
    const { s, at } = setup([item('a'), group('G', items('x', 'y'))]);
    at(1500);
    s.press(1500);
    at(2700);
    expect(s.historyAt(200)).toEqual({ itemId: 'a', level: [] });
    expect(s.historyAt(1499)).toEqual({ itemId: 'G', level: [] });
    expect(s.historyAt(1500)).toEqual({ itemId: 'x', level: ['G'] });
    expect(s.historyAt(2600)).toEqual({ itemId: 'y', level: ['G'] });
  });

  it('only covers the last 10 seconds and nothing in the future', () => {
    const { s, at } = setup(items('a', 'b', 'c'), { loopsBeforePause: 0 });
    at(25_000);
    expect(SCAN_HISTORY_MS).toBe(10_000);
    expect(s.historyAt(14_999)).toBeNull();
    expect(s.historyAt(15_000)).toEqual({ itemId: 'a', level: [] });
    expect(s.historyAt(25_000)).toEqual({ itemId: 'b', level: [] });
    expect(s.historyAt(25_001)).toBeNull();
  });

  it('forgets levels older than 10 seconds', () => {
    const { s, at } = setup(items('a', 'b'), { loopsBeforePause: 0 });
    for (let t = 0; t <= 30_000; t += 500) {
      at(t);
      s.load(items('a', 'b'));
    }
    expect(s.historyAt(19_000)).toBeNull();
    expect(s.historyAt(20_000)).toEqual({ itemId: 'a', level: [] });
  });

  it('reports nothing while paused', () => {
    const { s, at } = setup(items('a', 'b'), { loopsBeforePause: 1 });
    at(5000);
    expect(s.historyAt(1500)).toEqual({ itemId: 'b', level: [] });
    expect(s.historyAt(2500)).toBeNull();
  });
});

describe('menus', () => {
  it('defaultCommands lists Next page, Back, Pause, Goal… and Keyboard as commands', () => {
    const cmds = defaultCommands();
    expect(cmds.map((c) => c.label)).toEqual(['Next page', 'Back', 'Pause', 'Goal…', 'Keyboard']);
    expect(cmds.map((c) => c.id)).toEqual([COMMAND.nextPage, COMMAND.back, COMMAND.pause, COMMAND.goal, COMMAND.keyboard]);
    expect(cmds.every((c) => c.kind === 'command')).toBe(true);
    expect(defaultCommands()).not.toBe(cmds);
  });

  it('buildHalfnodMenu puts the deck first, the page tree under Something else, then the commands', () => {
    const deck: ScanItem[] = [
      { id: 'd1', kind: 'deck', label: 'Click "Add to cart"', elId: 'e7' },
      { id: 'd2', kind: 'deck', label: 'Type "red dress" into Search', elId: 'e2' },
    ];
    const tree = items('p1', 'p2', 'p3');
    const cmds = defaultCommands();
    const menu = buildHalfnodMenu(deck, tree, cmds);
    expect(menu.map((i) => i.id)).toEqual(['d1', 'd2', SOMETHING_ELSE_ID, ...cmds.map((c) => c.id)]);
    expect(menu[2]).toEqual({ id: SOMETHING_ELSE_ID, kind: 'group', label: 'Something else', children: tree });
  });

  it('buildHalfnodMenu leaves out Something else when the page tree is empty', () => {
    const menu = buildHalfnodMenu(items('d1'), [], defaultCommands());
    expect(menu.map((i) => i.id)).toEqual(['d1', ...defaultCommands().map((c) => c.id)]);
  });

  it('buildRowColMenu makes each non-empty row a group, then the commands', () => {
    const cmds = defaultCommands();
    const menu = buildRowColMenu([items('a', 'b'), [], items('c')], cmds);
    expect(menu.map((i) => i.id)).toEqual(['row:1', 'row:2', ...cmds.map((c) => c.id)]);
    expect(menu[0]).toEqual({ id: 'row:1', kind: 'group', label: 'Row 1', children: items('a', 'b') });
    expect(menu[1]).toEqual({ id: 'row:2', kind: 'group', label: 'Row 2', children: items('c') });
  });
});

function leaves(list: ScanItem[]): string[] {
  return list.flatMap((i) => (i.children ? leaves(i.children) : [i.id]));
}

function reach(list: ScanItem[], id: string): Cost | null {
  for (let pos = 0; pos < list.length; pos++) {
    const node = list[pos];
    if (node.id === id && !node.children) return { steps: pos + 1, presses: 1 };
    if (node.children) {
      const inner = reach(node.children, id);
      if (inner) return { steps: pos + 1 + inner.steps, presses: 1 + inner.presses };
    }
  }
  return null;
}

describe('treeToItems', () => {
  it('preserves the leaf order of optimalTree and keeps groups of at least two', () => {
    const rnd = mulberry32(8);
    for (let trial = 0; trial < 40; trial++) {
      const n = 1 + Math.floor(rnd() * 30);
      const p = Array.from({ length: n }, () => (rnd() < 0.3 ? 0 : rnd()));
      const its = Array.from({ length: n }, (_, i) => item(`e${i}`));
      const out = treeToItems(optimalTree(p).root, its);
      expect(leaves(out)).toEqual(its.map((i) => i.id));
      const groups = (list: ScanItem[]): ScanItem[] =>
        list.flatMap((i) => (i.children ? [i, ...groups(i.children)] : []));
      for (const g of groups(out)) {
        expect(g.kind).toBe('group');
        expect(g.children!.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('reaches every item in the steps and presses treeCost predicts', () => {
    const p = [0.05, 0.4, 0.02, 0.2, 0.01, 0.01, 0.3, 0.01];
    const { root } = optimalTree(p);
    const its = p.map((_, i) => item(`e${i}`));
    const out = treeToItems(root, its);
    p.forEach((_, i) => expect(reach(out, `e${i}`)).toEqual(treeCost(root, i)));
  });

  it('uses the original items for leaves and labels groups by their ends', () => {
    const its = items('first', 'b', 'c', 'last');
    const root: TreeNode = {
      lo: 0,
      hi: 3,
      children: [
        { lo: 0, hi: 0, children: [] },
        {
          lo: 1,
          hi: 3,
          children: [
            { lo: 1, hi: 1, children: [] },
            { lo: 2, hi: 2, children: [] },
            { lo: 3, hi: 3, children: [] },
          ],
        },
      ],
    };
    const out = treeToItems(root, its);
    expect(out[0]).toBe(its[0]);
    expect(out[1]).toMatchObject({ id: 'g:1-3', kind: 'group', label: 'b … last' });
    expect(out[1].children![2]).toBe(its[3]);
  });

  it('handles a single item and an empty list', () => {
    expect(treeToItems(optimalTree([0.5]).root, items('only'))).toEqual(items('only'));
    expect(treeToItems(optimalTree([]).root, [])).toEqual([]);
  });

  it('throws when the tree covers indices the item list does not have', () => {
    expect(() => treeToItems(optimalTree([0.2, 0.3, 0.5]).root, items('a', 'b'))).toThrow(RangeError);
  });
});

/** A perfect user: waits for the highlight on the branch that holds the target, then presses. */
function drive(menu: ScanItem[], targetId: string): Cost {
  let t = 0;
  const s = createScanner({ intervalMs: INTERVAL, loopsBeforePause: 3, now: () => t });
  s.load(menu);
  let steps = 0;
  let presses = 0;
  for (;;) {
    const st = s.tick(t);
    const want = st.level.findIndex((i) => i.id === targetId || leaves(i.children ?? []).includes(targetId));
    if (want < 0) throw new Error(`${targetId} is not reachable from ${st.path.join('/')}`);
    steps += 1;
    while (s.tick(t).index !== want) {
      t += INTERVAL;
      steps += 1;
    }
    t += INTERVAL / 2;
    presses += 1;
    const { selected, descended } = s.press(t);
    if (!descended) {
      expect(selected?.id).toBe(targetId);
      return { steps, presses };
    }
  }
}

describe('scanner agrees with the cost models', () => {
  function el(id: string, x: number, y: number): El {
    return { id, tag: 'a', text: id, bbox: [x, y, 20, 10], clickable: true };
  }

  it('halfnod menu: deck positions, then Something else plus the page tree', () => {
    const page = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
    const p = [0.3, 0.05, 0.2, 0.05, 0.3, 0.1];
    const { root } = optimalTree(p);
    const deckIds = ['p4', 'p0', 'p2'];
    const menu = buildHalfnodMenu(items(...deckIds), treeToItems(root, items(...page)), defaultCommands());
    for (const id of deckIds) expect(drive(menu, id)).toEqual(deckCost(deckIds, id, { steps: 0, presses: 0 }));
    for (const id of ['p1', 'p3', 'p5']) {
      expect(drive(menu, id)).toEqual(deckCost(deckIds, id, treeCost(root, page.indexOf(id))));
    }
  });

  it('row-column menu: rows then items, as rowColCost counts on one page', () => {
    const els = [el('TL', 0, 0), el('TR', 200, 0), el('BL', 0, 100), el('BM', 100, 100), el('BR', 200, 100)];
    const rows = rowBands(els).map((row) => items(...row.map((e) => e.id)));
    const menu = buildRowColMenu(rows, defaultCommands());
    for (const e of els) expect(drive(menu, e.id)).toEqual(rowColCost(els, e.id));
  });
});
