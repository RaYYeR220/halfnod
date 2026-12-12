import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { NUMBERS } from '../../data/numbers';
import { HERO } from '../../lib/hero/task';
import { times, whole } from '../../lib/site/format';
import { OG_IMAGE } from '../../lib/site/meta';
import { HALFNOD, HIGHLIGHT_LANDS, NOW_THE } from './lettering';

export const dynamic = 'force-static';

const { tasks, methods } = NUMBERS.benchmark;
const step = HERO.steps[0];
const { p, steps } = step.reg.say;
const [tx, ty, tw, th] = step.target;
/** The hero's page at this scale, scrolled so the landed highlight sits in the top third. */
const K = 0.86;
const PAGE = { x: 50, y: -78 };
const font = (file: string): Promise<Buffer> => readFile(join(process.cwd(), 'src/app/og.png', file));

/** The share image: the hero's landed frame, the headline and the measured numbers. */
export async function GET(): Promise<Response> {
  const [figtree, geistMono] = await Promise.all([font('Figtree-600.ttf'), font('GeistMono-500.ttf')]);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#17261f', color: '#e9efe9', fontFamily: 'Figtree' }}>
        <svg width="1200" height="630" viewBox="0 0 1200 630" style={{ position: 'absolute', left: 0, top: 0 }}>
          <defs>
            <radialGradient id="heat">
              <stop offset="0" stopColor="#4be3b0" stopOpacity="0.3" />
              <stop offset="1" stopColor="#4be3b0" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="scrim" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="#17261f" stopOpacity="1" />
              <stop offset="0.38" stopColor="#17261f" stopOpacity="0.92" />
              <stop offset="0.62" stopColor="#17261f" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g transform={`translate(${PAGE.x} ${PAGE.y}) scale(${K})`}>
            <rect x="0" y="0" width="1280" height="1080" fill="#e9efe9" fillOpacity="0.05" />
            <circle cx={tx + tw / 2} cy={ty + th / 2} r="300" fill="url(#heat)" />
            <circle cx="640" cy="518" r="330" fill="url(#heat)" />
            {step.els.map(([id, x, y, w, h]) => (
              <rect
                key={id}
                x={x}
                y={y}
                width={w}
                height={h}
                rx="3"
                fill="#4be3b0"
                fillOpacity={w * h > 200_000 ? 0 : Math.min(0.3, Math.sqrt(p[id] ?? 0) * 0.42)}
                stroke="#e9efe9"
                strokeOpacity="0.3"
                strokeWidth="1.2"
              />
            ))}
          </g>
          <rect x="0" y="0" width="1200" height="630" fill="url(#scrim)" />
          <g transform={`translate(${PAGE.x} ${PAGE.y}) scale(${K})`}>
            <rect x={tx - 5} y={ty - 5} width={tw + 10} height={th + 10} rx="8" fill="#4be3b0" fillOpacity="0.22" stroke="#4be3b0" strokeWidth="5" />
            <rect x={tx - 1} y={ty - 1} width={tw + 2} height={th + 2} rx="4" fill="none" stroke="#0b130f" strokeWidth="3" />
          </g>
          <g transform="translate(60 72)" fill="#e9efe9">
            <circle cx="14" cy="-10" r="12" fill="none" stroke="#e9efe9" strokeWidth="2" />
            <path d="M14 -22a12 12 0 0 1 0 24z" />
            <path transform="translate(38 0) scale(0.3)" d={HALFNOD} />
          </g>
          <g fill="#e9efe9">
            <path transform="translate(56 466) scale(1.14)" d={NOW_THE} />
            <path transform="translate(56 572) scale(1.14)" d={HIGHLIGHT_LANDS} />
          </g>
        </svg>
        <div
          style={{
            position: 'absolute',
            left: PAGE.x + (tx - 7.5) * K,
            top: PAGE.y + (ty - 5) * K - 42,
            display: 'flex',
            padding: '5px 12px',
            borderRadius: 7,
            background: '#4be3b0',
            color: '#0b130f',
            fontSize: 21,
          }}
        >
          {`${step.action} · ${steps} steps`}
        </div>
        <div style={{ position: 'absolute', right: 60, bottom: 52, display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', fontFamily: 'Geist Mono', letterSpacing: '-0.045em', lineHeight: 1 }}>
            <span style={{ fontSize: 52, color: '#99a39c', marginBottom: 7 }}>{whole(methods.rowcol.mean)}</span>
            <span style={{ fontSize: 34, color: '#99a39c', margin: '0 16px 12px' }}>→</span>
            <span style={{ fontSize: 84 }}>{whole(methods.spoken.mean)}</span>
          </div>
          <div style={{ display: 'flex', fontSize: 23, color: '#c9d1cb', marginTop: 10 }}>scan steps per web task</div>
          <div style={{ display: 'flex', fontSize: 23, color: '#c9d1cb', marginTop: 4 }}>
            {`${times(methods.spoken.timesFewer)} fewer, on ${tasks} real tasks`}
          </div>
        </div>
      </div>
    ),
    {
      width: OG_IMAGE.width,
      height: OG_IMAGE.height,
      fonts: [
        { name: 'Figtree', data: figtree, weight: 600, style: 'normal' },
        { name: 'Geist Mono', data: geistMono, weight: 500, style: 'normal' },
      ],
    },
  );
}
