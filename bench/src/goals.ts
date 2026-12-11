import { llmCandidates, tokens, type El, type LlmRequest, type LlmStatus, type Step } from '@halfnod/engine';

export const GOAL_SUGGESTIONS = 6;
const GOAL_MAX_CHARS = 100;
const TEXT_MAX = 60;
const ATTR_MAX = 40;

const SYSTEM = `You help a person who browses the web with a single switch. They have just opened the page below and have not said what they want.
Suggest the ${GOAL_SUGGESTIONS} goals they most likely have on this website, most likely first. Each goal is a short imperative phrase of at most 10 words, such as "Search for a used car" or "Check order status".
Use words that fit the page. Do not invent names, places, dates or numbers.
The page is described by its website and candidate elements, one per line: tag|text|attributes.
Reply with one JSON object and nothing else: {"goals":["...", "..."]}`;

function clean(s: string | undefined, max: number): string {
  const t = (s ?? '').replace(/[|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function line(el: El): string {
  const attrs = [
    ['role', el.role],
    ['label', el.label],
    ['placeholder', el.placeholder],
    ['type', el.inputType],
  ]
    .map(([k, v]) => [k, clean(v, ATTR_MAX)])
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  return `${clean(el.tag, 20)}|${clean(el.text, TEXT_MAX)}|${attrs}`;
}

/**
 * Prompt for goal suggestions on a task's first page. It sees the website and the k most
 * likely elements under the goal-free prior (reading order), never the task.
 */
export function goalPrompt(website: string, step: Pick<Step, 'els'>, prior: number[], k: number = 60): LlmRequest {
  const lines = llmCandidates(step, prior, k).map(({ el }) => line(el));
  return { system: SYSTEM, user: `Website: ${clean(website, 80)}\nElements:\n${lines.join('\n')}` };
}

export interface GoalSuggestions {
  goals: string[];
  status: LlmStatus;
}

export function parseGoals(text: string): GoalSuggestions {
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/gi, ' ');
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  let list: unknown = null;
  if (start >= 0 && end > start) {
    try {
      list = (JSON.parse(stripped.slice(start, end + 1)) as { goals?: unknown }).goals;
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) return { goals: [], status: 'malformed' };
  const goals: string[] = [];
  const seen = new Set<string>();
  for (const g of list) {
    if (typeof g !== 'string') continue;
    const t = g.replace(/\s+/g, ' ').trim().slice(0, GOAL_MAX_CHARS);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    goals.push(t);
    if (goals.length >= GOAL_SUGGESTIONS) break;
  }
  return goals.length > 0 ? { goals, status: 'ok' } : { goals: [], status: 'malformed' };
}

/** Jaccard similarity of the engine's word-token sets (lowercased, stemmed, no stopwords). */
export function tokenJaccard(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (A.size === 0 && B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export interface GoalPick {
  /** 1-based position of the chosen suggestion; it is also the steps it costs. */
  position: number;
  goal: string;
  jaccard: number;
}

/** The simulated user takes the suggestion closest to the true task (ties: earliest). */
export function pickGoal(suggestions: string[], task: string): GoalPick | null {
  let best: GoalPick | null = null;
  suggestions.forEach((goal, i) => {
    const jaccard = tokenJaccard(goal, task);
    if (!best || jaccard > best.jaccard) best = { position: i + 1, goal, jaccard };
  });
  return best;
}
