import type { TreeNode } from '../scan/tree';
import type { ScanItem } from './types';

export const SOMETHING_ELSE_ID = 'something-else';

export const COMMAND = Object.freeze({
  nextPage: 'cmd:next-page',
  back: 'cmd:back',
  pause: 'cmd:pause',
  goal: 'cmd:goal',
  keyboard: 'cmd:keyboard',
} as const);

export type CommandId = (typeof COMMAND)[keyof typeof COMMAND];

/** The commands that close every top-level menu, in scan order. */
export function defaultCommands(): ScanItem[] {
  return [
    { id: COMMAND.nextPage, kind: 'command', label: 'Next page' },
    { id: COMMAND.back, kind: 'command', label: 'Back' },
    { id: COMMAND.pause, kind: 'command', label: 'Pause' },
    { id: COMMAND.goal, kind: 'command', label: 'Goal…' },
    { id: COMMAND.keyboard, kind: 'command', label: 'Keyboard' },
  ];
}

/** Deck first, then "Something else" holding the page tree (left out when the page has nothing), then commands. */
export function buildHalfnodMenu(deck: ScanItem[], pageTree: ScanItem[], commands: ScanItem[]): ScanItem[] {
  const more: ScanItem[] =
    pageTree.length > 0 ? [{ id: SOMETHING_ELSE_ID, kind: 'group', label: 'Something else', children: pageTree }] : [];
  return [...deck, ...more, ...commands];
}

/** Standard row-column scanning: every non-empty row is a group, then the commands. */
export function buildRowColMenu(rows: ScanItem[][], commands: ScanItem[]): ScanItem[] {
  const groups = rows
    .filter((row) => row.length > 0)
    .map((children, i): ScanItem => ({ id: `row:${i + 1}`, kind: 'group', label: `Row ${i + 1}`, children }));
  return [...groups, ...commands];
}

/**
 * Turns an optimalTree result over `items` (same order) into the top-level list of nested groups.
 * Leaves are the original items; a group is labelled by its first and last item.
 */
export function treeToItems(root: TreeNode, items: ScanItem[]): ScanItem[] {
  if (root.hi < root.lo) return [];
  if (root.lo < 0 || root.hi >= items.length) {
    throw new RangeError(`tree covers ${root.lo}..${root.hi} but there are ${items.length} items`);
  }
  const convert = (node: TreeNode): ScanItem => {
    if (node.children.length === 0) {
      if (node.lo !== node.hi) throw new RangeError(`leaf ${node.lo}..${node.hi} spans more than one item`);
      return items[node.lo];
    }
    return {
      id: `g:${node.lo}-${node.hi}`,
      kind: 'group',
      label: `${items[node.lo].label} … ${items[node.hi].label}`,
      children: node.children.map(convert),
    };
  };
  return root.children.length === 0 ? [convert(root)] : root.children.map(convert);
}
