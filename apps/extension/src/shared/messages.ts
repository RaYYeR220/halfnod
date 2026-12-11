import type { El, LlmRanking, Mode } from '@halfnod/engine';
import type { LogEvent } from './log';

/** Body of POST {apiBase}/api/rank. */
export interface RankBody {
  goal: string | null;
  prev: string[];
  cands: { idx: number; el: El }[];
  host: string;
}

export type RankFailure = 'budget' | 'rate' | 'error' | 'offline' | 'off';
export type RankReply = { ok: true; ranking: LlmRanking; ms: number } | { ok: false; reason: RankFailure };

/** What a tab remembers across page loads. */
export interface TabState {
  active: boolean;
  goal: string | null;
  /** Previous actions in Mind2Web repr form, oldest first. */
  prev: string[];
  task: { id: string; startedAt: number } | null;
}

export const EMPTY_TAB: TabState = Object.freeze({ active: false, goal: null, prev: [], task: null }) as TabState;

/** Messages handled by the background worker. */
export type BgRequest =
  | { type: 'rank'; body: RankBody }
  | { type: 'log'; events: LogEvent[] }
  /** Writes buffered log events to storage now (before an export). */
  | { type: 'log-flush' }
  | { type: 'log-clear' }
  | { type: 'tab-state' }
  | { type: 'tab-update'; patch: Partial<TabState> }
  | { type: 'toggle'; tabId?: number }
  /** A switch press from outside the page (phone switch); tPress is epoch ms (timeOrigin + now). */
  | { type: 'press'; tPress: number }
  | { type: 'font'; weight: number };

export interface BgReplies {
  rank: RankReply;
  log: { ok: true };
  'log-flush': { ok: true };
  'log-clear': { ok: true };
  'tab-state': TabState;
  'tab-update': TabState;
  toggle: { active: boolean } | null;
  press: { delivered: boolean };
  font: { base64: string } | null;
}

export type AiState = 'on' | 'thinking' | 'paused' | 'private' | 'excluded' | 'off';

export interface ContentStatus {
  active: boolean;
  mode: Mode;
  switches: 1 | 2;
  paused: boolean;
  ai: AiState;
  host: string;
}

/** Messages handled by the content script of a tab. */
export type ContentRequest =
  | { type: 'set-active'; active: boolean }
  /** tPress is epoch ms (performance.timeOrigin + performance.now() where the press happened). */
  | { type: 'press'; tPress: number }
  | { type: 'status' };

export interface ContentReplies {
  'set-active': ContentStatus;
  press: { ok: boolean };
  status: ContentStatus;
}

export const PRESS_MESSAGE = 'press' as const;

/** Epoch milliseconds now, comparable across extension contexts. */
export function epochNow(): number {
  return performance.timeOrigin + performance.now();
}

/** An epoch press time on this document's performance.now() clock. */
export function toLocalTime(tEpoch: number): number {
  return tEpoch - performance.timeOrigin;
}
