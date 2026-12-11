'use client';

import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { BBox } from '@halfnod/engine';
import { shotUrl, type Shot } from '../../lib/play/pack';
import type { Mark } from '../../lib/play/session';

const PAGE_W = 1280;

interface StageProps {
  taskId: string;
  shot: Shot;
  marks: Mark[];
  focus: BBox | null;
  /** Changes when a new page is shown; the camera starts at the top of each page. */
  pageKey: string;
  reduced: boolean;
  label: string;
  onKeyDown(e: KeyboardEvent<HTMLDivElement>): void;
  onKeyUp(e: KeyboardEvent<HTMLDivElement>): void;
  onBlur(): void;
  children?: ReactNode;
}

function useSize(ref: React.RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setSize({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/**
 * Where the camera should be along one axis (page px) so that the span [start, start + len) is in view,
 * moving as little as possible; a span longer than the view shows its start.
 */
export function cameraFor(prev: number, start: number | null, len: number, view: number, total: number): number {
  const max = Math.max(0, total - view);
  let y = prev;
  if (start !== null) {
    const margin = Math.min(72, view * 0.12);
    if (len > view - 2 * margin) y = start - margin;
    else if (start < y + margin) y = start - margin;
    else if (start + len > y + view - margin) y = start + len - view + margin;
  }
  return Math.round(Math.max(0, Math.min(max, y)));
}

/** Narrow screens keep the page at least this big and pan sideways instead. */
const MIN_SCALE = 0.42;

/** The real page screenshot with the scan's outlines on it. Takes Space/Enter as the switch while focused. */
export const Stage = forwardRef<HTMLDivElement, StageProps>(function Stage(props, ref) {
  const { taskId, shot, marks, focus, pageKey, reduced, label } = props;
  const vpRef = useRef<HTMLDivElement | null>(null);
  const { w, h } = useSize(vpRef);
  const s = w > 0 ? Math.max(w / PAGE_W, Math.min(MIN_SCALE, 1)) : 0;
  const viewW = s > 0 ? w / s : 0;
  const viewH = s > 0 ? h / s : 0;
  const [cam, setCam] = useState({ x: 0, y: 0 });
  const camRef = useRef({ x: 0, y: 0 });
  const lastPage = useRef(pageKey);
  const fx = focus ? focus[0] : null;
  const fy = focus ? focus[1] : null;
  const fw = focus ? focus[2] : 0;
  const fh = focus ? focus[3] : 0;

  useEffect(() => {
    if (lastPage.current !== pageKey) {
      lastPage.current = pageKey;
      camRef.current = { x: 0, y: 0 };
    }
    if (viewH <= 0) return;
    const next = {
      x: cameraFor(camRef.current.x, fx, fw, viewW, PAGE_W),
      y: cameraFor(camRef.current.y, fy, fh, viewH, shot.height),
    };
    camRef.current = next;
    setCam((c) => (c.x === next.x && c.y === next.y ? c : next));
  }, [fx, fy, fw, fh, viewW, viewH, shot.height, pageKey]);

  const lit = marks.find((m) => m.lit);
  let offscreen: 'above' | 'below' | 'uncaptured' | null = null;
  if (lit && viewH > 0) {
    const [, y, , bh] = lit.box;
    if (y >= shot.height) offscreen = 'uncaptured';
    else if (y + bh <= cam.y) offscreen = 'above';
    else if (y >= cam.y + viewH) offscreen = 'below';
  }

  return (
    <div
      ref={ref}
      className="pl-stage"
      tabIndex={0}
      role="application"
      aria-roledescription="switch playground"
      aria-label={label}
      onKeyDown={props.onKeyDown}
      onKeyUp={props.onKeyUp}
      onBlur={props.onBlur}
    >
      <div ref={vpRef} className="pl-vp">
        {s > 0 ? (
          <div
            className={reduced ? 'pl-page' : 'pl-page is-glide'}
            style={{ width: PAGE_W * s, height: shot.height * s, transform: `translate3d(${-cam.x * s}px, ${-cam.y * s}px, 0)` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size dataset screenshots, positioned in page pixels */}
            <img className="pl-shot" src={shotUrl(taskId, shot)} alt="" width={shot.width} height={shot.height} draggable={false} />
            {(shot.redact ?? []).map(([x, y, rw, rh], i) => (
              // A blurred copy of just this part of the screenshot: holds in every browser and in screenshots.
              <div key={`r${i}`} className="pl-redact" style={{ left: x * s, top: y * s, width: rw * s, height: rh * s }} aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element -- crop of the same screenshot */}
                <img src={shotUrl(taskId, shot)} alt="" style={{ left: -x * s, top: -y * s, width: PAGE_W * s }} draggable={false} />
              </div>
            ))}
            {marks.map((m, i) => {
              const [x, y, mw, mh] = m.box;
              const top = y * s;
              const cls = ['pl-mark', m.lit ? 'is-lit' : '', m.target ? 'is-target' : '', m.done ? 'is-done' : '', top - cam.y * s < 30 ? 'tag-in' : '']
                .filter(Boolean)
                .join(' ');
              return (
                <div
                  key={`${i}:${m.tag}`}
                  className={cls}
                  style={{ left: x * s, top, width: Math.max(4, mw * s), height: Math.max(4, Math.min(mh, shot.height - y + 8) * s) }}
                >
                  <span className="pl-mark-tag">{m.tag}</span>
                </div>
              );
            })}
          </div>
        ) : null}
        {offscreen && lit ? (
          <div className={`pl-off pl-off-${offscreen === 'above' ? 'top' : 'bottom'}`} aria-hidden="true">
            {offscreen === 'above' ? '↑' : '↓'} {lit.tag}{' '}
            {offscreen === 'uncaptured' ? 'is lower on the page than the screenshot goes' : offscreen === 'above' ? 'is above' : 'is below'}
          </div>
        ) : null}
        {props.children}
      </div>
    </div>
  );
});
