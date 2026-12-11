export type LogKind =
  | 'activate'
  | 'deactivate'
  | 'task-start'
  | 'task-stop'
  | 'mode'
  | 'press'
  | 'step'
  | 'select'
  | 'action'
  | 'undo'
  | 'back'
  | 'pause'
  | 'resume'
  | 'goal'
  /** The goal menu's "Say it on your phone": waiting for the goal from the phone. */
  | 'goal-listen'
  | 'page'
  | 'ai'
  | 'phone';

/** One session-log entry. Typed text is never logged, only its length. */
export interface LogEvent {
  /** Epoch milliseconds. */
  t: number;
  kind: LogKind;
  host: string;
  task?: string;
  [key: string]: unknown;
}

export const LOG_KEY = 'sessionLog';
export const LOG_MAX = 50_000;

/** Appends events, dropping the oldest beyond max. */
export function appendEvents(log: readonly LogEvent[], events: readonly LogEvent[], max = LOG_MAX): LogEvent[] {
  const next = log.concat(events);
  return next.length > max ? next.slice(next.length - max) : next;
}

export function exportFileName(at: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `halfnod-session-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}.json`;
}

/** The exported file: events plus a summary per task. */
export function exportDocument(log: readonly LogEvent[], exportedAt: number = Date.now()) {
  const tasks = new Map<string, { task: string; goal: unknown; start: number; end: number | null; presses: number; steps: number; selections: number; undos: number; actions: number }>();
  for (const e of log) {
    if (!e.task) continue;
    let s = tasks.get(e.task);
    if (!s) {
      s = { task: e.task, goal: null, start: e.t, end: null, presses: 0, steps: 0, selections: 0, undos: 0, actions: 0 };
      tasks.set(e.task, s);
    }
    if (e.kind === 'task-start') {
      s.start = e.t;
      s.goal = e.goal ?? null;
    }
    if (e.kind === 'task-stop') s.end = e.t;
    if (e.kind === 'press') s.presses++;
    if (e.kind === 'step') s.steps++;
    if (e.kind === 'select') s.selections++;
    if (e.kind === 'undo') s.undos++;
    if (e.kind === 'action') s.actions++;
  }
  return { format: 'halfnod-session/1', exportedAt: new Date(exportedAt).toISOString(), tasks: [...tasks.values()], events: log };
}
