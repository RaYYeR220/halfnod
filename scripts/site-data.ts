/**
 * apps/web/src/data/site-numbers.json: every number the website shows, read from the result files.
 * render-docs.ts calls this, so `pnpm run docs` rewrites the file and `pnpm run docs:check` fails when it
 * no longer matches.
 *
 * Inputs: bench/results/v2/{test_website,test_task,playground_tasks}.json, bench/results/pilot.json,
 * field/live-bench.json and, once they exist, field/sessions/*.json. The hero replay data
 * (apps/web/src/data/hero-task.json) is checked against playground_tasks.json on the way.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSiteNumbers, type Inputs } from '../apps/web/src/lib/site/numbers';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'apps/web/src/data/site-numbers.json';
const SESSIONS = 'field/sessions';

const read = (file: string): unknown => JSON.parse(readFileSync(join(ROOT, file), 'utf8'));

function build(): string {
  const dir = join(ROOT, SESSIONS);
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
  const numbers = buildSiteNumbers({
    website: read('bench/results/v2/test_website.json'),
    task: read('bench/results/v2/test_task.json'),
    playground: read('bench/results/v2/playground_tasks.json'),
    pilot: read('bench/results/pilot.json'),
    live: read('field/live-bench.json'),
    fieldFiles: names.map((name) => ({ name, json: read(`${SESSIONS}/${name}`) })),
    hero: read('apps/web/src/data/hero-task.json') as Inputs['hero'],
  });
  return `${JSON.stringify(numbers, null, 2)}\n`;
}

/** Writes the file when it changed, or only compares it; false when a check finds it stale. */
export function syncSiteData(check: boolean): boolean {
  const path = join(ROOT, OUT);
  const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const after = build();
  if (after === before) return true;
  if (check) {
    console.error(`${OUT}: out of date with the result files`);
    return false;
  }
  writeFileSync(path, after);
  console.log(`${OUT}: updated`);
  return true;
}
