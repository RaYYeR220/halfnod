/** How the site writes its numbers. */

export const whole = (x: number): string => Math.round(x).toLocaleString('en-US');
export const one = (x: number): string => x.toFixed(1);
export const two = (x: number): string => x.toFixed(2);
export const three = (x: number): string => x.toFixed(3);
/** "2.4×" */
export const times = (x: number): string => `${x.toFixed(1)}×`;
/** "25%" */
export const percent = (fraction: number): string => `${Math.round(fraction * 100)}%`;
/** Milliseconds as seconds: "1.2". */
export const secs = (ms: number): string => (ms / 1000).toFixed(1);
/** Scan steps as "3 min 06 s" at a step a second. */
export function minSec(steps: number): string {
  const s = Math.round(steps);
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
export const usd = (x: number): string => `$${x.toFixed(4)}`;
