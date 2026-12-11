import { keyboardCost, keyboardWithCompletionCost, type Cost } from '@halfnod/engine';
import { keys, whole, type Part } from './methods';

/** NLTK's English stopword list (179 words). */
export const STOPWORDS: ReadonlySet<string> = new Set(
  `i me my myself we our ours ourselves you you're you've you'll you'd your yours yourself yourselves
  he him his himself she she's her hers herself it it's its itself they them their theirs themselves
  what which who whom this that that'll these those am is are was were be been being have has had having
  do does did doing a an the and but if or because as until while of at by for with about against between
  into through during before after above below to from up down in out on off over under again further
  then once here there when where why how all any both each few more most other some such no nor not only
  own same so than too very s t can will just don don't should should've now d ll m o re ve y ain aren
  aren't couldn couldn't didn didn't doesn doesn't hadn hadn't hasn hasn't haven haven't isn isn't ma
  mightn mightn't mustn mustn't needn needn't shan shan't shouldn shouldn't wasn wasn't weren weren't won
  won't wouldn wouldn't`
    .split(/\s+/)
    .filter(Boolean),
);

const HAS_DIGIT = /\p{N}/u;
const LEAD = /^[^\p{L}\p{N}$€£]+/u;
const TRAIL = /[^\p{L}\p{N}%]+$/u;

function plain(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[’‘`]/g, "'");
}

/**
 * Lowercased words of a text as a user would type them. A token with a digit keeps its inner
 * punctuation ("2:30", "$25-60", "4/15/2023") and loses only punctuation at its ends; any
 * other token is split at every non-letter. Diacritics are dropped. With dropStopwords, a
 * token that is a stopword as written ("don't") or a piece that is one ("s" of "york's") is left out.
 */
export function words(text: string, dropStopwords = false): string[] {
  const out: string[] = [];
  for (const raw of plain(text).split(/\s+/)) {
    if (!raw) continue;
    if (HAS_DIGIT.test(raw)) {
      const t = raw.replace(LEAD, '').replace(TRAIL, '');
      if (t) out.push(t);
      continue;
    }
    if (dropStopwords && STOPWORDS.has(raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))) continue;
    for (const w of raw.split(/[^\p{L}]+/u)) {
      if (w && !(dropStopwords && STOPWORDS.has(w))) out.push(w);
    }
  }
  return out;
}

/** The goal a user types once: the task's words without stopwords, in task order. */
export function shortGoal(task: string): string {
  return words(task, true).join(' ');
}

/** Words of the texts (all tokens, stopwords kept), most frequent first; ties keep first-seen order. */
export function buildVocab(texts: Iterable<string>): string[] {
  const count = new Map<string, number>();
  for (const t of texts) for (const w of words(t)) count.set(w, (count.get(w) ?? 0) + 1);
  const order = [...count.keys()];
  const at = new Map(order.map((w, i) => [w, i]));
  return order.sort((a, b) => (count.get(b) as number) - (count.get(a) as number) || (at.get(a) as number) - (at.get(b) as number));
}

export const COMPLETION_K = 3;
/** Dictation: one press to start it, one to stop it. */
export const VOICE_GOAL: Cost = Object.freeze({ steps: 2, presses: 2 });

export interface SayGoal {
  text: string;
  words: number;
  /** Predictive scanning keyboard (completion row of COMPLETION_K words from the vocab), then enter. */
  typed: Cost;
  /** The same text on the keyboard without completions, for reference. */
  typedPlain: Cost;
  voice: Cost;
}

export function sayGoal(task: string, vocab: string[]): SayGoal {
  const text = shortGoal(task);
  return {
    text,
    words: text ? text.split(' ').length : 0,
    typed: keyboardWithCompletionCost(text, vocab, COMPLETION_K),
    typedPlain: keyboardCost(text),
    voice: VOICE_GOAL,
  };
}

/** Goal entry as cost parts: typing retries one character at a time; dictation is two single-press selections. */
export function typedGoalParts(g: SayGoal): Part[] {
  return [keys(g.typed)];
}

export function voiceGoalParts(g: SayGoal): Part[] {
  return Array.from({ length: g.voice.presses }, () => whole({ steps: g.voice.steps / g.voice.presses, presses: 1 }));
}
