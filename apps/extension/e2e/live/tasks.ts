import type { Page } from '@playwright/test';
import type { GoldAction } from './oracle';

/**
 * Six tasks on live public sites (no login, no paywall, reachable from Europe), each a short gold path in
 * the spirit of Mind2Web: what a person would click, type and choose, in order. Typed values use only the
 * scanning keyboard's keys; `accept` lists the spellings a value card or chip may offer instead.
 */
export interface LiveTask {
  id: string;
  site: string;
  /** The task as given to the person. */
  task: string;
  startUrl: string;
  /** The sentence said on the phone for Halfnod runs. */
  goal: string;
  /** What counts as done, for the protocol. */
  doneWhen: string;
  /** Closes cookie banners before the task starts (not part of the task). */
  setup?(page: Page): Promise<void>;
  gold(): GoldAction[];
}

const norm = (s: string | null | undefined): string =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

async function valueIs(page: Page, selector: string, values: string[]): Promise<boolean> {
  const v = await page.locator(selector).first().inputValue({ timeout: 1000 });
  return values.some((x) => norm(x) === norm(v));
}

async function selectedIs(page: Page, selector: string, text: string): Promise<boolean> {
  const got = await page
    .locator(selector)
    .first()
    .evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.text ?? '', undefined, { timeout: 1000 });
  return norm(got) === norm(text);
}

const urlHas = (page: Page, re: RegExp): boolean => re.test(decodeURIComponent(page.url()));

async function clickIfThere(page: Page, selector: string): Promise<void> {
  const el = page.locator(selector).first();
  if (await el.isVisible({ timeout: 4000 }).catch(() => false)) await el.click({ timeout: 4000 }).catch(() => undefined);
}

/** Tomorrow in Kraków, as timeanddate writes it in its day list ("13 December 2026"). */
export function tomorrowLabel(now: Date = new Date()): string {
  const local = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
  local.setDate(local.getDate() + 1);
  return `${local.getDate()} ${local.toLocaleString('en-GB', { month: 'long' })} ${local.getFullYear()}`;
}

