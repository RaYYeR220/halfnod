import type { CSSProperties } from 'react';
import { HERO, type Box } from '../../../lib/hero/task';

/** The first page of the task, cropped at this height. */
const PAGE = { w: 1280, h: 1080 };

const step = HERO.steps[0];
const plan = step.reg.say;
/** Where row-column scanning is when Halfnod has landed. */
const crawl = step.rc.seq[plan.steps];
const at = ([x, y, w, h]: Box): CSSProperties => ({
  left: `${(x / PAGE.w) * 100}%`,
  top: `${(y / PAGE.h) * 100}%`,
  width: `${(w / PAGE.w) * 100}%`,
  height: `${(h / PAGE.h) * 100}%`,
});
const half = (n: number): number => n + 0.5;

/**
 * The hero's first frame, rendered on the server: the same page, boxes and tints the canvas draws, with the
 * canvas's camera done in CSS, so the canvas takes over without a jump. Without JavaScript it also shows
 * the highlight landed and row-column scanning still on its way.
 */
export function HeroStill() {
  const p = plan.p;
  return (
    <div className="still" aria-hidden="true">
      <div className="still-page is-shot">
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn at a tenth of its strength; the canvas loads the same file */}
        <img src={step.shot} width={PAGE.w} height={PAGE.h} alt="" fetchPriority="high" />
      </div>
      <div className="still-page">
        <svg viewBox={`0 0 ${PAGE.w} ${PAGE.h}`}>
          <defs>
            {step.els.flatMap(([id]) =>
              (p[id] ?? 0) < 0.03
                ? []
                : [
                    <radialGradient key={id} id={`heat-${id}`}>
                      <stop offset="0" stopColor="#4be3b0" stopOpacity={Math.min(0.34, p[id] * 0.85) * 0.9} />
                      <stop offset="1" stopColor="#4be3b0" stopOpacity="0" />
                    </radialGradient>,
                  ],
            )}
          </defs>
          {step.els.flatMap(([id, x, y, w, h]) =>
            (p[id] ?? 0) < 0.03 ? [] : [<circle key={id} cx={x + w / 2} cy={y + h / 2} r={Math.min(300, Math.max(w, h) * 0.62 + 40)} fill={`url(#heat-${id})`} />],
          )}
          {step.els.map(([id, x, y, w, h]) => {
            const amp = Math.min(0.62, Math.sqrt(p[id] ?? 0) * 1.05);
            const large = Math.max(0.15, Math.min(1, 30000 / (w * h || 1)));
            return (
              <rect
                key={id}
                x={half(x)}
                y={half(y)}
                width={Math.max(1, w - 1)}
                height={Math.max(1, h - 1)}
                rx="2"
                fill="#4be3b0"
                fillOpacity={amp > 0.02 ? amp * 0.38 * large : 0}
                stroke="#e9efe9"
                strokeOpacity={0.15 + amp * 0.45}
              />
            );
          })}
        </svg>
        <div className="nojs still-crawl" style={at(crawl.b)}>
          <span>Row-column · {crawl.l.toLowerCase()}</span>
        </div>
        <div className="nojs still-ring" style={at(step.target)}>
          <span>
            {step.action} · {plan.steps} steps
          </span>
        </div>
      </div>
      <p className="nojs still-goal">
        <b>Goal, said once</b> {HERO.sayGoal}
      </p>
    </div>
  );
}
