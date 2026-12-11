import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { perform, readValue } from '../src/content/actions';
import { fakeLayout } from './layout';

let restore: () => void;

beforeEach(() => {
  restore = fakeLayout();
  document.body.innerHTML = '';
});

afterEach(() => restore());

/**
 * A controlled input the way React wires one: an instance-level `value` property records the last
 * value written through it, and onChange only fires when the DOM value differs from that record.
 * Without onChange, the next render writes the state back and the typed text disappears.
 */
function controlledInput(tag: 'input' | 'textarea' = 'input') {
  const field = document.createElement(tag);
  document.body.append(field);
  const proto = Object.getPrototypeOf(field) as object;
  const native = Object.getOwnPropertyDescriptor(proto, 'value')!;
  let tracked = '';
  let state = '';
  const onChange: string[] = [];
  Object.defineProperty(field, 'value', {
    configurable: true,
    get() {
      return native.get!.call(this);
    },
    set(v: string) {
      tracked = String(v);
      native.set!.call(this, v);
    },
  });
  field.addEventListener('input', () => {
    const current = native.get!.call(field) as string;
    if (current !== tracked) {
      tracked = current;
      state = current;
      onChange.push(current);
    }
    field.value = state;
  });
  const changes: string[] = [];
  field.addEventListener('change', () => changes.push(field.value));
  return { field, onChange, changes };
}

describe('perform', () => {
  it('types into a React-like controlled input so the framework sees the change', async () => {
    const { field, onChange, changes } = controlledInput();
    await perform({ op: 'TYPE', el: field, value: 'red dress' });
    expect(onChange).toEqual(['red dress']);
    expect(field.value).toBe('red dress');
    expect(changes).toEqual(['red dress']);
    expect(document.activeElement).toBe(field);
  });

  it('replaces what was in the field and works on textareas', async () => {
    const { field, onChange } = controlledInput('textarea');
    await perform({ op: 'TYPE', el: field, value: 'first' });
    await perform({ op: 'TYPE', el: field, value: 'second' });
    expect(onChange).toEqual(['first', 'second']);
    expect(field.value).toBe('second');
  });

  it('fires an input event that carries the inserted text', async () => {
    const field = document.createElement('input');
    document.body.append(field);
    const seen: { type: string; data: string | null; inputType: string }[] = [];
    field.addEventListener('input', (e) => {
      const ev = e as InputEvent;
      seen.push({ type: ev.type, data: ev.data, inputType: ev.inputType });
    });
    await perform({ op: 'TYPE', el: field, value: 'Boston' });
    expect(seen).toEqual([{ type: 'input', data: 'Boston', inputType: 'insertText' }]);
  });

  it('types into contenteditable regions', async () => {
    document.body.innerHTML = `<div contenteditable="true" id="box">old</div>`;
    const box = document.getElementById('box')!;
    let inputs = 0;
    box.addEventListener('input', () => inputs++);
    await perform({ op: 'TYPE', el: box, value: 'hello there' });
    expect(box.textContent).toBe('hello there');
    expect(inputs).toBeGreaterThan(0);
  });

  it('clicks with the full pointer and mouse sequence', async () => {
    document.body.innerHTML = `<button id="b" data-box="100,200,80,40">Add to cart</button>`;
    const button = document.getElementById('b')!;
    const order: string[] = [];
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      button.addEventListener(type, (e) => {
        order.push(type);
        if (type === 'click') expect((e as MouseEvent).bubbles).toBe(true);
      });
    }
    let scrolled = false;
    button.scrollIntoView = () => {
      scrolled = true;
    };
    await perform({ op: 'CLICK', el: button });
    expect(order).toEqual(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
    // Already in the upper part of the window, above the panel: no scrolling.
    expect(scrolled).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('scrolls an element behind the panel (lower half of the window) up into view', async () => {
    document.body.innerHTML = `<button data-box="10,${Math.round(window.innerHeight * 0.8)},120,24">Low</button>`;
    const button = document.querySelector('button') as HTMLButtonElement;
    let block: string | undefined;
    button.scrollIntoView = (opts?: boolean | ScrollIntoViewOptions) => {
      block = typeof opts === 'object' ? opts.block : undefined;
    };
    await perform({ op: 'CLICK', el: button });
    expect(block).toBe('start');
  });

  it('follows the click with default actions such as checking a checkbox', async () => {
    document.body.innerHTML = `<input type="checkbox" id="c">`;
    const box = document.getElementById('c') as HTMLInputElement;
    let changed = 0;
    box.addEventListener('change', () => changed++);
    await perform({ op: 'CLICK', el: box });
    expect(box.checked).toBe(true);
    expect(changed).toBe(1);
  });

  it('selects an option by visible text, then by value, and fires change', async () => {
    document.body.innerHTML = `
      <select id="s">
        <option value="">Choose</option>
        <option value="fr">France</option>
        <option value="de">Germany</option>
      </select>`;
    const select = document.getElementById('s') as HTMLSelectElement;
    const changes: string[] = [];
    select.addEventListener('change', () => changes.push(select.value));
    await perform({ op: 'SELECT', el: select, value: ' germany ' });
    expect(select.value).toBe('de');
    await perform({ op: 'SELECT', el: select, value: 'fr' });
    expect(select.value).toBe('fr');
    expect(changes).toEqual(['de', 'fr']);
  });

  it('rejects an unknown option without changing the select', async () => {
    document.body.innerHTML = `<select id="s"><option value="a">A</option><option value="b">B</option></select>`;
    const select = document.getElementById('s') as HTMLSelectElement;
    await expect(perform({ op: 'SELECT', el: select, value: 'Zebra' })).rejects.toThrow(/option/);
    expect(select.value).toBe('a');
  });

  it('refuses to act on a detached element', async () => {
    const button = document.createElement('button');
    await expect(perform({ op: 'CLICK', el: button })).rejects.toThrow(/detached/);
  });

  it('reads field values for undo', () => {
    document.body.innerHTML = `<input id="i" value="x"><select id="s"><option value="a">A</option></select><button id="b">B</button>`;
    expect(readValue(document.getElementById('i')!)).toBe('x');
    expect(readValue(document.getElementById('s')!)).toBe('a');
    expect(readValue(document.getElementById('b')!)).toBeNull();
  });
});
