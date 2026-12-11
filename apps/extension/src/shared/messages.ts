import type { El, LlmRanking, Mode } from '@halfnod/engine';
import type { LogEvent } from './log';
import type { PhoneLink, PhoneStatus } from './phone';
import type { MenuUi } from './settings';

/** Body of POST {apiBase}/api/rank. */
export interface RankBody {
  goal: string | null;
  prev: string[];
  cands: { idx: number; el: El }[];
  host: string;
}

/** 'model': the service answered, but the model's answer could not be used (garbled or timed out). */
export type RankFailure = 'budget' | 'rate' | 'error' | 'model' | 'offline' | 'off';
export type RankReply = { ok: true; ranking: LlmRanking; ms: number } | { ok: false; reason: RankFailure };

/** Where a goal came from: said on the phone, typed with the scanning keyboard, or entered in the popup. */
export type GoalSource = 'voice' | 'typed' | 'popup';

export const GOAL_SOURCES: readonly GoalSource[] = ['voice', 'typed', 'popup'];

/** What a tab remembers across page loads. */
export interface TabState {
  active: boolean;
  goal: string | null;
  goalSource: GoalSource | null;
  /** Previous actions in Mind2Web repr form, oldest first. */
  prev: string[];
  task: { id: string; startedAt: number } | null;
}

export const EMPTY_TAB: TabState = Object.freeze({ active: false, goal: null, goalSource: null, prev: [], task: null }) as TabState;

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
  | { type: 'press'; tPress: number; src?: PressSource; lagMs?: number }
  /** A goal for a tab (the active one unless tabId is given); null clears it. From the phone (offscreen) or the popup. */
  | { type: 'goal'; text: string | null; src: GoalSource; tabId?: number }
  | { type: 'font'; weight: number }
  /** Popup/options: start (or show) the phone pairing; makes a room the first time. */
  | { type: 'phone-pair' }
  | { type: 'phone-unpair' }
  /** Offscreen document: what to run (null = no phone paired). */
  | { type: 'phone-config' }
  /** Offscreen document: the link changed. */
  | { type: 'phone-status'; status: PhoneStatus }
  /** Pages: is a phone paired, and is it connected right now? */
  | { type: 'phone-link' };

export interface BgReplies {
  rank: RankReply;
  log: { ok: true };
  'log-flush': { ok: true };
  'log-clear': { ok: true };
  'tab-state': TabState;
  'tab-update': TabState;
  toggle: { active: boolean } | null;
  press: { delivered: boolean; activated?: boolean };
  goal: { delivered: boolean; activated?: boolean };
  font: { base64: string } | null;
  'phone-pair': { room: string; url: string };
  'phone-unpair': { ok: true };
  'phone-config': { room: string; base: string } | null;
  'phone-status': { ok: true };
  'phone-link': PhoneLink;
}

export type PressSource = 'phone';

export type AiState = 'on' | 'thinking' | 'paused' | 'private' | 'excluded' | 'off';

export interface ContentStatus {
  active: boolean;
  mode: Mode;
  ui: MenuUi;
  goal: string | null;
  switches: 1 | 2;
  paused: boolean;
  ai: AiState;
  host: string;
}

/** Messages handled by the content script of a tab. */
export type ContentRequest =
  | { type: 'set-active'; active: boolean }
  /** tPress is epoch ms (performance.timeOrigin + performance.now() where the press happened). */
  | { type: 'press'; tPress: number; src?: PressSource; lagMs?: number }
  | { type: 'status' }
  /** The phone switch connected, dropped, or was unpaired. */
  | { type: 'phone'; link: PhoneLink }
  /** A new goal (null clears it), already checked by cleanGoalText. */
  | { type: 'goal'; text: string | null; src: GoalSource };

export interface ContentReplies {
  'set-active': ContentStatus;
  press: { ok: boolean };
  status: ContentStatus;
  phone: { ok: true };
  goal: { ok: true; active: boolean };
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
