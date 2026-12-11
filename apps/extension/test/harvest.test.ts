import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inFilter } from '@halfnod/engine';
import { harvest, signature } from '../src/content/harvest';
import { fakeLayout } from './layout';

let restore: () => void;

beforeEach(() => {
  restore = fakeLayout();
  document.body.innerHTML = '';
  window.scrollTo(0, 0);
});

afterEach(() => restore());

function texts(html: string): string[] {
  document.body.innerHTML = html;
  return harvest(document).els.map((el) => el.text);
}

describe('harvest', () => {
  it('finds a div with role=button and plain controls', () => {
    document.body.innerHTML = `
      <div role="button" id="fav">Favourite</div>
      <button>Add to cart</button>
      <a href="/deals?ref=nav#top">Deals</a>
      <p>Just text</p>`;
    const h = harvest(document);
    expect(h.els.map((el) => el.text)).toEqual(['Favourite', 'Add to cart', 'Deals']);
    const fav = h.els[0];
    expect(fav.tag).toBe('div');
    expect(fav.role).toBe('button');
    expect(h.nodes.get(fav.id)).toBe(document.getElementById('fav'));
    expect(h.els.every(inFilter)).toBe(true);
  });

  it('skips hidden, invisible, zero-size and aria-hidden elements', () => {
    const found = texts(`
      <button style="display:none">Gone</button>
      <button style="visibility:hidden">Invisible</button>
      <div style="opacity:0"><button>Faded</button></div>
      <div aria-hidden="true"><button>Muted</button></div>
      <button data-box="0,0,0,0">Empty</button>
      <button data-box="-9999,10,100,20">Offscreen skip link</button>
      <input type="hidden" name="token" value="x">
      <button>Shown</button>`);
    expect(found).toEqual(['Shown']);
  });

  it('reads accessible names in order: labelledby, aria-label, label[for], alt, placeholder, text', () => {
    document.body.innerHTML = `
      <span id="cap">Departure city</span>
      <input id="from" aria-labelledby="cap">
      <button aria-label="Close dialog">×</button>
      <label for="email">Email address</label><input id="email" type="email" placeholder="you@example.com">
      <label>Remember me <input type="checkbox" name="remember"></label>
      <a href="/home"><img alt="Home page" src="logo.png"></a>
      <input name="q" placeholder="Search products">
      <input type="submit" value="Go">`;
    const h = harvest(document);
    expect(h.els.map((el) => el.text)).toEqual([
      'Departure city',
      'Close dialog',
      'Email address',
      'Remember me',
      'Home page',
      'Search products',
      'Go',
    ]);
    const email = h.els[2];
    expect(email.label).toBe('Email address');
    expect(email.placeholder).toBe('you@example.com');
    expect(email.inputType).toBe('email');
    expect(h.els[3].name).toBe('remember');
  });

  it('never reads what the user typed into a field', () => {
    document.body.innerHTML = `<label for="n">Name</label><input id="n" value="Secret Person"><textarea placeholder="Notes">private notes</textarea>`;
    const h = harvest(document);
    const all = JSON.stringify(h.els);
    expect(all).not.toContain('Secret Person');
    expect(all).not.toContain('private notes');
    expect(h.els.map((el) => el.text)).toEqual(['Name', 'Notes']);
  });

  it('strips query strings and fragments from links', () => {
    document.body.innerHTML = `<a href="https://shop.example/item/42?session=abc#reviews">Item</a>`;
    expect(harvest(document).els[0].href).toBe('https://shop.example/item/42');
  });

  it('flags pages with a password field on show, or in a login form on show', () => {
    document.body.innerHTML = `<button>Sign in</button>`;
    expect(harvest(document).hasPassword).toBe(false);
    document.body.innerHTML = `<form><input type="password"></form><button>Sign in</button>`;
    expect(harvest(document).hasPassword).toBe(true);
    // A two-step login: the form is on screen, its password step still hidden.
    document.body.innerHTML = `<form><input type="email"><input type="password" style="display:none"></form>`;
    expect(harvest(document).hasPassword).toBe(true);
    document.body.innerHTML = `<div aria-hidden="true"><input type="password"></div><button>Go</button>`;
    expect(harvest(document).hasPassword).toBe(true);
  });

  it('does not flag a page for a sign-in form hidden in a closed dialog', () => {
    // Many sites keep their login dialog in every page; the person cannot type into it until it opens.
    document.body.innerHTML = `<div style="display:none"><form><input type="password"></form></div><button>Sign in</button>`;
    expect(harvest(document).hasPassword).toBe(false);
  });

  it("reads a combobox's open suggestion list even when the site marks it aria-hidden", () => {
    document.body.innerHTML = `
      <input role="combobox" aria-expanded="true" aria-controls="list" placeholder="Search">
      <ul id="list" role="listbox" aria-hidden="true">
        <li role="option">Dune: Part Two</li>
        <li role="option">Dune</li>
      </ul>
      <div aria-hidden="true"><button>Muted</button></div>`;
    expect(harvest(document).els.map((el) => el.text)).toEqual(['Search', 'Dune: Part Two', 'Dune']);
  });

  it('names an unlabelled list by its first option, never by the one picked', () => {
    document.body.innerHTML = `<select name="hd"><option>Next 24 hours</option><option selected>13 December 2026</option></select>`;
    expect(harvest(document).els[0].text).toBe('Next 24 hours');
  });

  it('names a link by what it shows, not by its tooltip', () => {
    document.body.innerHTML = `
      <a href="/hourly" title="Hour-by-hour weather for the coming week">Weather Hourly</a>
      <a href="/close" title="Close"><svg></svg></a>`;
    const els = harvest(document).els;
    expect(els.map((el) => [el.text, el.label])).toEqual([
      ['Weather Hourly', undefined],
      ['Close', 'Close'],
    ]);
  });

  it('reads the label of a styled checkbox whose own box is invisible', () => {
    document.body.innerHTML = `
      <ul>
        <li><label><input type="checkbox" style="opacity:0"><span>Vegan</span></label></li>
        <li><input id="veg" type="radio" name="d" style="opacity:0"><label for="veg">Vegetarian</label></li>
        <li><label><input type="checkbox"> Shown box</label></li>
      </ul>`;
    const h = harvest(document);
    expect(h.els.map((el) => [el.tag, el.role, el.text])).toEqual([
      ['label', 'checkbox', 'Vegan'],
      ['label', 'radio', 'Vegetarian'],
      ['input', undefined, 'Shown box'],
    ]);
    expect(h.nodes.get(h.els[0].id)?.localName).toBe('label');
  });

  it('reads the options of a listbox, not the list as one element', () => {
    expect(texts(`<div role="listbox"><div role="option">Kraków</div><div role="option">Krakow am See</div></div>`)).toEqual(['Kraków', 'Krakow am See']);
    expect(texts(`<div role="listbox" aria-label="Colour" tabindex="0"></div>`)).toEqual(['Colour']);
  });

  it('keeps skipping an aria-hidden list when its combobox is closed', () => {
    expect(
      texts(`
      <input role="combobox" aria-expanded="false" aria-controls="list" placeholder="Search">
      <ul id="list" role="listbox" aria-hidden="true"><li role="option">Stale</li></ul>`),
    ).toEqual(['Search']);
  });

  it('gives boxes in document coordinates', () => {
    document.body.innerHTML = `<button data-box="20,30,100,40">Buy</button>`;
    Object.defineProperty(window, 'scrollY', { value: 500, configurable: true });
    Object.defineProperty(window, 'scrollX', { value: 7, configurable: true });
    try {
      expect(harvest(document).els[0].bbox).toEqual([27, 530, 100, 40]);
    } finally {
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
      Object.defineProperty(window, 'scrollX', { value: 0, configurable: true });
    }
  });

  it('keeps one entry for nested interactive elements but keeps form controls', () => {
    const found = texts(`
      <a href="/p"><span role="button">Inner</span> Product</a>
      <div role="button" tabindex="0">Card <input aria-label="Quantity" type="number"></div>`);
    expect(found).toEqual(['Inner Product', 'Card', 'Quantity']);
  });

  it('includes tabindex, onclick and cursor:pointer leaves as clickable', () => {
    const found = texts(`
      <div tabindex="0">Focusable tile</div>
      <div tabindex="-1">Not in tab order</div>
      <span onclick="void 0">Old school</span>
      <div style="cursor:pointer">Pointer leaf</div>
      <div style="cursor:pointer"><p>Wrapper</p><p>with blocks</p></div>`);
    expect(found).toEqual(['Focusable tile', 'Old school', 'Pointer leaf']);
  });

  it('treats contenteditable regions as text boxes', () => {
    document.body.innerHTML = `<div contenteditable="true" aria-label="Message"></div>`;
    const el = harvest(document).els[0];
    expect(el.role).toBe('textbox');
    expect(el.text).toBe('Message');
  });

  it('walks open shadow roots', () => {
    document.body.innerHTML = `<my-widget></my-widget><button>Outside</button>`;
    const host = document.querySelector('my-widget') as HTMLElement;
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<button>Inside shadow</button>`;
    expect(harvest(document).els.map((el) => el.text)).toEqual(['Inside shadow', 'Outside']);
    expect(harvest(document, { includeShadow: false }).els.map((el) => el.text)).toEqual(['Outside']);
  });

  it('skips its own overlay host', () => {
    document.body.innerHTML = `<button>Page</button><halfnod-overlay><button>Ours</button></halfnod-overlay>`;
    expect(harvest(document).els.map((el) => el.text)).toEqual(['Page']);
  });

  it('caps text at 120 characters and collapses whitespace', () => {
    const long = 'word '.repeat(60);
    const [text] = texts(`<button>  Many\n\n   ${long}</button>`);
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text.startsWith('Many word word')).toBe(true);
  });

  it('gives stable signatures that survive a re-render', () => {
    document.body.innerHTML = `<div id="card"><button>Add to cart</button><button>Wishlist</button></div>`;
    const before = harvest(document);
    document.getElementById('card')!.innerHTML = `<button>Add to cart</button><button>Wishlist</button>`;
    const after = harvest(document);
    expect(after.els.map(signature)).toEqual(before.els.map(signature));
    expect(after.nodes.get(after.els[0].id)).not.toBe(before.nodes.get(before.els[0].id));
  });
});
