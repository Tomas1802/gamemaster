// Builds downloadable language packs for the word game from fastText Common Crawl vectors
// (cc.<lang>.300, trained on Common Crawl + Wikipedia, CC BY-SA 3.0, https://fasttext.cc/docs/en/crawl-vectors.html).
// The .vec files are frequency-sorted, so we stream only the head and stop the download.
// Each vector is unit-normalized, mean-centered, reduced 300 → DIMS with PCA, then int8-quantized.
// Usage: node scripts/build-vectors.mjs en es
// Output: packs/<lang>.json (metadata + word list) + packs/<lang>.bin (int8, DIMS per word)
//         and src/games/word/pack-manifest.json (sizes shown in the app before downloading).
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

export const PACK_VERSION = 1;
const VOCAB = 500_000; // words accepted for secrets and hints
const RANK_WORDS = 100_000; // % is the rank among this many most common words (see vectors.ts)
const SRC_DIM = 300;
const DIMS = 150;
const MODEL = 'fastText cc.300 (Common Crawl + Wikipedia)';
const WORD_RE = {
  en: /^[a-z]{2,}$/,
  es: /^[a-záéíóúüñ]{2,}$/,
};
const MANIFEST = 'src/games/word/pack-manifest.json';

async function readVectors(lang) {
  const re = WORD_RE[lang];
  if (!re) throw new Error(`No word filter for language "${lang}"`);
  const url = `https://dl.fbaipublicfiles.com/fasttext/vectors-crawl/cc.${lang}.300.vec.gz`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  const words = [];
  const seen = new Set();
  const vecs = new Float32Array(VOCAB * SRC_DIM); // unit-normalized
  const input = Readable.fromWeb(res.body);
  const lines = createInterface({ input: input.pipe(createGunzip()) });
  let n = 0;
  try {
    for await (const line of lines) {
      if (n++ === 0) continue; // header: "<count> <dim>"
      const parts = line.trimEnd().split(' ');
      const word = parts[0];
      if (parts.length !== SRC_DIM + 1 || !re.test(word) || seen.has(word)) continue;
      const off = words.length * SRC_DIM;
      let norm = 0;
      for (let i = 0; i < SRC_DIM; i++) norm += (vecs[off + i] = Number(parts[i + 1])) ** 2;
      norm = Math.sqrt(norm) || 1;
      for (let i = 0; i < SRC_DIM; i++) vecs[off + i] /= norm;
      seen.add(word);
      words.push(word);
      if (words.length % 50_000 === 0) console.log(`${lang}: ${words.length} words (${n} lines read)`);
      if (words.length === VOCAB) break;
    }
  } finally {
    input.destroy(); // stop the multi-GB download once we have enough words
  }
  return { words, vecs: vecs.subarray(0, words.length * SRC_DIM) };
}

/** Eigen-decomposition of a symmetric n×n matrix (cyclic Jacobi). Returns eigenpairs sorted by value, desc. */
function eigSym(A, n) {
  const V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p * n + q] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q];
        if (Math.abs(apq) < 1e-15) continue;
        const theta = (A[q * n + q] - A[p * n + p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          // columns p, q
          const akp = A[k * n + p], akq = A[k * n + q];
          A[k * n + p] = c * akp - s * akq;
          A[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          // rows p, q
          const apk = A[p * n + k], aqk = A[q * n + k];
          A[p * n + k] = c * apk - s * aqk;
          A[q * n + k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k * n + p], vkq = V[k * n + q];
          V[k * n + p] = c * vkp - s * vkq;
          V[k * n + q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[b * n + b] - A[a * n + a]);
  return order.map((i) => ({ value: A[i * n + i], vector: Array.from({ length: n }, (_, k) => V[k * n + i]) }));
}

/** PCA fitted on the most common words; returns int8 data (DIMS per word) for all words. */
function reduce(words, vecs) {
  const fit = Math.min(RANK_WORDS, words.length);
  const mean = new Float64Array(SRC_DIM);
  for (let w = 0; w < fit; w++) for (let i = 0; i < SRC_DIM; i++) mean[i] += vecs[w * SRC_DIM + i] / fit;
  const cov = new Float64Array(SRC_DIM * SRC_DIM);
  const x = new Float64Array(SRC_DIM);
  for (let w = 0; w < fit; w++) {
    for (let i = 0; i < SRC_DIM; i++) x[i] = vecs[w * SRC_DIM + i] - mean[i];
    for (let a = 0; a < SRC_DIM; a++) {
      const xa = x[a];
      for (let b = a; b < SRC_DIM; b++) cov[a * SRC_DIM + b] += xa * x[b];
    }
  }
  for (let a = 0; a < SRC_DIM; a++) for (let b = a; b < SRC_DIM; b++) cov[b * SRC_DIM + a] = cov[a * SRC_DIM + b] /= fit;
  const eig = eigSym(cov, SRC_DIM);
  const total = eig.reduce((s, e) => s + e.value, 0);
  const kept = eig.slice(0, DIMS).reduce((s, e) => s + e.value, 0);
  console.log(`PCA ${SRC_DIM} → ${DIMS}: ${((100 * kept) / total).toFixed(1)}% of variance kept`);
  const W = eig.slice(0, DIMS).map((e) => Float64Array.from(e.vector));

  const out = new Int8Array(words.length * DIMS);
  const y = new Float64Array(DIMS);
  for (let w = 0; w < words.length; w++) {
    for (let i = 0; i < SRC_DIM; i++) x[i] = vecs[w * SRC_DIM + i] - mean[i];
    let max = 0;
    for (let d = 0; d < DIMS; d++) {
      let s = 0;
      for (let i = 0; i < SRC_DIM; i++) s += W[d][i] * x[i];
      y[d] = s;
      max = Math.max(max, Math.abs(s));
    }
    for (let d = 0; d < DIMS; d++) out[w * DIMS + d] = Math.round((y[d] / (max || 1)) * 127);
  }
  return out;
}

async function build(lang) {
  const { words, vecs } = await readVectors(lang);
  const data = reduce(words, vecs);
  mkdirSync('packs', { recursive: true });
  const meta = { version: PACK_VERSION, lang, model: MODEL, license: 'CC BY-SA 3.0', dims: DIMS, rankWords: RANK_WORDS, words };
  writeFileSync(`packs/${lang}.json`, JSON.stringify(meta));
  writeFileSync(`packs/${lang}.bin`, data);
  const manifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { langs: {} };
  manifest.version = PACK_VERSION;
  manifest.model = MODEL;
  manifest.langs[lang] = {
    words: words.length,
    bytes: statSync(`packs/${lang}.json`).size + statSync(`packs/${lang}.bin`).size,
  };
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${lang}: ${words.length} words, ${(manifest.langs[lang].bytes / 1e6).toFixed(1)} MB`);
}

const langs = process.argv.slice(2);
if (langs.length === 0) throw new Error('Pass at least one language code, e.g. en es');
for (const lang of langs) await build(lang);
