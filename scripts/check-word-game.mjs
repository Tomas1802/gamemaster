// Self-check for the word game rules, input validation and scoring. Run: node scripts/check-word-game.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newGame, reduce, clampThreshold, MAX_TRIES } from '../src/games/word/engine.ts';
import { applyInput, parseInput, viewFor } from '../src/games/word/session.ts';
import { makeVectors, makeTarget, lookup, score, sameWord } from '../src/games/word/vectors.ts';

const hint = (s, score, word = `h${s.hints.length}`) => reduce(s, { type: 'hint', word, score });
const guess = (s, player, correct, word = correct ? 'perro' : 'nope') => reduce(s, { type: 'guess', player, word, correct });
const scores = (s) => s.players.map((p) => p.score);

// --- Turn 1: hints below the target keep the giver hinting; reaching it starts one guess each.
let s = newGame(['Ana', 'Ben', 'Cy'], 90);
s = reduce(s, { type: 'secret', word: 'perro' });
s = hint(s, 70);
s = hint(s, 89.9);
assert.equal(s.phase.kind, 'hint', 'below target: keep giving hints');
s = hint(s, 92);
assert.deepEqual(s.phase, { kind: 'guess', pending: [1, 2] });
s = guess(s, 2, false); // any order (LAN)
s = guess(s, 2, true); // already guessed this round: ignored
assert.equal(s.guesses.length, 1);
s = guess(s, 1, false);
// Round 1 nobody right: giver +1, round 2 on the same word.
assert.deepEqual(scores(s), [1, 0, 0]);
assert.equal(s.round, 2);
assert.equal(s.phase.kind, 'hint');
assert.equal(s.secret, 'perro');
s = hint(s, 95);
assert.deepEqual(s.phase, { kind: 'guess', pending: [1, 2] }); // everyone guesses again
s = guess(guess(s, 1, false), 2, false);
// Round 2 nobody right: giver +1 again and the turn ends.
assert.deepEqual(scores(s), [2, 0, 0]);
assert.deepEqual(s.phase, { kind: 'reveal', reason: 'notGuessed' });

// --- Turn 2: Ben gives; after MAX_TRIES misses guessing starts anyway; correct guessers +1 each, giver 0.
s = reduce(s, { type: 'next' });
assert.equal(s.giver, 1);
assert.equal(s.round, 1);
s = reduce(s, { type: 'secret', word: 'sol' });
for (let i = 0; i < MAX_TRIES - 1; i++) s = hint(s, 10);
assert.equal(s.phase.kind, 'hint');
s = hint(s, 10);
assert.deepEqual(s.phase, { kind: 'guess', pending: [0, 2] }, 'out of tries: guessing starts');
s = guess(guess(s, 0, true), 2, true);
assert.deepEqual(scores(s), [3, 0, 1]);
assert.deepEqual(s.phase, { kind: 'reveal', reason: 'guessed' });

// --- Turn 3: one right, one wrong → only the right one scores; host skip ends the round.
s = reduce(s, { type: 'next' }); // giver 2
s = hint(reduce(s, { type: 'secret', word: 'x' }), 99);
s = guess(s, 0, true);
s = reduce(s, { type: 'skip' }); // Ben never guessed
assert.deepEqual(scores(s), [4, 0, 1]);
assert.deepEqual(s.phase, { kind: 'reveal', reason: 'guessed' });
s = reduce(s, { type: 'skip' }); // wrong phase: ignored
assert.equal(s.phase.kind, 'reveal');
assert.equal(reduce(s, { type: 'next' }).phase.kind, 'over');

// --- Target % is validated.
assert.equal(clampThreshold(120), 99);
assert.equal(clampThreshold(NaN), 95);
assert.equal(newGame(['a', 'b'], 10).threshold, 50);

// --- Players leaving (LAN): a leaving giver ends the turn; leavers are skipped as givers and guessers.
let l = newGame(['A', 'B', 'C', 'D']);
l = hint(reduce(l, { type: 'secret', word: 'x' }), 99);
l = reduce(l, { type: 'leave', player: 2 });
assert.deepEqual(l.phase, { kind: 'guess', pending: [1, 3] });
l = guess(guess(l, 1, false), 3, false);
assert.equal(l.phase.kind, 'hint');
l = reduce(l, { type: 'leave', player: 0 });
assert.deepEqual(l.phase, { kind: 'reveal', reason: 'skipped' });
l = reduce(l, { type: 'next' });
assert.equal(l.giver, 1);
l = reduce(reduce(l, { type: 'skip' }), { type: 'next' });
assert.equal(l.giver, 3); // C (2) left
l = reduce(reduce(l, { type: 'skip' }), { type: 'next' });
assert.equal(l.phase.kind, 'over');

