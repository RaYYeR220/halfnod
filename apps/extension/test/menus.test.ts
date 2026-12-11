import { describe, expect, it } from 'vitest';
import { COMMAND, SOMETHING_ELSE_ID, type El, type LlmRanking, type ScanItem } from '@halfnod/engine';
import {
  ITEM,
  actionLabel,
  actionRepr,
  buildDeck,
  chipItems,
  completions,
  deckItems,
  goalMenuItems,
  goalValues,
  halfnodMenu,
  keyboardItems,
  optionItems,
  pageTreeItems,
  profileValues,
  rowColMenu,
  rowItems,
  vocabulary,
} from '../src/content/menus';

function el(id: string, tag: string, text: string, x: number, y: number, extra: Partial<El> = {}): El {
  return { id, tag, text, bbox: [x, y, 100, 30], clickable: true, ...extra };
}

const els: El[] = [
  el('e0', 'a', 'Home', 10, 10),
  el('e1', 'input', 'Search products', 200, 10, { inputType: 'search', placeholder: 'Search products' }),
  el('e2', 'button', 'Search', 400, 10),
  el('e3', 'button', 'Add to cart', 10, 300),
  el('e4', 'select', 'Country', 200, 300),
  el('e5', 'a', 'Privacy policy', 10, 2400),
];

const none: LlmRanking | null = null;

function leaves(items: ScanItem[]): ScanItem[] {
  return items.flatMap((it) => (it.children ? leaves(it.children) : [it]));
}

describe('buildDeck', () => {
  it('turns the three most likely elements into verb-first cards', () => {
    const probs = [0.05, 0.3, 0.05, 0.4, 0.15, 0.05];
    const cards = buildDeck(els, probs, none);
    expect(cards.map((c) => c.label)).toEqual(['Click "Add to cart"', 'Type into Search products…', 'Choose in Country…']);
    expect(cards[0].steps).toEqual([{ idx: 3, op: 'CLICK' }]);
    expect(cards[1].steps).toEqual([{ idx: 1, op: 'TYPE' }]);
  });

  it('fills in values the model suggested and prefers its macros', () => {
    const llm: LlmRanking = {
      order: [1, 3],
      probs: [0.6, 0.2],
      values: { 1: ['red dress', 'dress'], 4: ['Germany'] },
      macros: [{ label: "Search 'red dress'", actions: [{ idx: 1, op: 'TYPE', value: 'red dress' }, { idx: 2, op: 'CLICK' }] }],
      status: 'ok',
    };
    const probs = [0.05, 0.3, 0.05, 0.25, 0.3, 0.05];
    const cards = buildDeck(els, probs, llm);
    expect(cards[0]).toEqual({ label: "Search 'red dress'", steps: [{ idx: 1, op: 'TYPE', value: 'red dress' }, { idx: 2, op: 'CLICK' }] });
    expect(cards[1].label).toBe('Choose "Germany" in Country');
    expect(cards[2].label).toBe('Click "Add to cart"');
  });

  it('skips elements with no probability and pages with few elements', () => {
    expect(buildDeck(els.slice(0, 2), [1, 0], none)).toHaveLength(1);
    expect(buildDeck([], [], none)).toEqual([]);
  });

  it('makes deck scan items that point at their first element', () => {
    const cards = buildDeck(els, [0, 0, 0, 1, 0, 0], none);
    const [item] = deckItems(els, cards);
    expect(item).toMatchObject({ id: 'deck:0', kind: 'deck', label: 'Click "Add to cart"', elId: 'e3' });
  });
});

describe('labels', () => {
  it('names things briefly', () => {
    const long = el('x', 'button', 'A very long button label that keeps going and going forever', 0, 0);
    expect(actionLabel(long, 'CLICK').length).toBeLessThanOrEqual(52);
    expect(actionLabel(els[1], 'TYPE', 'boots')).toBe('Type "boots" into Search products');
  });

  it('writes previous actions in Mind2Web form and hides private values', () => {
    expect(actionRepr(els[3], 'CLICK')).toBe('[button]  Add to cart -> CLICK');
    expect(actionRepr(els[1], 'TYPE', 'boots')).toBe('[input]  Search products -> TYPE: boots');
    const email = el('m', 'input', 'Email', 0, 0, { inputType: 'email' });
    expect(actionRepr(email, 'TYPE', 'me@example.com')).toBe('[input]  Email -> TYPE: [private]');
  });
});

