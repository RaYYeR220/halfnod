import type { El, Step } from '../types';

export const INTERACTIVE_TAGS: ReadonlySet<string> = new Set(['a', 'button', 'input', 'select', 'textarea', 'option', 'label', 'summary']);
export const INTERACTIVE_ROLES: ReadonlySet<string> = new Set([
  'button', 'link', 'checkbox', 'radio', 'tab', 'menuitem', 'option', 'combobox',
  'textbox', 'switch', 'searchbox', 'listbox', 'treeitem',
]);

/** Interactive-element filter: tag, any whitespace-separated role token, or a clickable flag. */
export function inFilter(el: El): boolean {
  if (INTERACTIVE_TAGS.has(el.tag.toLowerCase())) return true;
  if ((el.role ?? '').toLowerCase().split(/\s+/).some((r) => INTERACTIVE_ROLES.has(r))) return true;
  return Boolean(el.clickable);
}

/** The step restricted to candidate elements, so every element (target or not) passed the same filter. */
export function candidateStep<T extends Pick<Step, 'els'>>(step: T): T {
  return { ...step, els: step.els.filter(inFilter) };
}
