export type BBox = [x: number, y: number, w: number, h: number];

export interface El {
  id: string;
  tag: string;
  text: string;
  role?: string;
  label?: string;
  placeholder?: string;
  inputType?: string;
  name?: string;
  href?: string;
  bbox: BBox;
  clickable: boolean;
}

export type Op = 'CLICK' | 'TYPE' | 'SELECT';

export interface Step {
  taskId: string;
  step: number;
  nSteps: number;
  website: string;
  domain: string;
  task: string;
  op: Op;
  value: string;
  target: string[];
  prev: string[];
  els: El[];
}

export interface Viewport {
  w: number;
  h: number;
}

export const DEFAULT_VIEWPORT: Viewport = Object.freeze({ w: 1280, h: 1080 });

/** Scan steps (highlight positions visited until the final press) and switch presses. */
export interface Cost {
  steps: number;
  presses: number;
}
