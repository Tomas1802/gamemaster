// Pure word-similarity math. No Expo imports so it runs in Node checks too.
// ponytail: calibration knob. Higher = more generous scores. Tune with the samples `npm run check` prints.
const CURVE = 1.3;

export type Vectors = {
  words: string[];
  dims: number;
  data: Int8Array;
  /** Lazily filled (0 = not computed yet): computing 500k norms up front is slow on phones. */
  norms: Float32Array;
  index: Map<string, number>;
  /** Scores rank a hint among this many most common words (the list is frequency-sorted). */
  rankWords: number;
};

/** Similarities of the ranking words to the secret word, sorted high → low. */
export type Target = { i: number; sorted: Float32Array };

const stripAccents = (w: string) => w.normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normalizeWord = (w: string) => w.trim().toLowerCase();
export const sameWord = (a: string, b: string) =>
  stripAccents(normalizeWord(a)) === stripAccents(normalizeWord(b));

export function makeVectors(words: string[], data: Int8Array, dims: number, rankWords = words.length): Vectors {
  if (data.length !== words.length * dims) {
    throw new Error(`Vector data size ${data.length} does not match ${words.length} words × ${dims}`);
  }
  const index = new Map<string, number>();
  words.forEach((w, i) => index.set(w, i));
  // Accent-free fallbacks ("cancion" → "canción") without overriding real words.
  words.forEach((w, i) => {
    const plain = stripAccents(w);
    if (plain !== w && !index.has(plain)) index.set(plain, i);
  });
  const norms = new Float32Array(words.length);
  return { words, dims, data, norms, index, rankWords: Math.min(rankWords, words.length) };
}

export function lookup(v: Vectors, word: string): number | undefined {
  const w = normalizeWord(word);
  return v.index.get(w) ?? v.index.get(stripAccents(w));
}

function norm(v: Vectors, a: number): number {
  if (v.norms[a] === 0) {
    let s = 0;
    for (let k = a * v.dims; k < (a + 1) * v.dims; k++) s += v.data[k] * v.data[k];
    v.norms[a] = Math.sqrt(s) || 1;
  }
  return v.norms[a];
}

function cosine(v: Vectors, a: number, b: number): number {
  let s = 0;
  const oa = a * v.dims;
  const ob = b * v.dims;
  for (let k = 0; k < v.dims; k++) s += v.data[oa + k] * v.data[ob + k];
  return s / (norm(v, a) * norm(v, b));
}

export function makeTarget(v: Vectors, i: number): Target {
  const sims = new Float32Array(v.rankWords);
  let n = 0;
  for (let j = 0; j < v.rankWords; j++) if (j !== i) sims[n++] = cosine(v, i, j);
  const sorted = sims.subarray(0, n).sort().reverse();
  return { i, sorted };
}

/**
 * 0–100 closeness of word j to the target, based on how many common words are closer (rank), not raw cosine.
 * Any known word can be a hint; the rank is always among the `rankWords` most common words, so a bigger
 * pack accepts more words without changing what the % means.
 */
export function score(v: Vectors, t: Target, j: number): number {
  if (j === t.i) return 100;
  const s = cosine(v, t.i, j);
  // Binary search: count of words strictly closer than j.
  let lo = 0;
  let hi = t.sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t.sorted[mid] > s) lo = mid + 1;
    else hi = mid;
  }
  const rank = lo + 1;
  const p = 100 * (1 - (Math.log(1 + rank) / Math.log(1 + t.sorted.length)) ** CURVE);
  return Math.round(p * 10) / 10;
}
