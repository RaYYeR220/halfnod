const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'for', 'and', 'or', 'with', 'at', 'by', 'is', 'are', 'be',
  'my', 'me', 'it', 'its', 'this', 'that', 'as', 'into', 'your', 'you', 'we', 'our', 'i', 'am',
  'was', 'were', 'will', 'can', 'do', 'does', 'if', 'than', 'then', 'there', 'their', 'them',
]);

const MONTHS = new Map(
  Object.entries({
    january: 'jan', february: 'feb', march: 'mar', april: 'apr', june: 'jun', july: 'jul',
    august: 'aug', september: 'sep', sept: 'sep', october: 'oct', november: 'nov', december: 'dec',
  }),
);

function stem(t: string): string {
  const ordinal = /^(\d+)(?:st|nd|rd|th)$/.exec(t);
  if (ordinal) return ordinal[1];
  const month = MONTHS.get(t);
  if (month) return month;
  if (t.length > 4 && t.endsWith('ies')) return `${t.slice(0, -3)}y`;
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us')) return t.slice(0, -1);
  return t;
}

/** Lowercased word tokens without diacritics, stopwords or single letters, plurals stripped. */
export function tokens(s: string): string[] {
  const out: string[] = [];
  const plain = s.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '');
  for (const raw of plain.split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || STOPWORDS.has(raw)) continue;
    if (raw.length < 2 && !/\p{N}/u.test(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

export function normText(s: string | undefined): string {
  return (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const K1 = 1.2;
const B = 0.75;

/** Okapi BM25 of each document against the query, with document frequencies taken from docs. */
export function bm25(docs: string[][], query: string[]): number[] {
  const n = docs.length;
  if (n === 0) return [];
  const terms = [...new Set(query)];
  if (terms.length === 0) return new Array<number>(n).fill(0);
  const avgdl = docs.reduce((s, d) => s + d.length, 0) / n || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  return docs.map((d) => {
    if (d.length === 0) return 0;
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const q of terms) {
      const f = tf.get(q);
      if (!f) continue;
      const m = df.get(q) ?? 0;
      const idf = Math.log(1 + (n - m + 0.5) / (m + 0.5));
      score += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.length) / avgdl));
    }
    return score;
  });
}

export interface PrevAction {
  tag: string;
  text: string;
  op: string;
  value: string;
}

const REPR = /^\s*\[([^\]]*)\]\s*(.*?)\s*->\s*([A-Za-z_]+)(?::\s*(.*))?\s*$/s;

/** Parses Mind2Web action reprs such as "[combobox]  From -> TYPE: Boston". */
export function parsePrev(repr: string): PrevAction | null {
  const m = REPR.exec(repr);
  if (!m) return null;
  return { tag: m[1].trim(), text: m[2].trim(), op: m[3].toUpperCase(), value: (m[4] ?? '').trim() };
}
