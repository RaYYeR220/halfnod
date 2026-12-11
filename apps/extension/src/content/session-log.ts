import type { LogEvent, LogKind } from '../shared/log';

export interface SessionLog {
  log(kind: LogKind, data?: Record<string, unknown>): void;
  /** Sends buffered events now (on page hide, task end). */
  flush(): void;
}

export interface SessionContext {
  host: string;
  task?: string;
}

/**
 * Buffers session events in the page and hands them to the background worker in batches, which
 * stores them. Steps fire every scan interval, so batching keeps messaging cheap.
 */
export function createSessionLog(
  send: (events: LogEvent[]) => void,
  context: () => SessionContext,
  opts: { flushMs?: number; now?: () => number } = {},
): SessionLog {
  const flushMs = opts.flushMs ?? 2000;
  const now = opts.now ?? Date.now;
  let buffer: LogEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    send(batch);
  };

  return {
    log(kind, data = {}) {
      const { host, task } = context();
      const event: LogEvent = { ...data, t: now(), kind, host };
      if (task) event.task = task;
      buffer.push(event);
      if (kind === 'task-start' || kind === 'task-stop') flush();
      else if (timer === undefined) timer = setTimeout(flush, flushMs);
    },
    flush,
  };
}
