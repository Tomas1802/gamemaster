// Turns player input into engine actions with validation and permissions.
// Shared by one-phone mode and the LAN host, so both enforce the same rules.
import { reduce, type Guess, type State } from './engine.ts';
import { lookup, makeTarget, normalizeWord, sameWord, score, type Target, type Vectors } from './vectors.ts';

export const MAX_WORD_LENGTH = 40;

export type Input =
  | { kind: 'secret'; word: string }
  | { kind: 'hint'; word: string }
  | { kind: 'guess'; word: string }
  | { kind: 'next' }
  | { kind: 'skip' };

export type Result = { state: State; error?: string };

// ponytail: single-entry cache — one secret word is active at a time.
let cached: { v: Vectors; i: number; t: Target } | null = null;
function targetFor(v: Vectors, i: number): Target {
  if (!cached || cached.v !== v || cached.i !== i) cached = { v, i, t: makeTarget(v, i) };
  return cached.t;
}

/** The player whose input the current phase expects (one-phone mode). */
export function expectedActor(s: State): number {
  return s.phase.kind === 'guess' ? s.phase.pending[0] : s.giver;
}

export function applyInput(s: State, v: Vectors, actor: number, input: Input, isHost: boolean): Result {
  const fail = (error: string): Result => ({ state: s, error });
  const phase = s.phase;

  if (input.kind === 'next' || input.kind === 'skip') {
    if (!isHost) return fail('Only the host can do that.');
    return { state: reduce(s, { type: input.kind }) };
  }

  const word = normalizeWord(input.word);
  if (!word || word.length > MAX_WORD_LENGTH) return fail('Type one word.');

  if (input.kind === 'guess') {
    if (phase.kind !== 'guess' || !phase.pending.includes(actor)) return fail('Not your turn to guess.');
    return { state: reduce(s, { type: 'guess', player: actor, word, correct: sameWord(word, s.secret) }) };
  }

  if (phase.kind !== input.kind || actor !== s.giver) return fail('Not your turn.');
  const j = lookup(v, word);
  if (j === undefined) return fail('That word is not in our list. Try a more common one.');
  if (input.kind === 'secret') {
    targetFor(v, j); // ranks the secret now (~1–3 s on phones) so the first hint scores instantly
    return { state: reduce(s, { type: 'secret', word: v.words[j] }) };
  }

  if (sameWord(word, s.secret)) return fail('You can’t say the secret word!');
  if (s.hints.some((h) => sameWord(h.word, word))) return fail('You already gave that hint.');
  const secretIndex = lookup(v, s.secret);
  if (secretIndex === undefined) return fail('Secret word missing.');
  return { state: reduce(s, { type: 'hint', word: v.words[j], score: score(v, targetFor(v, secretIndex), j) }) };
}

/** True for a guess others may not see yet: guesses are shown once the whole round has guessed. */
export const isHiddenGuess = (s: State, g: Guess): boolean => s.phase.kind === 'guess' && g.round === s.round;

/**
 * What a given player is allowed to see: the secret stays hidden from guessers until the reveal,
 * and this round's guesses (and whether they were right) stay hidden until everyone has guessed.
 */
export function viewFor(s: State, player: number): State {
  const showSecret = player === s.giver || s.phase.kind === 'reveal' || s.phase.kind === 'over';
  const guesses = s.guesses.map((g) =>
    isHiddenGuess(s, g) && g.player !== player ? { ...g, word: '', correct: false } : g,
  );
  return { ...s, secret: showSecret ? s.secret : '', guesses };
}

/** Validates input arriving from the network. */
export function parseInput(raw: unknown): Input | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { kind, word } = raw as { kind?: unknown; word?: unknown };
  if (kind === 'next' || kind === 'skip') return { kind };
  if ((kind === 'secret' || kind === 'hint' || kind === 'guess') && typeof word === 'string' && word.length <= MAX_WORD_LENGTH) {
    return { kind, word };
  }
  return null;
}