// --- Scoring on the real Spanish vectors.
// Needs the built pack: npm run vectors
const meta = JSON.parse(readFileSync('packs/es.json', 'utf8'));
const words = meta.words;
const v = makeVectors(words, new Int8Array(readFileSync('packs/es.bin')), meta.dims, meta.rankWords);
const t = makeTarget(v, lookup(v, 'perro'));
const pct = (w) => score(v, t, lookup(v, w));
assert.equal(pct('perro'), 100);
assert.ok(pct('gato') > pct('montaña'), 'gato should beat montaña');
assert.ok(pct('montaña') < 60);
assert.ok(pct('gato') > 95 && pct('cachorro') > 90 && pct('perros') > 80, 'close words score high');
assert.notEqual(lookup(v, 'condominio'), undefined, 'everyday words are in the 500k list');
assert.equal(lookup(v, 'xqzzt'), undefined); // unknown: input must reject it
assert.equal(lookup(v, ' CANCIÓN '), words.indexOf('canción'));
assert.ok(sameWord(' Canción ', 'cancion'));

// --- Input validation and permissions (session).
let g = newGame(['Ana', 'Ben']);
assert.match(applyInput(g, v, 1, { kind: 'secret', word: 'perro' }, false).error, /Not your turn/);
assert.match(applyInput(g, v, 0, { kind: 'secret', word: 'xqzzt' }, false).error, /not in our list/);
g = applyInput(g, v, 0, { kind: 'secret', word: 'Perro' }, false).state;
assert.equal(g.secret, 'perro');
assert.equal(viewFor(g, 1).secret, '');
assert.equal(viewFor(g, 0).secret, 'perro');
assert.match(applyInput(g, v, 0, { kind: 'hint', word: 'PERRO' }, false).error, /secret word/);
g = applyInput(g, v, 0, { kind: 'hint', word: 'mascota' }, false).state;
assert.equal(g.hints[0].score, pct('mascota'));
assert.equal(g.phase.kind, 'hint', 'mascota is below 95%');
assert.match(applyInput(g, v, 0, { kind: 'hint', word: 'Mascota' }, false).error, /already gave/);
g = applyInput(g, v, 0, { kind: 'hint', word: 'gato' }, false).state;
assert.equal(g.phase.kind, 'guess');
assert.match(applyInput(g, v, 0, { kind: 'guess', word: 'perro' }, false).error, /Not your turn/);
assert.match(applyInput(g, v, 1, { kind: 'skip' }, false).error, /Only the host/);

// Guesses: hidden from others (word and correctness) until everyone in the round has guessed.
let h = newGame(['Ana', 'Ben', 'Cy']);
h = applyInput(h, v, 0, { kind: 'secret', word: 'perro' }, false).state;
h = applyInput(h, v, 0, { kind: 'hint', word: 'gato' }, false).state;
h = applyInput(h, v, 1, { kind: 'guess', word: 'Perró' }, false).state;
assert.deepEqual(viewFor(h, 2).guesses[0], { player: 1, word: '', correct: false, round: 1 });
assert.equal(viewFor(h, 1).guesses[0].word, 'perró', 'you see your own guess (as typed, lowercased)');
h = applyInput(h, v, 2, { kind: 'guess', word: 'gato' }, false).state;
assert.equal(h.phase.kind, 'reveal');
assert.deepEqual(viewFor(h, 2).guesses.map((x) => x.word), ['perró', 'gato']);
assert.equal(viewFor(h, 1).secret, 'perro');
assert.deepEqual(scores(h), [0, 1, 0]);
assert.equal(parseInput({ kind: 'hint', word: 'x'.repeat(41) }), null);
assert.equal(parseInput({ kind: 'nope' }), null);
assert.deepEqual(parseInput({ kind: 'skip', word: 1 }), { kind: 'skip' });

for (const w of ['gato', 'cachorro', 'mascota', 'perros', 'animal', 'montaña', 'economía']) console.log(w, pct(w));
console.log('word game checks passed');
