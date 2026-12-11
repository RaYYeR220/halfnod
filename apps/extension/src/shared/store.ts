import { browser } from 'wxt/browser';
import type { BgReplies, BgRequest, ContentReplies, ContentRequest } from './messages';
import { LOG_KEY, type LogEvent } from './log';
import { normalizeSettings, SETTINGS_KEY, type Settings } from './settings';

export async function loadSettings(): Promise<Settings> {
  const got = await browser.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(got[SETTINGS_KEY]);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = normalizeSettings({ ...(await loadSettings()), ...patch });
  await browser.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export function watchSettings(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && SETTINGS_KEY in changes) cb(normalizeSettings(changes[SETTINGS_KEY].newValue));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** The stored session log as written so far (the background may hold a second of newer events). */
export async function readLog(): Promise<LogEvent[]> {
  const got = await browser.storage.local.get(LOG_KEY);
  const log = got[LOG_KEY];
  return Array.isArray(log) ? (log as LogEvent[]) : [];
}

/** Sends a message to the background worker; null when it is unreachable. */
export async function toBackground<T extends BgRequest>(msg: T): Promise<BgReplies[T['type']] | null> {
  try {
    return ((await browser.runtime.sendMessage(msg)) as BgReplies[T['type']] | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Sends a message to a tab's content script; null when none is listening there. */
export async function toTab<T extends ContentRequest>(tabId: number, msg: T): Promise<ContentReplies[T['type']] | null> {
  try {
    return ((await browser.tabs.sendMessage(tabId, msg)) as ContentReplies[T['type']] | undefined) ?? null;
  } catch {
    return null;
  }
}