describe('page tree and rows', () => {
  const region = { top: 0, bottom: 1000, left: 0, right: 1280 };

  it('covers only elements in the visible region, in reading order', () => {
    const tree = pageTreeItems(els, [0.1, 0.1, 0.1, 0.5, 0.1, 0.1], region);
    expect(leaves(tree).map((it) => it.elId)).toEqual(['e0', 'e1', 'e2', 'e3', 'e4']);
    expect(leaves(tree).every((it) => it.kind === 'element')).toBe(true);
    expect(pageTreeItems(els, [1, 1, 1, 1, 1, 1], { top: 5000, bottom: 6000, left: 0, right: 1280 })).toEqual([]);
  });

  it('puts the deck first, the page tree under Something else, then the commands', () => {
    const deck = deckItems(els, buildDeck(els, [0, 0, 0, 1, 0, 0], none));
    const menu = halfnodMenu(deck, pageTreeItems(els, [1, 1, 1, 1, 1, 1], region));
    expect(menu.map((it) => it.id)).toEqual(['deck:0', SOMETHING_ELSE_ID, COMMAND.nextPage, COMMAND.back, COMMAND.pause, COMMAND.goal, COMMAND.keyboard]);
  });

  it('builds row-column menus with rows named by their contents', () => {
    const menu = rowColMenu(rowItems(els, region));
    expect(menu[0]).toMatchObject({ kind: 'group', label: 'Row 1: Home · Search products · Search' });
    expect(menu[1].label).toBe('Row 2: Add to cart · Country');
    expect(menu[1].children?.map((c) => c.elId)).toEqual(['e3', 'e4']);
    expect(menu.slice(2).map((it) => it.id)).toEqual([COMMAND.nextPage, COMMAND.back, COMMAND.pause, COMMAND.goal, COMMAND.keyboard]);
  });
});

describe('chips', () => {
  const profile = { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+44 20 7946 0000', address: '12 Analytical Row, London' };

  it('pulls quoted strings, numbers and names out of the goal', () => {
    expect(goalValues('Find "red dress" under 50 dollars in New York')).toEqual(['red dress', '50', 'New York']);
    expect(goalValues(null)).toEqual([]);
  });

  it('offers the matching profile value for a field', () => {
    expect(profileValues(el('m', 'input', 'Email', 0, 0, { inputType: 'email' }), profile)).toEqual(['ada@example.com']);
    expect(profileValues(el('p', 'input', 'Phone number', 0, 0, { inputType: 'tel' }), profile)).toEqual(['+44 20 7946 0000']);
    expect(profileValues(el('n', 'input', 'Full name', 0, 0), profile)).toEqual(['Ada Lovelace']);
    expect(profileValues(el('q', 'input', 'Search', 0, 0), profile)).toEqual([]);
  });

  it('dedupes chips, caps them, and ends with Keyboard and Cancel', () => {
    const items = chipItems(['Boston', 'boston ', 'NYC', '', 'a', 'b', 'c', 'd', 'e']);
    expect(items.map((it) => it.label)).toEqual(['Boston', 'NYC', 'a', 'b', 'c', 'd', 'Keyboard…', 'Cancel']);
    expect(items[0]).toMatchObject({ kind: 'chip', payload: { value: 'Boston' } });
    expect(items.at(-2)?.id).toBe(ITEM.chipsKeyboard);
    expect(items.at(-1)?.id).toBe(ITEM.chipsCancel);
  });

  it('lists select options, predicted ones first in Halfnod mode', () => {
    const opts = ['Choose', 'France', 'Germany', 'Spain'];
    expect(leaves(optionItems(opts, ['germany'], 'halfnod')).map((it) => it.label).slice(0, 2)).toEqual(['Germany', 'Choose']);
    expect(optionItems(opts, ['germany'], 'rowcol').map((it) => it.label)).toEqual([...opts, 'Cancel']);
  });

  it('groups long option lists into a scan tree in Halfnod mode', () => {
    const opts = Array.from({ length: 40 }, (_, i) => `Option ${i}`);
    const items = optionItems(opts, [], 'halfnod');
    expect(items.length).toBeLessThan(20);
    expect(leaves(items).filter((it) => it.kind === 'chip')).toHaveLength(40);
  });
});

describe('keyboard', () => {
  it('lists completions first, then the letter rows, then Delete and Cancel', () => {
    const items = keyboardItems(['seattle', 'search']);
    expect(items.slice(0, 2).map((it) => it.label)).toEqual(['seattle', 'search']);
    expect(items[2]).toMatchObject({ kind: 'group' });
    expect(items[2].children?.[0]).toMatchObject({ kind: 'key', label: 'space', payload: { key: ' ' } });
    expect(items.filter((it) => it.kind === 'group')).toHaveLength(7);
    expect(items.at(-1)?.id).toBe(ITEM.kbCancel);
    const lastRow = items.filter((it) => it.kind === 'group').at(-1)!;
    expect(lastRow.children?.at(-1)).toMatchObject({ label: 'Done', payload: { key: '\n' } });
  });

  it('completes the current word from the vocabulary in order', () => {
    const vocab = vocabulary(['Seattle hotels', 'search the sea', 'Seattle']);
    expect(vocab).toEqual(['seattle', 'hotels', 'search', 'the', 'sea']);
    expect(completions('hotel in se', vocab)).toEqual(['seattle', 'search', 'sea']);
    expect(completions('hotel in ', vocab)).toEqual([]);
    expect(completions('', vocab)).toEqual([]);
  });
});

describe('goal menu', () => {
  it('offers suggestions, typing, clearing and the task timer', () => {
    const items = goalMenuItems(['Buy red boots', 'Track my order'], true, false);
    expect(items.map((it) => it.label)).toEqual(['Buy red boots', 'Track my order', 'Type a goal…', 'Clear goal', 'Start task', 'Cancel']);
    expect(goalMenuItems([], false, true).map((it) => it.id)).toEqual([ITEM.goalType, ITEM.taskStop, ITEM.goalCancel]);
  });
});
