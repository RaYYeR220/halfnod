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

/** One task of a field session, as the export summarises it. */
export interface TaskSummary {
  task: string;
  /** Settings when the task started. */
  mode: string | null;
  ui: string | null;
  switches: number | null;
  /** How the goal was given during the task (the last source set), or null if there was none. */
  goalSource: string | null;
  presses: number;
  steps: number;
  selections: number;
  undos: number;
  actions: number;
  start: number;
  end: number | null;
  /** From Start task to Finish task or Give up task; null while the task was never ended. */
  durationMs: number | null;
  /** Ended with Finish task (not given up, not left open). */
  completed: boolean;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** The exported file: events plus a summary per task. Goal texts are never in the log, only where goals came from. */
export function exportDocument(log: readonly LogEvent[], exportedAt: number = Date.now()) {
  const tasks = new Map<string, TaskSummary>();
  for (const e of log) {
    if (!e.task) continue;
    let s = tasks.get(e.task);
    if (!s) {
      s = {
        task: e.task,
        mode: null,
        ui: null,
        switches: null,
        goalSource: null,
        presses: 0,
        steps: 0,
        selections: 0,
        undos: 0,
        actions: 0,
        start: e.t,
        end: null,
        durationMs: null,
        completed: false,
      };
      tasks.set(e.task, s);
    }
    switch (e.kind) {
      case 'task-start':
        s.start = e.t;
        s.mode = str(e.mode);
        s.ui = str(e.ui);
        s.switches = typeof e.switches === 'number' ? e.switches : null;
        s.goalSource = str(e.goalSource) ?? s.goalSource;
        break;
      case 'task-stop':
        s.end = e.t;
        s.completed = e.completed !== false;
        break;
      case 'goal':
        s.goalSource = str(e.source) ?? s.goalSource;
        break;
      case 'press':
        s.presses++;
        break;
      case 'step':
        s.steps++;
        break;
      case 'select':
        s.selections++;
        break;
      case 'undo':
        s.undos++;
        break;
      case 'action':
        s.actions++;
        break;
    }
  }
  for (const s of tasks.values()) s.durationMs = s.end === null ? null : Math.max(0, s.end - s.start);
  return { format: 'halfnod-session/2', exportedAt: new Date(exportedAt).toISOString(), tasks: [...tasks.values()], events: log };
}
