// Word game rules as a pure reducer. One-phone mode and the LAN host both just dispatch actions.
//
// A turn: the giver picks a secret word, then gives hints until one scores >= threshold
// (or MAX_TRIES hints in the round). Then every other player gets ONE guess.
// - Someone right: each correct guesser +1, turn ends.
// - Nobody right: giver +1; after ROUNDS such rounds the turn ends, otherwise another
//   hints + guess round on the same word.
export const MAX_TRIES = 10;
export const ROUNDS = 2;
export const POINTS = 1;
export const DEFAULT_THRESHOLD = 95;
export const MIN_THRESHOLD = 50;
export const MAX_THRESHOLD = 99;

export type Player = { name: string; score: number; left: boolean };
export type Hint = { word: string; score: number; round: number };
export type Guess = { player: number; word: string; correct: boolean; round: number };
export type RevealReason = 'guessed' | 'notGuessed' | 'skipped';

export type Phase =
  | { kind: 'secret' }
  | { kind: 'hint' }
  | { kind: 'guess'; pending: number[] } // players who still have their one guess this round
  | { kind: 'reveal'; reason: RevealReason }
  | { kind: 'over' };

export type State = {
  players: Player[];
  giver: number;
  /** A hint must score at least this (%) to start the guessing. */
  threshold: number;
  round: number;
  secret: string;
  hints: Hint[];
  guesses: Guess[];
  phase: Phase;
};

export type Action =
  | { type: 'secret'; word: string }
  | { type: 'hint'; word: string; score: number }
  | { type: 'guess'; player: number; word: string; correct: boolean }
  | { type: 'leave'; player: number }
  | { type: 'skip' }
  | { type: 'next' };

export const clampThreshold = (n: number): number =>
  Number.isFinite(n) ? Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, Math.round(n))) : DEFAULT_THRESHOLD;

export function newGame(names: string[], threshold = DEFAULT_THRESHOLD): State {
  return {
    players: names.map((name) => ({ name, score: 0, left: false })),
    giver: 0,
    threshold: clampThreshold(threshold),
    round: 1,
    secret: '',
    hints: [],
    guesses: [],
    phase: { kind: 'secret' },
  };
}

/** Hints given so far in the current round. */
export const triesThisRound = (s: State): number => s.hints.filter((h) => h.round === s.round).length;

const guessers = (s: State) => s.players.map((_, i) => i).filter((i) => i !== s.giver && !s.players[i].left);

const award = (players: Player[], winners: number[]) =>
  players.map((p, i) => (winners.includes(i) ? { ...p, score: p.score + POINTS } : p));

function startGuessing(s: State): State {
  const pending = guessers(s);
  return { ...s, phase: pending.length > 0 ? { kind: 'guess', pending } : { kind: 'reveal', reason: 'skipped' } };
}

function endRound(s: State): State {
  const winners = s.guesses.filter((g) => g.round === s.round && g.correct).map((g) => g.player);
  if (winners.length > 0) return { ...s, players: award(s.players, winners), phase: { kind: 'reveal', reason: 'guessed' } };
  const players = award(s.players, [s.giver]);
  if (s.round >= ROUNDS) return { ...s, players, phase: { kind: 'reveal', reason: 'notGuessed' } };
  return { ...s, players, round: s.round + 1, phase: { kind: 'hint' } };
}

/** Removes a guesser from this round's queue, ending the round when nobody is left to guess. */
function dropPending(s: State, player: number): State {
  if (s.phase.kind !== 'guess') return s;
  const pending = s.phase.pending.filter((p) => p !== player);
  return pending.length > 0 ? { ...s, phase: { kind: 'guess', pending } } : endRound(s);
}

export function reduce(s: State, a: Action): State {
  const phase = s.phase;
  switch (a.type) {
    case 'secret':
      if (phase.kind !== 'secret') return s;
      return { ...s, secret: a.word, phase: { kind: 'hint' } };
    case 'hint': {
      if (phase.kind !== 'hint') return s;
      const next = { ...s, hints: [...s.hints, { word: a.word, score: a.score, round: s.round }] };
      return a.score >= s.threshold || triesThisRound(next) >= MAX_TRIES ? startGuessing(next) : next;
    }
    case 'guess': {
      if (phase.kind !== 'guess' || !phase.pending.includes(a.player)) return s;
      const guess = { player: a.player, word: a.word, correct: a.correct, round: s.round };
      return dropPending({ ...s, guesses: [...s.guesses, guess] }, a.player);
    }
    case 'leave': {
      const player = s.players[a.player];
      if (!player || player.left) return s;
      const next = { ...s, players: s.players.map((p, i) => (i === a.player ? { ...p, left: true } : p)) };
      if (a.player === next.giver && (phase.kind === 'secret' || phase.kind === 'hint')) {
        return { ...next, phase: { kind: 'reveal', reason: 'skipped' } };
      }
      return dropPending(next, a.player);
    }
    case 'skip':
      if (phase.kind === 'secret' || phase.kind === 'hint') return { ...s, phase: { kind: 'reveal', reason: 'skipped' } };
      if (phase.kind === 'guess') return endRound(s); // players who haven't guessed miss their chance
      return s;
    case 'next': {
      if (phase.kind !== 'reveal') return s;
      let giver = s.giver + 1;
      while (giver < s.players.length && s.players[giver].left) giver++;
      if (giver >= s.players.length) return { ...s, phase: { kind: 'over' } };
      return { ...s, giver, round: 1, secret: '', hints: [], guesses: [], phase: { kind: 'secret' } };
    }
  }
}
