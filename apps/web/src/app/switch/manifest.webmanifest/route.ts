export const dynamic = 'force-static';

/**
 * No start_url on purpose: browsers then use the page the switch was installed from, which carries the
 * pairing room in its fragment, so the installed app opens already paired.
 */
const MANIFEST = {
  name: 'Halfnod switch',
  short_name: 'Halfnod',
  description: 'Your phone as a big wireless switch for Halfnod on your computer.',
  scope: '/switch',
  display: 'standalone',
  orientation: 'any',
  background_color: '#17261f',
  theme_color: '#17261f',
  icons: [
    { src: '/switch/icons/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/switch/icons/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/switch/icons/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

export function GET(): Response {
  return new Response(JSON.stringify(MANIFEST), { headers: { 'content-type': 'application/manifest+json' } });
}
