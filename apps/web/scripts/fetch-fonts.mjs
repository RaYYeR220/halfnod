// Clash Display may be self-hosted but not redistributed (ITF Free Font License), so the files
// are fetched from Fontshare at build time instead of being kept in the repository.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', 'fonts');
const weights = [500, 600];
const missing = weights.filter((w) => !existsSync(join(dir, `ClashDisplay-${w}.woff2`)));

if (missing.length > 0) {
  mkdirSync(dir, { recursive: true });
  const css = await (await fetch(`https://api.fontshare.com/v2/css?f[]=clash-display@${weights.join(',')}&display=swap`)).text();
  for (const w of missing) {
    const block = css.split('@font-face').find((b) => b.includes(`font-weight: ${w};`));
    const url = block?.match(/url\('([^']+\.woff2)'\)/)?.[1];
    if (!url) throw new Error(`Clash Display ${w}: no woff2 in the Fontshare stylesheet`);
    const res = await fetch(url.startsWith('//') ? `https:${url}` : url);
    if (!res.ok) throw new Error(`Clash Display ${w}: ${res.status}`);
    writeFileSync(join(dir, `ClashDisplay-${w}.woff2`), Buffer.from(await res.arrayBuffer()));
    console.log(`fonts: ClashDisplay-${w}.woff2`);
  }
}
