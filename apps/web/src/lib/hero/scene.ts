import type { Replay } from './replay';
import type { Box } from './task';

/** Page pixels → screen: scale, left edge, top edge, and how far the page is scrolled (page px). */
interface Camera {
  k: number;
  ox: number;
  oy: number;
  cy: number;
}

const CAMERA_MS = 760;
/** The press: one dim this long, never a flash. */
const PRESS_MS = 120;
const PAGE_W = 1280;
const ACCENT = '#4be3b0';
const DEEP = '#0b130f';
const INK = '#e9efe9';
const ink = (a: number): string => `rgba(233,239,233,${a})`;
const mint = (a: number): string => `rgba(75,227,176,${a})`;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOut = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clip = (s: string, n: number): string => s.slice(0, n);

export interface SceneOptions {
  reduce: boolean;
  /** Font stacks for labels and for numbers, as CSS. */
  sans: string;
  mono: string;
  /** Asks for another frame when a page image arrives while nothing moves. */
  onImage: () => void;
}

/**
 * Draws the replay: the real page as the boxes a scanner can reach, each tinted by the model's
 * probability, Halfnod's highlight and row-column scanning's dashed one. Geometry and alphas follow the
 * design exactly; the server's still (hero-still.tsx) uses the same camera in CSS.
 */
