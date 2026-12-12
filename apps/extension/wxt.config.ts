import { createRequire } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'wxt';

const require = createRequire(import.meta.url);
const fontDir = path.join(path.dirname(require.resolve('@fontsource/atkinson-hyperlegible-next/package.json')), 'files');
const FONT_WEIGHTS = [400, 700];
/** public/icon: the half-filled circle. */
const ICONS = Object.fromEntries([16, 32, 48, 128].map((px) => [px, `icon/${px}.png`]));

export default defineConfig({
  imports: false,
  vite: () => ({
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  }),
  manifest: {
    name: 'Halfnod',
    description: 'Browse any website with one switch: Halfnod predicts your next step so a single press does it.',
    icons: ICONS,
    action: { default_icon: ICONS },
    permissions: ['storage', 'offscreen'],
    host_permissions: ['https://halfnod.vercel.app/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    commands: {
      'toggle-halfnod': {
        suggested_key: { default: 'Alt+Shift+H' },
        description: 'Turn Halfnod on or off on this tab',
      },
    },
  },
  hooks: {
    'build:publicAssets': (_wxt, files) => {
      for (const w of FONT_WEIGHTS) {
        const name = `atkinson-hyperlegible-next-latin-${w}-normal.woff2`;
        files.push({ absoluteSrc: path.join(fontDir, name), relativeDest: `fonts/${name}` });
      }
      files.push({ absoluteSrc: path.join(fontDir, '..', 'LICENSE'), relativeDest: 'fonts/OFL.txt' });
    },
  },
});
