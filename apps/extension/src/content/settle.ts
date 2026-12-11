export type SettleResult = 'quiet' | 'navigated' | 'timeout';

export interface SettleOptions {
  /** No DOM change for this long counts as settled (default 300 ms). */
  quietMs?: number;
  /** Give up waiting after this long (default 3000 ms): pages with carousels never go quiet. */
  maxMs?: number;
  /** Mutations on this node (the overlay host) do not count. */
  ignore?: Node | null;
}

/** Resolves once the page has stopped changing, is unloading, or maxMs has passed. */
export function settle(doc: Document, opts: SettleOptions = {}): Promise<SettleResult> {
  const quietMs = opts.quietMs ?? 300;
  const maxMs = opts.maxMs ?? 3000;
  const win = doc.defaultView;
  return new Promise((resolve) => {
    let quiet: ReturnType<typeof setTimeout>;
    const finish = (r: SettleResult): void => {
      clearTimeout(quiet);
      clearTimeout(limit);
      observer.disconnect();
      win?.removeEventListener('pagehide', onLeave);
      win?.removeEventListener('beforeunload', onLeave);
      resolve(r);
    };
    const restart = (): void => {
      clearTimeout(quiet);
      quiet = setTimeout(() => finish('quiet'), quietMs);
    };
    const onLeave = (): void => finish('navigated');
    const observer = new MutationObserver((records) => {
      if (records.some((r) => r.target !== opts.ignore)) restart();
    });
    observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    win?.addEventListener('pagehide', onLeave);
    win?.addEventListener('beforeunload', onLeave);
    const limit = setTimeout(() => finish('timeout'), maxMs);
    restart();
  });
}