export class FieldScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly replay: Replay;
  private readonly o: SceneOptions;
  private readonly images: (HTMLImageElement | null)[];
  private w = 0;
  private h = 0;
  private dpr = 1;
  private narrow = false;
  private small = false;
  private cam: Camera = { k: 0.8, ox: 0, oy: 96, cy: 0 };
  private move: { from: Camera; to: Camera; at: number } | null = null;
  private landed = { index: -1, at: 0 };

  constructor(canvas: HTMLCanvasElement, replay: Replay, options: SceneOptions) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d canvas');
    this.canvas = canvas;
    this.ctx = ctx;
    this.replay = replay;
    this.o = options;
    this.images = replay.task.steps.map(() => null);
    this.loadImage(0);
    this.resize();
  }

  /** The other pages of the task, once the first is on screen. */
  loadAll(): void {
    this.images.forEach((_, i) => this.loadImage(i));
  }

  private loadImage(i: number): void {
    if (this.images[i]) return;
    const im = new Image();
    im.decoding = 'async';
    im.onload = this.o.onImage;
    im.src = this.replay.task.steps[i].shot;
    this.images[i] = im;
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.narrow = window.innerWidth < 1080;
    this.small = window.innerWidth < 760;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.jump();
  }

  /** The camera goes straight to the current page (a restart, a resize). */
  jump(): void {
    this.cam = this.cameraFor(this.replay.index);
    this.move = null;
  }

  /** The camera glides to the current page. */
  glide(now: number): void {
    this.move = { from: { ...this.cam }, to: this.cameraFor(this.replay.index), at: now };
  }

  private cameraFor(index: number): Camera {
    const { w, h } = this;
    const { target, shotH } = this.replay.task.steps[index];
    const [tx, ty, tw, th] = target;
    let k: number;
    let ox: number;
    let oy: number;
    let focusY: number;
    if (this.narrow) {
      k = this.small ? Math.max(0.42, Math.min(0.56, w / 740)) : Math.max(0.5, Math.min(0.72, w / 1180));
      oy = this.small ? 116 : 132;
      focusY = oy + (h - oy) * 0.34;
      ox = Math.min(14, Math.max(w - PAGE_W * k - 14, w / 2 - (tx + tw / 2) * k));
    } else {
      const pad = Math.max(20, Math.min(64, w * 0.044));
      k = Math.max(0.5, Math.min(1, (w - 2 * pad) / PAGE_W, (h * 0.62) / 640));
      oy = 112;
      focusY = oy + (h * 0.56 - oy) * 0.46;
      ox = Math.round((w - PAGE_W * k) / 2);
    }
    const visible = (h - oy) / k;
    const wanted = ty + th / 2 - (focusY - oy) / k;
    return { k, ox, oy, cy: Math.max(0, Math.min(wanted, Math.max(0, shotH - visible * 0.62))) };
  }

  private moveCamera(now: number): void {
    if (!this.move) return;
    const { from, to, at } = this.move;
    const t = this.o.reduce ? 1 : Math.min(1, (now - at) / CAMERA_MS);
    const e = easeInOut(t);
    this.cam = { k: lerp(from.k, to.k, e), ox: lerp(from.ox, to.ox, e), oy: lerp(from.oy, to.oy, e), cy: lerp(from.cy, to.cy, e) };
    if (t >= 1) this.move = null;
  }

  private project(b: Box): Box {
    const { k, ox, oy, cy } = this.cam;
    return [ox + b[0] * k, oy + (b[1] - cy) * k, b[2] * k, b[3] * k];
  }

  /** Where the value card goes: under the field it fills. */
  cardPosition(cardWidth: number): { left: number; top: number } {
    const [x, y, , h] = this.project(this.replay.step.target);
    return { left: Math.round(Math.max(12, Math.min(this.w - cardWidth - 12, x))), top: Math.round(y + h + 14) };
  }

  // ---------- drawing helpers ----------

  private rect(x: number, y: number, w: number, h: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, r);
  }

  private get top(): number {
    return this.cam.oy - 10;
  }

  private get bottom(): number {
    return this.h - 6;
  }

  private clampBox([x, y, w, h]: Box): Box {
    const x0 = Math.max(4, x);
    const y0 = Math.max(this.top, y);
    const x1 = Math.min(this.w - 4, x + w);
    const y1 = Math.min(this.bottom, y + h);
    return [x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)];
  }

  private get numberFont(): string {
    return `500 12px ${this.o.mono}`;
  }

  private ghostLabel(x: number, y: number, text: string): void {
    const { ctx } = this;
    ctx.font = this.numberFont;
    const tw = Math.ceil(ctx.measureText(text).width) + 14;
    const left = Math.max(8, Math.min(this.w - tw - 8, x));
    ctx.fillStyle = 'rgba(23,38,31,.92)';
    this.rect(left, y, tw, 21, 5);
    ctx.fill();
    ctx.strokeStyle = ink(0.35);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = ink(0.92);
    ctx.fillText(text, left + 7, y + 15);
  }

  private dashed(draw: () => void): void {
    const { ctx } = this;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = ink(0.75);
    ctx.lineWidth = 1.25;
    draw();
    ctx.stroke();
    ctx.restore();
  }

  // ---------- layers ----------

  private underlay(index: number, alpha: number): void {
    const im = this.images[index];
    if (!im?.complete || !im.naturalWidth || alpha <= 0) return;
    const { ctx, cam } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.filter = 'grayscale(1) contrast(1.15)';
    ctx.beginPath();
    ctx.rect(0, this.top, this.w, this.h);
    ctx.clip();
    ctx.drawImage(im, cam.ox, cam.oy - cam.cy * cam.k, PAGE_W * cam.k, im.naturalHeight * cam.k);
    ctx.restore();
  }

  private drawField(now: number, paused: boolean): void {
    const { ctx, cam, replay } = this;
    const { reduce } = this.o;
    const step = replay.step;
    const since = (now - replay.dealtAt) / 650;
    const dealt = reduce ? 1 : easeOut(since);
    const mix = reduce ? 1 : easeOut((now - replay.regimeAt) / 1100);
    const after = step.reg[replay.regime].p;
    const before = step.reg[replay.previousRegime].p;
    const probability = (id: string): number => lerp(before[id] ?? 0, after[id] ?? 0, mix);
    const breath = reduce || paused ? 0 : (now / 4200) * Math.PI * 2;
    const leaving = replay.previousIndex >= 0 && replay.previousIndex !== replay.index && since < 1;

    // The page's edges and, faintly, the page itself.
    ctx.strokeStyle = ink(0.12);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const x of [Math.round(cam.ox) + 0.5, Math.round(cam.ox + PAGE_W * cam.k) + 0.5]) {
      ctx.moveTo(x, this.top);
      ctx.lineTo(x, this.h);
    }
    ctx.stroke();
    const shade = this.small ? 0.07 : 0.095;
    if (leaving) this.underlay(replay.previousIndex, shade * (1 - dealt));
    this.underlay(replay.index, shade * dealt);
    if (leaving) {
      ctx.strokeStyle = ink(0.16 * (1 - dealt));
      for (const [, ...b] of replay.task.steps[replay.previousIndex].els) {
        const [x, y, w, h] = this.project(b);
        if (y > this.h || y + h < 0) continue;
        this.rect(x + 0.5, y + 0.5, w, h, 2);
        ctx.stroke();
      }
    }

    // Heat: where the model expects the next click.
    step.els.forEach(([id, ...b], i) => {
      const p = probability(id);
      if (p < 0.03) return;
      const [x, y, w, h] = this.project(b);
      if (y > this.h || y + h < this.top) return;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const radius = Math.min(260, Math.max(w, h) * 0.62 + 40 * cam.k);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      g.addColorStop(0, mint(Math.min(0.34, p * 0.85) * (0.8 + 0.2 * Math.sin(breath + i * 0.7)) * dealt));
      g.addColorStop(1, mint(0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    });

    // Every element the scanner can reach.
    step.els.forEach(([id, ...b], i) => {
      const d = reduce ? 1 : easeOut(since - i * 0.0016);
      if (d <= 0) return;
      const [x, y0, w, h] = this.project(b);
      const y = y0 + (1 - d) * 6;
      if (y > this.h || y + h < this.top || x > this.w || x + w < 0) return;
      const amp = Math.min(0.62, Math.sqrt(probability(id)) * 1.05);
      if (amp > 0.02) {
        const large = Math.max(0.15, Math.min(1, 30000 / (b[2] * b[3] || 1)));
        ctx.fillStyle = mint(amp * (0.82 + 0.18 * Math.sin(breath + i * 0.7)) * 0.42 * d * large);
        this.rect(x, y, w, h, 2);
        ctx.fill();
      }
      ctx.strokeStyle = ink((0.15 + amp * 0.45) * d);
      ctx.lineWidth = 1;
      this.rect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.max(1, w - 1), Math.max(1, h - 1), 2);
      ctx.stroke();
    });

    if (since > 0.6 && replay.phase !== 'end' && replay.phase !== 'intro') this.drawGuesses(after);
  }

  /** The model's top guesses carry their probability. */
  private drawGuesses(p: Readonly<Record<string, number>>): void {
    const { ctx, cam } = this;
    const step = this.replay.step;
    ctx.font = `500 ${this.small ? 11 : 12}px ${this.o.mono}`;
    const used: [number, number][] = [];
    for (const id of this.replay.plan.top.slice(0, this.small ? 1 : 3)) {
      const el = step.els.find((e) => e[0] === id);
      const prob = p[id] ?? 0;
      if (!el || prob < 0.02) continue;
      const [x, y, w, h] = this.project([el[1], el[2], el[3], el[4]]);
      if (y < this.top + 20 || y > this.h * (this.narrow ? 0.8 : 0.6)) continue;
      const name = step.labels[id];
      const label = `${name ? `${clip(name, 24)} · ` : ''}${Math.round(prob * 100)}%`;
      const tw = ctx.measureText(label).width;
      let lx = x + w + 10;
      let ly = y + Math.min(h, 24) / 2 + 4;
      if (lx + tw > Math.min(this.w - 8, cam.ox + PAGE_W * cam.k + 120)) {
        lx = Math.max(8, x + w - tw);
        ly = y - 8;
      }
      if (used.some(([ux, uy]) => Math.abs(uy - ly) < 16 && Math.abs(ux - lx) < 220)) continue;
      used.push([lx, ly]);
      ctx.fillStyle = 'rgba(23,38,31,.78)';
      ctx.fillRect(lx - 4, ly - 12, tw + 8, 17);
      ctx.fillStyle = 'rgba(201,209,203,.95)';
      ctx.fillText(label, lx, ly);
    }
  }

  /** Row-column scanning on the same page, dashed. */
  private drawRowColumn(cardShown: boolean): void {
    const { ctx, cam, replay } = this;
    if (replay.phase === 'end' || replay.phase === 'intro') return;
    const step = replay.step;
    const { seq } = step.rc;
    const tally = replay.phase === 'tally';
    const g = tally ? step.rowcol : replay.crawl;
    if (g <= 0) return;
    let box = step.target;
    let label: string;
    if (g <= seq.length) {
      const item = seq[g - 1];
      box = item.b;
      label = tally
        ? `Row-column: ${step.rowcol - replay.tallyFrom} more steps to get here`
        : item.k === 'next'
          ? 'Row-column · next page'
          : `Row-column · ${item.l.toLowerCase()}`;
      if (item.k === 'next') {
        const y = Math.min(this.bottom - 30, Math.max(this.top + 30, cam.oy + (item.b[1] + 1080 - cam.cy) * cam.k));
        const right = cam.ox + PAGE_W * cam.k;
        this.dashed(() => {
          ctx.beginPath();
          ctx.moveTo(cam.ox, y);
          ctx.lineTo(right, y);
        });
        this.ghostLabel(right - 170, y + 6, label);
        return;
      }
    } else {
      const typed = g - seq.length;
      label =
        tally || typed >= step.rcEntry
          ? `Row-column keyboard: "${step.value}" letter by letter, ${step.rcEntry} steps`
          : `Row-column keyboard: letter by letter · ${typed} of ${step.rcEntry}`;
    }
    const raw = this.project(box);
    const above = raw[1] + raw[3] < this.top;
    const below = raw[1] > this.bottom;
    const [x, y, w, h] = this.clampBox(raw);
    this.dashed(() => {
      if (above || below) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y);
      } else this.rect(x - 3, y - 3, w + 6, h + 6, 4);
    });
    if (above) label += ' ↑';
    if (below) label += ' ↓';
    ctx.font = this.numberFont;
    const tw = ctx.measureText(label).width + 14;
    let ly = above ? y + 8 : y + h + 7;
    // The value card sits below the field, so the label moves above it.
    if (ly > this.bottom - 24 || (cardShown && !above && !below)) ly = y - 30;
    this.ghostLabel(Math.max(8, Math.min(this.w - tw - 8, x + w - tw + 3)), ly, label);
  }

  /** Halfnod's highlight: a 3 px ring, an ink inner outline so it holds on any page, and a text tag. */
  private ring(b: Box, text: string, filled: boolean, now: number, landedAt: number): void {
    const { ctx } = this;
    const [x, y, w, h] = this.clampBox(this.project(b));
    const grow = landedAt ? (1 - easeOut((now - landedAt) / 380)) * 7 : 0;
    if (filled) {
      ctx.fillStyle = mint(0.22);
      this.rect(x - 3, y - 3, w + 6, h + 6, 5);
      ctx.fill();
    }
    ctx.lineWidth = now - this.replay.pressedAt < PRESS_MS ? 4.5 : 3;
    ctx.strokeStyle = ACCENT;
    this.rect(x - 4 - grow, y - 4 - grow, w + 8 + grow * 2, h + 8 + grow * 2, 6);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = DEEP;
    this.rect(x - 1, y - 1, w + 2, h + 2, 3);
    ctx.stroke();
    ctx.font = `700 13px ${this.o.sans}`;
    const tw = ctx.measureText(text).width + 16;
    const tx = Math.max(8, Math.min(this.w - tw - 8, x - 4));
    let ty = y - 30;
    // A tall group at the top edge carries its tag inside.
    if (ty < this.top + 2) ty = h > 120 ? y + 8 : y + h + 8;
    ctx.fillStyle = ACCENT;
    this.rect(tx, ty, tw, 23, 5);
    ctx.fill();
    ctx.fillStyle = DEEP;
    ctx.fillText(text, tx + 8, ty + 16);
  }

  private drawHalfnod(now: number): void {
    const { ctx, replay, cam } = this;
    const { phase, step } = replay;
    if (phase === 'intro') return;
    if (phase === 'end') {
      this.ring(step.target, clip(`Done · ${replay.task.task.replace(/\.$/, '')}`, 64), true, now, 0);
      return;
    }
    if (phase === 'scan') {
      const kids = replay.plan.levels[replay.level].kids;
      const kid = kids[replay.lit];
      if (!kid) return;
      const last = replay.level === replay.plan.levels.length - 1 && replay.lit === replay.wanted;
      this.ring(kid.b, kid.n > 1 ? `Group · ${kid.n} items` : last ? step.action : clip(kid.l || 'Item', 30), false, now, 0);
      return;
    }
    if (phase === 'value') {
      this.ring(step.target, 'Typing here', false, now, 0);
      return;
    }
    if (this.landed.index !== replay.index) this.landed = { index: replay.index, at: now };
    const steps = `${replay.count} step${replay.count > 1 ? 's' : ''}`;
    this.ring(step.target, replay.typed ? `Typed "${step.value}" · ${steps}` : `${step.action} · ${steps}`, true, now, this.landed.at);
    if (!replay.typed) return;
    const [x, y, , h] = this.project(step.target);
    const letters = this.o.reduce ? step.value.length : Math.min(step.value.length, Math.floor((now - replay.typedAt) / 55) + 1);
    ctx.font = `600 ${Math.max(14, Math.round(h * 0.42))}px ${this.o.sans}`;
    ctx.fillStyle = INK;
    ctx.fillText(step.value.slice(0, letters), x + Math.min(52 * cam.k, 44), y + h / 2 + h * 0.15);
  }

  /** The goal, as said. */
  private drawGoal(now: number): void {
    const { ctx, replay, cam } = this;
    const say = replay.regime === 'say';
    const listening = replay.phase === 'intro' && say && !this.o.reduce;
    const goal = say ? replay.task.sayGoal : replay.task.fullGoal;
    const words = goal.split(' ');
    const shown = listening ? words.slice(0, Math.floor((now - replay.introAt) / 150) + 1).join(' ') : goal;
    const head = say ? (replay.phase === 'intro' ? '● Listening' : 'Goal, said once') : 'Goal, full sentence';
    const x = Math.max(12, this.narrow ? 14 : cam.ox);
    const y = cam.oy - 42;
    const headFont = `600 13px ${this.o.sans}`;
    const bodyFont = `500 13px ${this.o.sans}`;
    ctx.font = headFont;
    const headWidth = ctx.measureText(head).width;
    ctx.font = bodyFont;
    const room = this.w - x - 24 - headWidth - 34 - (this.small ? 96 : 0);
    let body = shown;
    while (ctx.measureText(body).width > room && body.length > 8) body = body.slice(0, -2);
    if (body !== shown) body = `${body.trimEnd()}…`;
    ctx.fillStyle = 'rgba(15,26,21,.92)';
    this.rect(x, y, headWidth + ctx.measureText(body).width + 34, 28, 14);
    ctx.fill();
    ctx.strokeStyle = ink(0.3);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = headFont;
    ctx.fillStyle = INK;
    ctx.fillText(head, x + 13, y + 18.5);
    ctx.font = bodyFont;
    ctx.fillStyle = 'rgba(201,209,203,.98)';
    ctx.fillText(body, x + 13 + headWidth + 10, y + 18.5);
  }

  draw(now: number, view: { paused: boolean; cardShown: boolean }): void {
    const { ctx } = this;
    this.moveCamera(now);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalAlpha = now - this.replay.pressedAt < PRESS_MS ? 0.72 : 1;
    this.drawField(now, view.paused);
    ctx.globalAlpha = 1;
    this.drawRowColumn(view.cardShown);
    this.drawHalfnod(now);
    this.drawGoal(now);
  }
}