export const TASKS: LiveTask[] = [
  {
    id: 'wikipedia',
    site: 'en.wikipedia.org',
    task: 'Open the English Wikipedia article on Kraków and go to its Climate section.',
    startUrl: 'https://en.wikipedia.org/wiki/Main_Page',
    goal: 'Open the Wikipedia article on Kraków and go to the Climate section',
    doneWhen: 'The Kraków article is scrolled to the Climate section (the address ends in #Climate).',
    gold: () => [
      {
        name: 'Type "krakow" into Search Wikipedia',
        op: 'TYPE',
        // Wikipedia swaps its plain search box for a richer one on first use: find it by name.
        target: (p) => p.locator('input[name=search]:visible'),
        value: 'krakow',
        accept: ['kraków'],
        done: (p) => valueIs(p, 'input[name=search]:visible', ['krakow', 'kraków']),
      },
      {
        name: 'Click Search',
        op: 'CLICK',
        target: (p) => p.locator('#searchform button:visible, #searchform input[type=submit]:visible').filter({ hasText: /^\s*Search\s*$/ }),
        done: async (p) => urlHas(p, /\/wiki\/Krak[oó]w($|#)/),
      },
      {
        name: 'Click "Toggle Geography subsection" in the contents',
        op: 'CLICK',
        target: (p) => p.locator('#toc-Geography > button, #toc-Geography .vector-toc-toggle'),
        done: (p) => p.locator('#toc-Climate a').first().isVisible(),
      },
      {
        name: 'Click "Climate" in the contents',
        op: 'CLICK',
        target: (p) => p.locator('#toc-Climate a'),
        done: async (p) => urlHas(p, /#Climate$/),
      },
    ],
  },
  {
    id: 'timeanddate',
    site: 'timeanddate.com',
    task: "Show tomorrow's hour-by-hour weather forecast for Kraków.",
    startUrl: 'https://www.timeanddate.com/weather/',
    goal: "Show tomorrow's hour by hour weather in Kraków",
    doneWhen: "The Kraków hourly forecast shows tomorrow's date in the day list.",
    setup: async (p) => clickIfThere(p, 'button:has-text("Accept all"), button:has-text("I agree"), .fc-cta-consent'),
    gold: () => [
      {
        name: 'Type "krakow" into Search for city',
        op: 'TYPE',
        target: (p) => p.getByPlaceholder('Search for city, state or country'),
        value: 'krakow',
        accept: ['kraków'],
        done: (p) => valueIs(p, 'input[placeholder="Search for city, state or country"]', ['krakow', 'kraków']),
      },
      {
        name: 'Click the search button',
        op: 'CLICK',
        target: (p) => p.locator('form:has(input[placeholder="Search for city, state or country"]) button[type=submit]'),
        done: async (p) => urlHas(p, /query=krak/i),
      },
      {
        name: 'Click "Kraków" in the results',
        op: 'CLICK',
        target: (p) => p.getByRole('link', { name: 'Kraków', exact: true }),
        done: async (p) => urlHas(p, /\/weather\/poland\/krakow$/),
      },
      {
        name: 'Click the Hourly tab',
        op: 'CLICK',
        target: (p) => p.locator('a[href="/weather/poland/krakow/hourly"]'),
        done: async (p) => urlHas(p, /\/weather\/poland\/krakow\/hourly/),
      },
      {
        name: "Choose tomorrow's date in the day list",
        op: 'SELECT',
        target: (p) => p.locator('#wt-hbh-select'),
        value: tomorrowLabel(),
        done: (p) => selectedIs(p, '#wt-hbh-select', tomorrowLabel()),
      },
    ],
  },
  {
    id: 'tmdb',
    site: 'themoviedb.org',
    task: 'Find the cast of the film Dune: Part Two and open the page of Timothée Chalamet.',
    startUrl: 'https://www.themoviedb.org/',
    goal: "Find the cast of Dune Part Two and open Timothée Chalamet's page",
    doneWhen: "Timothée Chalamet's person page is open.",
    setup: async (p) => clickIfThere(p, '#onetrust-reject-all-handler'),
    gold: () => [
      {
        name: 'Type "dune" into Search',
        op: 'TYPE',
        target: (p) => p.locator('#search_v4'),
        value: 'dune',
        accept: ['dune part two', 'dune: part two'],
        done: (p) => valueIs(p, '#search_v4', ['dune', 'dune part two', 'dune: part two']),
      },
      {
        name: 'Click "Dune: Part Two" in the suggestions',
        op: 'CLICK',
        target: (p) => p.locator('li[role=option]').filter({ hasText: /^\s*Dune: Part Two\s*$/ }),
        done: async (p) => urlHas(p, /\/search\?query=Dune: Part Two/),
      },
      {
        name: 'Click the film "Dune: Part Two" in the results',
        op: 'CLICK',
        target: (p) => p.locator('a.result[href^="/movie/693134"], h2 a[href^="/movie/693134"], a[href^="/movie/693134"]'),
        done: async (p) => urlHas(p, /\/movie\/693134[^/]*$/),
      },
      {
        name: 'Click "Full Cast & Crew"',
        op: 'CLICK',
        target: (p) => p.getByRole('link', { name: 'Full Cast & Crew' }),
        done: async (p) => urlHas(p, /\/movie\/693134[^/]*\/cast/),
      },
      {
        name: 'Click "Timothée Chalamet"',
        op: 'CLICK',
        target: (p) => p.locator('ol.people a[href*="/person/1190668"]').filter({ hasText: /Chalamet/ }),
        done: async (p) => urlHas(p, /\/person\/1190668/),
      },
    ],
  },
  {
    id: 'bbcfood',
    site: 'bbc.co.uk/food',
    task: 'Find a vegetarian lasagne recipe on BBC Food.',
    startUrl: 'https://www.bbc.co.uk/food',
    goal: 'Find a vegetarian lasagne recipe',
    doneWhen: 'A recipe page from the vegetarian results is open.',
    setup: async (p) => clickIfThere(p, '#bbccookies-reject-button'),
    gold: () => [
      {
        name: 'Type "lasagne" into Discover BBC Food',
        op: 'TYPE',
        target: (p) => p.locator('input[name=q]'),
        value: 'lasagne',
        done: (p) => valueIs(p, 'input[name=q]', ['lasagne']),
      },
      {
        name: 'Click the search button',
        op: 'CLICK',
        target: (p) => p.locator('form:has(input[name=q]) [type=submit]'),
        done: async (p) => urlHas(p, /\/food\/search\?q=lasagne/),
      },
      {
        name: 'Click "All diets"',
        op: 'CLICK',
        target: (p) => p.getByRole('button', { name: 'All diets' }),
        done: (p) => p.locator('.search-filter:has(> button:has-text("All diets")) li').filter({ hasText: /Vegetarian/ }).first().isVisible(),
      },
      {
        name: 'Click "Vegetarian"',
        op: 'CLICK',
        target: (p) => p.locator('.search-filter:has(> button:has-text("All diets")) li').filter({ hasText: /Vegetarian/ }).locator('input'),
        done: async (p) => urlHas(p, /diets=vegetarian/i),
      },
      {
        name: 'Click the first recipe',
        op: 'CLICK',
        target: (p) => p.locator('a[href*="/food/recipes/"]'),
        done: async (p) => urlHas(p, /\/food\/recipes\/[a-z0-9_]+/),
      },
    ],
  },
  {
    id: 'pydocs',
    site: 'docs.python.org',
    task: 'Open the asyncio page of the Python 3.12 documentation.',
    startUrl: 'https://docs.python.org/3/',
    goal: 'Open the asyncio page of the Python 3.12 documentation',
    doneWhen: 'The page "asyncio — Asynchronous I/O" of the 3.12 documentation is open.',
    gold: () => [
      {
        name: 'Choose "3.12" in the Python version list',
        op: 'SELECT',
        target: (p) => p.getByRole('combobox', { name: 'Python version' }),
        value: '3.12',
        done: async (p) => urlHas(p, /docs\.python\.org\/3\.12\//),
      },
      {
        name: 'Type "asyncio" into Quick search',
        op: 'TYPE',
        target: (p) => p.locator('#search-box'),
        value: 'asyncio',
        done: (p) => valueIs(p, '#search-box', ['asyncio']),
      },
      {
        name: 'Click Go',
        op: 'CLICK',
        target: (p) => p.locator('form:has(#search-box) input[type=submit]'),
        done: async (p) => urlHas(p, /search\.html\?q=asyncio/),
      },
      {
        name: 'Click "asyncio — Asynchronous I/O" in the results',
        op: 'CLICK',
        target: (p) => p.locator('#search-results a[href*="library/asyncio.html"]').filter({ hasText: /Asynchronous I\/O/ }),
        done: async (p) => urlHas(p, /\/3\.12\/library\/asyncio\.html/),
      },
    ],
  },
  {
    id: 'arxiv',
    site: 'arxiv.org',
    task: 'Find the newest arXiv papers by Yann LeCun, sorted by submission date.',
    startUrl: 'https://arxiv.org/search/',
    goal: 'Find the newest arXiv papers by Yann LeCun',
    doneWhen: 'Author results for LeCun are listed, newest submissions first.',
    gold: () => [
      {
        name: 'Type "lecun" into Search term',
        op: 'TYPE',
        target: (p) => p.locator('#query'),
        value: 'lecun',
        accept: ['yann lecun'],
        done: (p) => valueIs(p, '#query', ['lecun', 'yann lecun']),
      },
      {
        name: 'Choose "Author(s)" in the field list',
        op: 'SELECT',
        target: (p) => p.locator('#searchtype'),
        value: 'Author(s)',
        done: (p) => selectedIs(p, '#searchtype', 'Author(s)'),
      },
      {
        name: 'Click Search',
        op: 'CLICK',
        target: (p) => p.locator('form button.is-link').filter({ hasText: /^\s*Search\s*$/ }),
        done: async (p) => urlHas(p, /searchtype=author/),
      },
      {
        name: 'Choose "Submission date (newest first)" in Sort results by',
        op: 'SELECT',
        target: (p) => p.locator('#order'),
        value: 'Submission date (newest first)',
        done: (p) => selectedIs(p, '#order', 'Submission date (newest first)'),
      },
      {
        name: 'Click Go',
        op: 'CLICK',
        target: (p) => p.getByRole('button', { name: 'Go', exact: true }),
        done: async (p) => urlHas(p, /order=-submitted_date/),
      },
    ],
  },
];
